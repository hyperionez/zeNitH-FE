use std::{
    collections::{BTreeMap, BTreeSet},
    future::Future,
    time::{Duration, Instant},
};

use adapter_prices::{BinanceClient, CoinGeckoClient};
use chrono::{DateTime, Utc};
use ledger_app::{
    CategorySource, CategoryStore, Clock, FallbackPriceSource, HourRange, LedgerStore, PriceSource,
    PriceStore, Settings, SettingsStore, Sleeper, SystemClock, SystemSleeper,
};
use rust_decimal::Decimal;
use tauri::{State, async_runtime::Mutex};

use crate::{
    commands::AppState,
    dto::parse_decimal,
    error::{CommandError, CommandErrorKind},
    live::{BinanceTicker, LiveMark, LivePriceStore, LiveTicker, TickerFetch},
};

pub mod anomalies;
mod anomaly_dto;
pub mod asset;
mod attribution_dto;
mod dto;
pub mod forecast;
mod forecast_dto;
pub mod overview;
mod overview_dto;
mod regime_dto;
pub mod risk;
mod risk_dto;

pub use anomaly_dto::*;
pub use attribution_dto::*;
pub use dto::*;
pub use forecast_dto::*;
pub use overview_dto::*;
pub use regime_dto::*;
pub use risk_dto::*;

type MarketPriceSource = FallbackPriceSource<BinanceClient, CoinGeckoClient>;

pub const REFRESH_REUSE_FOR: Duration = Duration::from_secs(30);

type FlightResult<T, E> = Option<(Instant, Result<T, E>)>;

pub struct SingleFlight<T, E> {
    last: Mutex<FlightResult<T, E>>,
}

impl<T: Clone, E: Clone> SingleFlight<T, E> {
    pub fn new() -> Self {
        Self {
            last: Mutex::new(None),
        }
    }

    pub async fn run(
        &self,
        requested_at: Instant,
        reuse_for: Duration,
        work: impl Future<Output = Result<T, E>>,
    ) -> Result<T, E> {
        let mut last = self.last.lock().await;
        if let Some((finished_at, result)) = last.as_ref() {
            let overlapped = *finished_at >= requested_at;
            let recent_success =
                result.is_ok() && requested_at.saturating_duration_since(*finished_at) < reuse_for;
            if overlapped || recent_success {
                return result.clone();
            }
        }
        let result = work.await;
        *last = Some((Instant::now(), result.clone()));
        result
    }

    pub async fn forget(&self) {
        *self.last.lock().await = None;
    }

    pub async fn last_success(&self) -> Option<T> {
        self.last
            .lock()
            .await
            .as_ref()
            .and_then(|(_, result)| result.as_ref().ok().cloned())
    }
}

pub struct MarketServices {
    source: Option<MarketPriceSource>,
    ticker: LiveTicker<BinanceTicker>,
    refresh: SingleFlight<MarketRefreshDto, CommandError>,
    pub(crate) settings_write: Mutex<()>,
}

impl MarketServices {
    pub fn public() -> Self {
        let source = BinanceClient::public()
            .ok()
            .zip(CoinGeckoClient::public(None).ok())
            .map(|(primary, fallback)| FallbackPriceSource { primary, fallback });
        Self {
            source,
            ticker: LiveTicker::new(BinanceTicker::public()),
            refresh: SingleFlight::new(),
            settings_write: Mutex::new(()),
        }
    }

    pub(crate) async fn forget_refresh(&self) {
        self.refresh.forget().await;
    }

    fn source(&self) -> Result<&MarketPriceSource, CommandError> {
        self.source.as_ref().ok_or_else(|| {
            CommandError::new(
                CommandErrorKind::Internal,
                "price source client is unavailable",
            )
        })
    }
}

pub async fn live_marks(
    ledger: &impl LedgerStore,
    settings: &impl SettingsStore,
    ticker: &LiveTicker<impl TickerFetch>,
    now: DateTime<Utc>,
) -> Result<(Settings, BTreeMap<String, LiveMark>), CommandError> {
    let loaded = ledger_app::load_settings(settings).await?;
    let held: Vec<String> = ledger_app::current_state(ledger)
        .await?
        .positions
        .into_iter()
        .filter(|(asset, position)| {
            position.quantity > Decimal::ZERO && !loaded.coin_ids.contains_key(asset)
        })
        .map(|(asset, _)| asset)
        .collect();
    let marks = ticker.marks(&held, now).await;
    Ok((loaded, marks))
}

