use axum::Json;
use sqlx::FromRow;

#[derive(FromRow)]
pub struct Order {
    pub id: i64,
    pub total_cents: i64,
}

pub fn respond(order: Order) -> Json<i64> {
    Json(order.total_cents)
}
