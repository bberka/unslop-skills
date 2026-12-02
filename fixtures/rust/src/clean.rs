//! Orders kept in memory, with the totals the reports need.

use std::collections::HashMap;
use std::fmt;
use std::num::ParseIntError;
use std::sync::{LazyLock, Mutex, PoisonError};

/// Why an order line could not be read.
#[derive(Debug)]
pub enum LineError {
    /// The line has no `id:total` separator.
    MissingSeparator(String),
    /// The total is not a whole number of cents.
    BadTotal(ParseIntError),
}

impl fmt::Display for LineError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            LineError::MissingSeparator(line) => write!(f, "no ':' in {line:?}"),
            LineError::BadTotal(source) => write!(f, "total is not a number: {source}"),
        }
    }
}

impl From<ParseIntError> for LineError {
    fn from(source: ParseIntError) -> Self {
        LineError::BadTotal(source)
    }
}

/// One placed order. `total_cents` includes tax.
#[derive(Clone, Debug, PartialEq)]
pub struct Order {
    pub id: String,
    pub total_cents: u64,
}

/// Tax rates by region code, in basis points. Built once, on first use.
static RATES: LazyLock<HashMap<&'static str, u64>> = LazyLock::new(|| HashMap::from([("eu", 2100), ("us", 0)]));

/// Orders by id. Share it behind one lock; every method takes `&self`.
#[derive(Default)]
pub struct Orders {
    by_id: Mutex<HashMap<String, Order>>,
}

impl Orders {
    /// Reads one `id:total` line, such as `ORD-1:1299`.
    pub fn parse(line: &str) -> Result<Order, LineError> {
        let (id, total) = line.split_once(':').ok_or_else(|| LineError::MissingSeparator(line.to_owned()))?;
        Ok(Order { id: id.to_owned(), total_cents: total.trim().parse()? })
    }

    /// Stores the order and returns the one it replaced.
    pub fn insert(&self, order: Order) -> Option<Order> {
        self.by_id.lock().unwrap_or_else(PoisonError::into_inner).insert(order.id.clone(), order)
    }

    /// The sum of every stored total, with the region's tax added.
    pub fn total_with_tax(&self, region: &str) -> u64 {
        let rate = RATES.get(region).copied().unwrap_or(0);
        let orders = self.by_id.lock().unwrap();
        orders.values().map(|order| order.total_cents + order.total_cents * rate / 10_000).sum()
    }

    /// Ids of the orders above `floor_cents`, sorted.
    pub fn above(&self, floor_cents: u64) -> Vec<String> {
        let orders = self.by_id.lock().unwrap();
        let mut ids: Vec<String> = orders.values().filter(|order| order.total_cents > floor_cents).map(|order| order.id.clone()).collect();
        ids.sort();
        ids
    }

    /// Reads the first byte through a raw pointer, for the FFI checksum.
    pub fn first_byte(id: &str) -> Option<u8> {
        if id.is_empty() {
            return None;
        }
        // SAFETY: the string is not empty, so its pointer is valid for one byte.
        Some(unsafe { *id.as_ptr() })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_a_line() {
        let order = Orders::parse("ORD-1:1299").unwrap();
        assert_eq!(order.total_cents, 1299);
        let _ = Orders::parse("broken");
    }

    #[test]
    fn totals_include_tax() {
        let orders = Orders::default();
        orders.insert(Orders::parse("ORD-1:1000").unwrap());
        assert_eq!(orders.total_with_tax("eu"), 1210);
        assert_eq!(orders.above(500).len() > 0, true);
    }
}
