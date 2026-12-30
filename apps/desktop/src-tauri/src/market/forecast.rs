use ledger_app::{
    AnchorRecord, AnchorStore, Clock, FORECAST_STREAM, ForecastStore, LedgerStore, PriceStore,
    RiskSnapshotStore, SystemClock, forecast_risk_attribution, forecast_risk_report_with_snapshots,
    market_regime, sync_forecast_assets,
};
use tauri::State;

use super::{
    ForecastRiskAttributionDto, ForecastRiskDto, MarketRegimeDto, forecast_risk_attribution_dto,
    forecast_risk_dto, market_regime_dto,
};
use crate::{commands::AppState, error::CommandError};

pub async fn forecast_anchor_records(
    anchors: &impl AnchorStore,
) -> Result<Vec<AnchorRecord>, CommandError> {
    let Some(config) = anchors.load_anchor_config().await? else {
        return Ok(Vec::new());
    };
    Ok(anchors
        .anchors(config.chain_id, config.contract, FORECAST_STREAM)
        .await?)
}

#[cfg(test)]
pub async fn forecast_view(
    ledger: &impl LedgerStore,
    prices: &impl PriceStore,
    forecasts: &impl ForecastStore,
    anchors: &impl AnchorStore,
    clock: &impl Clock,
) -> Result<ForecastRiskDto, CommandError> {
    forecast_view_with_snapshots(
        ledger,
        prices,
        forecasts,
        &ledger_app::InMemoryRiskSnapshotStore::default(),
        anchors,
        clock,
    )
    .await
}

pub async fn forecast_view_with_snapshots(
    ledger: &impl LedgerStore,
    prices: &impl PriceStore,
    forecasts: &impl ForecastStore,
    snapshots: &impl RiskSnapshotStore,
    anchors: &impl AnchorStore,
    clock: &impl Clock,
) -> Result<ForecastRiskDto, CommandError> {
    sync_forecast_assets(ledger, forecasts).await?;
    let records = forecast_anchor_records(anchors).await?;
    let report =
        forecast_risk_report_with_snapshots(ledger, prices, forecasts, snapshots, &records, clock)
            .await?;
    Ok(forecast_risk_dto(&report))
}

#[tauri::command]
#[specta::specta]
pub async fn get_forecast_risk(
    state: State<'_, AppState>,
) -> Result<ForecastRiskDto, CommandError> {
    let store = state.store().await?;
    let raw = store.inner().clone();
    forecast_view_with_snapshots(&store, &store, &raw, &raw, &raw, &SystemClock).await
}

#[tauri::command]
#[specta::specta]
pub async fn get_forecast_risk_attribution(
    state: State<'_, AppState>,
) -> Result<ForecastRiskAttributionDto, CommandError> {
    let store = state.store().await?;
    let raw = store.inner().clone();
    let report = forecast_risk_attribution(&store, &store, &raw, &raw, &SystemClock).await?;
    Ok(forecast_risk_attribution_dto(&report))
}

pub async fn market_regime_view(
    snapshots: &impl RiskSnapshotStore,
    clock: &impl Clock,
) -> Result<Option<MarketRegimeDto>, CommandError> {
    let summary = market_regime(snapshots, clock).await?;
    Ok(market_regime_dto(summary.as_ref()))
}

#[tauri::command]
#[specta::specta]
pub async fn get_market_regime(
    state: State<'_, AppState>,
) -> Result<Option<MarketRegimeDto>, CommandError> {
    let store = state.store().await?;
    market_regime_view(store.inner(), &SystemClock).await
}