pub async fn live_valuation(
    ledger: &impl LedgerStore,
    prices: &impl PriceStore,
    settings: &impl SettingsStore,
    categories: &impl CategoryStore,
    ticker: &LiveTicker<impl TickerFetch>,
    clock: &impl Clock,
) -> Result<ValuationDto, CommandError> {
    let now = clock.now();
    let (loaded, marks) = live_marks(ledger, settings, ticker, now).await?;
    let overlay = LivePriceStore::new(prices, &marks, now);
    let valued = ledger_app::valuation(ledger, &overlay, clock).await?;
    let drift = ledger_app::allocation_drift(&valued, &loaded.target_allocation);
    let categories = ledger_app::asset_categories(categories).await?;
    Ok(valuation_dto(
        valued,
        drift,
        &categories,
        &marks,
        &overlay.live_assets(),
    ))
}

#[allow(clippy::too_many_arguments)]
pub async fn refresh_market_data(
    ledger: &impl LedgerStore,
    prices: &impl PriceStore,
    settings: &impl SettingsStore,
    categories: &impl CategoryStore,
    source: &impl PriceSource,
    category_source: &impl CategorySource,
    clock: &impl Clock,
    sleeper: &impl Sleeper,
) -> Result<MarketRefreshDto, CommandError> {
    let loaded = ledger_app::load_settings(settings).await?;
    let assets: BTreeSet<String> = ledger
        .events()
        .await?
        .iter()
        .flat_map(|event| event.involved_assets().cloned())
        .chain(loaded.target_allocation.keys().cloned())
        .chain([loaded.benchmark_asset.clone()])
        .collect();
    let assets: Vec<String> = assets.into_iter().collect();
    let price_report =
        ledger_app::refresh_prices(prices, source, clock, sleeper, &assets, &loaded.coin_ids)
            .await?;
    let category_report =
        ledger_app::refresh_categories(ledger, settings, categories, category_source, clock)
            .await?;
    Ok(market_refresh_dto(price_report, category_report))
}

pub async fn market_settings(
    store: &impl SettingsStore,
) -> Result<MarketSettingsDto, CommandError> {
    Ok(market_settings_dto(
        &ledger_app::load_settings(store).await?,
    ))
}

pub(crate) async fn change_settings(
    store: &impl SettingsStore,
    write_lock: &Mutex<()>,
    change: impl FnOnce(&mut Settings),
) -> Result<MarketSettingsDto, CommandError> {
    let _guard = write_lock.lock().await;
    let mut settings = ledger_app::load_settings(store).await?;
    change(&mut settings);
    ledger_app::update_settings(store, &settings).await?;
    Ok(market_settings_dto(&settings))
}

pub async fn assign_coin_id(
    store: &impl SettingsStore,
    write_lock: &Mutex<()>,
    asset: String,
    coin_id: String,
) -> Result<MarketSettingsDto, CommandError> {
    ledger_app::validate_asset_symbol(&asset)?;
    ledger_app::validate_coin_id(&coin_id)?;
    change_settings(store, write_lock, |settings| {
        settings.coin_ids.insert(asset, coin_id);
    })
    .await
}

pub async fn replace_target_allocation(
    store: &impl SettingsStore,
    write_lock: &Mutex<()>,
    target: BTreeMap<String, String>,
) -> Result<MarketSettingsDto, CommandError> {
    let target = target_allocation(target)?;
    change_settings(store, write_lock, |settings| {
        settings.target_allocation = target;
    })
    .await
}

pub async fn replace_risk_free_rate(
    store: &impl SettingsStore,
    write_lock: &Mutex<()>,
    percent: String,
) -> Result<MarketSettingsDto, CommandError> {
    let rate = parse_decimal("risk-free rate", &percent)?
        .checked_div(Decimal::ONE_HUNDRED)
        .ok_or_else(|| {
            CommandError::new(
                CommandErrorKind::InvalidQuery,
                "risk-free rate is out of range",
            )
        })?;
    change_settings(store, write_lock, |settings| {
        settings.risk_free_rate = rate;
    })
    .await
}

pub async fn source_preview(
    settings: &impl SettingsStore,
    source: &impl PriceSource,
    asset: String,
    hour_from: String,
    hour_to: String,
) -> Result<SourcePreviewDto, CommandError> {
    ledger_app::validate_asset_symbol(&asset)?;
    let range = HourRange::new(
        required_timestamp("hour_from", hour_from)?,
        required_timestamp("hour_to", hour_to)?,
    )?;
    let coin_ids = ledger_app::load_settings(settings).await?.coin_ids;
    let coin_id = coin_ids.get(&asset).map(String::as_str);
    Ok(source_preview_dto(
        ledger_app::preview_source_closes(source, &asset, coin_id, range).await?,
    ))
}

