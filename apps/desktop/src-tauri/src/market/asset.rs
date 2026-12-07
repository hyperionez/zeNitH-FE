use chrono::{DateTime, Duration, Utc};
use ledger_app::{
    Clock, CostBasisPoint, HourRange, LedgerStore, PriceInterval, PricePoint, PriceStore, SwapRole,
    SystemClock, hour_floor,
};
use serde::{Deserialize, Serialize};
use specta_typescript::Number;
use tauri::State;

use super::dto::optional_text;
use crate::{
    commands::AppState,
    dto::{decimal_text, event_type_name, timestamp_text},
    error::CommandError,
};

const ALL_WEEKLY_AFTER_DAYS: i64 = 730;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum AssetChartPeriod {
    Week,
    Month,
    Quarter,
    Year,
    All,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct PricePointDto {
    pub at: String,
    pub close: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum SwapRoleDto {
    Outgoing,
    Incoming,
}

impl From<SwapRole> for SwapRoleDto {
    fn from(role: SwapRole) -> Self {
        match role {
            SwapRole::Outgoing => Self::Outgoing,
            SwapRole::Incoming => Self::Incoming,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct CostBasisPointDto {
    #[specta(type = Number)]
    pub seq: u64,
    pub occurred_at: String,
    pub event_type: String,
    pub quantity: String,
    pub price_usd: Option<String>,
    pub held_quantity: String,
    pub average_cost: Option<String>,
    pub swap_role: Option<SwapRoleDto>,
    pub counter_asset: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct AssetChartDto {
    pub asset: String,
    pub start: String,
    pub end: String,
    pub points: Vec<PricePointDto>,
    pub trades: Vec<CostBasisPointDto>,
}

pub fn chart_range(
    period: AssetChartPeriod,
    now: DateTime<Utc>,
    first_trade: Option<DateTime<Utc>>,
) -> Result<(PriceInterval, HourRange), CommandError> {
    let end = hour_floor(now) + Duration::hours(1);
    let days_back = |days: i64| end - Duration::days(days);
    let (interval, start) = match period {
        AssetChartPeriod::Week => (PriceInterval::OneHour, days_back(7)),
        AssetChartPeriod::Month => (PriceInterval::FourHours, days_back(30)),
        AssetChartPeriod::Quarter => (PriceInterval::OneDay, days_back(90)),
        AssetChartPeriod::Year => (PriceInterval::OneDay, days_back(365)),
        AssetChartPeriod::All => {
            let start = first_trade
                .map(|first| hour_floor(first) - Duration::days(1))
                .unwrap_or_else(|| days_back(365))
                .min(days_back(7));
            let interval = if end - start > Duration::days(ALL_WEEKLY_AFTER_DAYS) {
                PriceInterval::OneWeek
            } else {
                PriceInterval::OneDay
            };
            (interval, start)
        }
    };
    Ok((interval, HourRange::new(start, end)?))
}

pub fn asset_chart_dto(
    asset: String,
    range: HourRange,
    points: Vec<PricePoint>,
    trades: Vec<CostBasisPoint>,
) -> AssetChartDto {
    AssetChartDto {
        asset,
        start: timestamp_text(range.start()),
        end: timestamp_text(range.end()),
        points: points
            .into_iter()
            .map(|point| PricePointDto {
                at: timestamp_text(point.bucket_start),
                close: decimal_text(point.close),
            })
            .collect(),
        trades: trades
            .into_iter()
            .map(|trade| CostBasisPointDto {
                seq: trade.seq,
                occurred_at: timestamp_text(trade.occurred_at),
                event_type: event_type_name(trade.event_type),
                quantity: decimal_text(trade.quantity),
                price_usd: optional_text(trade.price_usd),
                held_quantity: decimal_text(trade.held_quantity),
                average_cost: optional_text(trade.average_cost),
                swap_role: trade.swap_role.map(SwapRoleDto::from),
                counter_asset: trade.counter_asset,
            })
            .collect(),
    }
}

pub async fn asset_chart_view(
    ledger: &impl LedgerStore,
    prices: &impl PriceStore,
    clock: &impl Clock,
    asset: String,
    period: AssetChartPeriod,
) -> Result<AssetChartDto, CommandError> {
    let trades = ledger_app::cost_basis_history(ledger, &asset).await?;
    let first_trade = trades.first().map(|trade| trade.occurred_at);
    let (interval, range) = chart_range(period, clock.now(), first_trade)?;
    let points = ledger_app::price_series(prices, &asset, interval, range).await?;
    Ok(asset_chart_dto(asset, range, points, trades))
}

#[tauri::command]
#[specta::specta]
pub async fn get_asset_chart(
    state: State<'_, AppState>,
    asset: String,
    period: AssetChartPeriod,
) -> Result<AssetChartDto, CommandError> {
    let store = state.store().await?;
    asset_chart_view(&store, &store, &SystemClock, asset, period).await
}
