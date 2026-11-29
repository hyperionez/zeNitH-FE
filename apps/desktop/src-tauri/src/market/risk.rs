use std::collections::BTreeMap;

use ledger_app::{CategoryStore, Clock, LedgerStore, PriceStore, SettingsStore, SystemClock};
use tauri::{State, async_runtime};

use super::{
    CorrelationReportDto, PerformanceHistoryDto, ReturnAttributionDto, RiskReportDto,
    RiskWindowInput, StressReportDto, attribution_dto, correlation_dto, live_marks,
    performance_history_dto, risk_report_dto, risk_window, stress_report_dto,
};
use crate::{
    commands::AppState,
    error::{CommandError, CommandErrorKind},
    live::{LiveMark, LivePriceStore, LiveTicker, TickerFetch},
};

pub const CORRELATION_TOP_ASSETS: usize = 10;

pub async fn risk_view(
    ledger: &impl LedgerStore,
    prices: &impl PriceStore,
    settings: &impl SettingsStore,
    ticker: &LiveTicker<impl TickerFetch>,
    clock: &impl Clock,
    window: RiskWindowInput,
) -> Result<RiskReportDto, CommandError> {
    let now = clock.now();
    let (_, marks) = live_marks(ledger, settings, ticker, now).await?;
    let overlay = LivePriceStore::new(prices, &marks, now);
    let report =
        ledger_app::risk_report(ledger, &overlay, settings, clock, risk_window(window)).await?;
    Ok(risk_report_dto(report))
}

pub async fn stress_view(
    ledger: &impl LedgerStore,
    prices: &impl PriceStore,
    settings: &impl SettingsStore,
    categories: &impl CategoryStore,
    marks: &BTreeMap<String, LiveMark>,
    clock: &impl Clock,
) -> Result<StressReportDto, CommandError> {
    let overlay = LivePriceStore::new(prices, marks, clock.now());
    let report = ledger_app::stress_test(ledger, &overlay, settings, categories, clock).await?;
    Ok(stress_report_dto(report))
}

pub async fn correlation_view(
    ledger: &impl LedgerStore,
    prices: &impl PriceStore,
    settings: &impl SettingsStore,
    ticker: &LiveTicker<impl TickerFetch>,
    clock: &impl Clock,
    window: RiskWindowInput,
) -> Result<CorrelationReportDto, CommandError> {
    let now = clock.now();
    let (_, marks) = live_marks(ledger, settings, ticker, now).await?;
    let overlay = LivePriceStore::new(prices, &marks, now);
    let report = ledger_app::asset_correlations(
        ledger,
        &overlay,
        settings,
        clock,
        risk_window(window),
        CORRELATION_TOP_ASSETS,
    )
    .await?;
    Ok(correlation_dto(report))
}

pub async fn history_view(
    ledger: &impl LedgerStore,
    prices: &impl PriceStore,
    settings: &impl SettingsStore,
    clock: &impl Clock,
    window: RiskWindowInput,
) -> Result<PerformanceHistoryDto, CommandError> {
    let history =
        ledger_app::performance_history(ledger, prices, settings, clock, risk_window(window))
            .await?;
    Ok(performance_history_dto(history))
}

pub async fn attribution_view(
    ledger: &impl LedgerStore,
    prices: &impl PriceStore,
    clock: &impl Clock,
    window: RiskWindowInput,
) -> Result<ReturnAttributionDto, CommandError> {
    let attribution =
        ledger_app::return_attribution(ledger, prices, clock, risk_window(window)).await?;
    Ok(attribution_dto(attribution))
}

#[tauri::command]
#[specta::specta]
pub async fn get_risk_report(
    state: State<'_, AppState>,
    window: RiskWindowInput,
) -> Result<RiskReportDto, CommandError> {
    let store = state.store().await?;
    risk_view(
        &store,
        &store,
        &store,
        &state.market.ticker,
        &SystemClock,
        window,
    )
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn get_stress_test(state: State<'_, AppState>) -> Result<StressReportDto, CommandError> {
    let store = state.store().await?;
    let (_, marks) = live_marks(&store, &store, &state.market.ticker, SystemClock.now()).await?;
    async_runtime::spawn_blocking(move || {
        async_runtime::block_on(stress_view(
            &store,
            &store,
            &store,
            &store,
            &marks,
            &SystemClock,
        ))
    })
    .await
    .map_err(|_| CommandError::new(CommandErrorKind::Internal, "stress test stopped"))?
}

#[tauri::command]
#[specta::specta]
pub async fn get_asset_correlations(
    state: State<'_, AppState>,
    window: RiskWindowInput,
) -> Result<CorrelationReportDto, CommandError> {
    let store = state.store().await?;
    correlation_view(
        &store,
        &store,
        &store,
        &state.market.ticker,
        &SystemClock,
        window,
    )
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn get_performance_history(
    state: State<'_, AppState>,
    window: RiskWindowInput,
) -> Result<PerformanceHistoryDto, CommandError> {
    let store = state.store().await?;
    history_view(&store, &store, &store, &SystemClock, window).await
}

#[tauri::command]
#[specta::specta]
pub async fn get_return_attribution(
    state: State<'_, AppState>,
    window: RiskWindowInput,
) -> Result<ReturnAttributionDto, CommandError> {
    let store = state.store().await?;
    attribution_view(&store, &store, &SystemClock, window).await
}