pub async fn confirm_price_jump(
    store: &(impl PriceStore + SettingsStore),
    source: &impl PriceSource,
    clock: &impl Clock,
    asset: String,
    hour: String,
    expected_close: String,
) -> Result<RefreshOutcomeDto, CommandError> {
    ledger_app::validate_asset_symbol(&asset)?;
    let hour = required_timestamp("hour", hour)?;
    let expected_close = parse_decimal("expected_close", &expected_close)?;
    let coin_ids = ledger_app::load_settings(store).await?.coin_ids;
    let coin_id = coin_ids.get(&asset).map(String::as_str);
    let outcome =
        ledger_app::accept_price_jump(store, source, clock, &asset, coin_id, hour, expected_close)
            .await?;
    Ok(refresh_outcome_dto(outcome))
}

pub async fn backtest(
    ledger: &impl LedgerStore,
    prices: &impl PriceStore,
    clock: &impl Clock,
    target: BTreeMap<String, String>,
    window: BacktestWindowInput,
) -> Result<BacktestDto, CommandError> {
    let target = target_allocation(target)?;
    let result =
        ledger_app::allocation_backtest(ledger, prices, &target, backtest_window(window), clock)
            .await?;
    Ok(backtest_dto(result))
}

#[tauri::command]
#[specta::specta]
pub async fn get_valuation(state: State<'_, AppState>) -> Result<ValuationDto, CommandError> {
    let store = state.store().await?;
    live_valuation(
        &store,
        &store,
        &store,
        &store,
        &state.market.ticker,
        &SystemClock,
    )
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn refresh_market(state: State<'_, AppState>) -> Result<MarketRefreshDto, CommandError> {
    let market = &state.market;
    market
        .refresh
        .run(Instant::now(), REFRESH_REUSE_FOR, async {
            market.ticker.forget_unlisted().await;
            let store = state.store().await?;
            let source = market.source()?;
            refresh_market_data(
                &store,
                &store,
                &store,
                &store,
                source,
                &source.fallback,
                &SystemClock,
                &SystemSleeper,
            )
            .await
        })
        .await
}

#[tauri::command]
#[specta::specta]
pub async fn set_coin_id(
    state: State<'_, AppState>,
    asset: String,
    coin_id: String,
) -> Result<MarketSettingsDto, CommandError> {
    let store = state.store().await?;
    assign_coin_id(&store, &state.market.settings_write, asset, coin_id).await
}

#[tauri::command]
#[specta::specta]
pub async fn preview_source_closes(
    state: State<'_, AppState>,
    asset: String,
    hour_from: String,
    hour_to: String,
) -> Result<SourcePreviewDto, CommandError> {
    let store = state.store().await?;
    source_preview(&store, state.market.source()?, asset, hour_from, hour_to).await
}

#[tauri::command]
#[specta::specta]
pub async fn accept_price_jump(
    state: State<'_, AppState>,
    asset: String,
    hour: String,
    expected_close: String,
) -> Result<RefreshOutcomeDto, CommandError> {
    let store = state.store().await?;
    confirm_price_jump(
        &store,
        state.market.source()?,
        &SystemClock,
        asset,
        hour,
        expected_close,
    )
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn get_market_settings(
    state: State<'_, AppState>,
) -> Result<MarketSettingsDto, CommandError> {
    market_settings(&state.store().await?).await
}

#[tauri::command]
#[specta::specta]
pub async fn set_target_allocation(
    state: State<'_, AppState>,
    target: BTreeMap<String, String>,
) -> Result<MarketSettingsDto, CommandError> {
    let store = state.store().await?;
    replace_target_allocation(&store, &state.market.settings_write, target).await
}

#[tauri::command]
#[specta::specta]
pub async fn set_risk_free_rate(
    state: State<'_, AppState>,
    percent: String,
) -> Result<MarketSettingsDto, CommandError> {
    let store = state.store().await?;
    replace_risk_free_rate(&store, &state.market.settings_write, percent).await
}

#[tauri::command]
#[specta::specta]
pub async fn allocation_backtest(
    state: State<'_, AppState>,
    target: BTreeMap<String, String>,
    window: BacktestWindowInput,
) -> Result<BacktestDto, CommandError> {
    let store = state.store().await?;
    backtest(&store, &store, &SystemClock, target, window).await
}

#[cfg(test)]
mod tests;
