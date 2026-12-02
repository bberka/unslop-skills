//! Retry delays.
#![warn(missing_docs)]

use once_cell::sync::Lazy;
use std::time::Duration;

static BASE: Lazy<Duration> = Lazy::new(|| Duration::from_millis(50));

/// The policy.
pub struct Policy {
    /// The attempts.
    pub attempts: u32,
}

impl Policy {
    /// Returns the delay.
    pub fn delay(&self, attempt: u32) -> Duration {
        *BASE * 2u32.pow(attempt) + jitter(*BASE)
    }
}

/// Returns the jitter.
fn jitter(base: Duration) -> Duration {
    base / 4
}
