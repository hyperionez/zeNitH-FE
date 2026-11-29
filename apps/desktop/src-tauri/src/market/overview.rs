use ledger_app::{Clock, DUST_VALUE_USD, LedgerStore, PriceStore, SettingsStore, SystemClock};
use tauri::State;

use super::{
    AssetCoverageDto, AssetMarketStatsDto, PerformanceOverviewDto, RebalancePlanDto, coverage_dto,
    live_marks, market_stats_dto, performance_overview_dto, rebalance_plan_dto,
};
use crate::{
    commands::AppState,
    error::CommandError,
    live::{LivePriceStore, LiveTicker, TickerFetch},
};

pub async fn performance_view(
    ledger: &impl LedgerStore,
    prices: &impl PriceStore,
    settings: &impl SettingsStore,
    ticker: &LiveTicker<impl TickerFetch>,
    clock: &impl Clock,
) -> Result<PerformanceOverviewDto, CommandError> {
    let now = clock.now();
    let (_, marks) = live_marks(ledger, settings, ticker, now).await?;
    let overlay = LivePriceStore::new(prices, &marks, now);
    let overview = ledger_app::performance_overview(ledger, &overlay, settings, clock).await?;
    Ok(performance_overview_dto(overview))
}

pub async fn market_stats_view(
    ledger: &impl LedgerStore,
    prices: &impl PriceStore,
    settings: &impl SettingsStore,
    ticker: &LiveTicker<impl TickerFetch>,
    clock: &impl Clock,
) -> Result<Vec<AssetMarketStatsDto>, CommandError> {
    let now = clock.now();
    let (_, marks) = live_marks(ledger, settings, ticker, now).await?;
    let overlay = LivePriceStore::new(prices, &marks, now);
    let stats = ledger_app::asset_market_stats(ledger, &overlay, settings, clock).await?;
    Ok(stats.into_iter().map(market_stats_dto).collect())
}

pub async fn rebalance_view(
    ledger: &impl LedgerStore,
    prices: &impl PriceStore,
    settings: &impl SettingsStore,
    ticker: &LiveTicker<impl TickerFetch>,
    clock: &impl Clock,
) -> Result<RebalancePlanDto, CommandError> {
    let now = clock.now();
    let (_, marks) = live_marks(ledger, settings, ticker, now).await?;
    let overlay = LivePriceStore::new(prices, &marks, now);
    let plan =
        ledger_app::rebalance_plan(ledger, &overlay, settings, clock, DUST_VALUE_USD).await?;
    Ok(rebalance_plan_dto(plan))
}

pub async fn coverage_view(
    ledger: &impl LedgerStore,
    prices: &impl PriceStore,
    settings: &impl SettingsStore,
    clock: &impl Clock,
) -> Result<Vec<AssetCoverageDto>, CommandError> {
    let now = clock.now();
    let coverage = ledger_app::price_coverage(ledger, prices, settings, clock).await?;
    Ok(coverage
        .into_iter()
        .map(|asset| coverage_dto(asset, now))
        .collect())
}

#[tauri::command]
#[specta::specta]
pub async fn get_performance_overview(
    state: State<'_, AppState>,
) -> Result<PerformanceOverviewDto, CommandError> {
    let store = state.store().await?;
    performance_view(&store, &store, &store, &state.market.ticker, &SystemClock).await
}

#[tauri::command]
#[specta::specta]
pub async fn get_asset_market_stats(
    state: State<'_, AppState>,
) -> Result<Vec<AssetMarketStatsDto>, CommandError> {
    let store = state.store().await?;
    market_stats_view(&store, &store, &store, &state.market.ticker, &SystemClock).await
}

#[tauri::command]
#[specta::specta]
pub async fn get_rebalance_plan(
    state: State<'_, AppState>,
) -> Result<RebalancePlanDto, CommandError> {
    let store = state.store().await?;
    rebalance_view(&store, &store, &store, &state.market.ticker, &SystemClock).await
}

#[tauri::command]
#[specta::specta]
pub async fn get_price_coverage(
    state: State<'_, AppState>,
) -> Result<Vec<AssetCoverageDto>, CommandError> {
    let store = state.store().await?;
    coverage_view(&store, &store, &store, &SystemClock).await
}
