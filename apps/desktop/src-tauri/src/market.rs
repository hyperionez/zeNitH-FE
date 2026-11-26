use std::{
    collections::{BTreeMap, BTreeSet},
    future::Future,
    time::{Duration, Instant},
};

use adapter_prices::{BinanceClient, CoinGeckoClient};
use chrono::{DateTime, Utc};
use ledger_app::{
    AllocationBacktest, AllocationDrift, AssetCategory, AssetRefresh, BacktestWindow,
    CategoryOutcome, CategoryRefreshReport, CategorySource, CategoryStore, Clock, CoinCandidate,
    FallbackPriceSource, HourRange, HourlyClose, LedgerStore, PriceFailureKind, PriceLookup,
    PriceRefreshReport, PriceSource, PriceStore, RefreshOutcome, Settings, SettingsStore, Sleeper,
    SystemClock, SystemSleeper, Valuation,
};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use specta_typescript::Number;
use tauri::{State, async_runtime::Mutex};

use crate::{
    commands::AppState,
    dto::{decimal_text, parse_decimal, parse_timestamp, timestamp_text},
    error::{CommandError, CommandErrorKind},
    live::{BinanceTicker, LiveMark, LivePriceStore, LiveTicker, TickerFetch},
};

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
}

pub struct MarketServices {
    source: Option<MarketPriceSource>,
    ticker: LiveTicker<BinanceTicker>,
    refresh: SingleFlight<MarketRefreshDto, CommandError>,
    settings_write: Mutex<()>,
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

    fn source(&self) -> Result<&MarketPriceSource, CommandError> {
        self.source.as_ref().ok_or_else(|| {
            CommandError::new(
                CommandErrorKind::Internal,
                "price source client is unavailable",
            )
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct HoldingDto {
    pub asset: String,
    pub quantity: String,
    pub cost: String,
    pub price: Option<String>,
    pub priced_at: Option<String>,
    pub value: Option<String>,
    pub unrealized_pnl: Option<String>,
    pub weight: Option<String>,
    pub stale: bool,
    pub live: bool,
    pub category: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct AllocationDriftDto {
    pub asset: String,
    pub current_weight: Option<String>,
    pub target_weight: Option<String>,
    pub drift: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct ValuationDto {
    pub cash: String,
    pub cash_weight: Option<String>,
    pub holdings: Vec<HoldingDto>,
    pub priced_value: String,
    pub total_value: Option<String>,
    pub unpriced_assets: Vec<String>,
    pub is_partial: bool,
    pub dust_count: u32,
    pub dust_value: String,
    pub drift: Vec<AllocationDriftDto>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct CoinCandidateDto {
    pub id: String,
    pub symbol: String,
    pub name: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum PriceFailureDto {
    RateLimited,
    Network,
    Status,
    Malformed,
    Rejected,
    Store,
    Other,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum RefreshOutcomeDto {
    Stored {
        source: String,
        requested_from: String,
        requested_to: String,
        #[specta(type = Number)]
        inserted: u64,
    },
    UpToDate,
    NotListed,
    NeedsCoinId {
        candidates: Vec<CoinCandidateDto>,
    },
    JumpNeedsConfirmation {
        hour: String,
        previous_close: String,
        candidate_close: String,
        #[specta(type = Number)]
        inserted: u64,
    },
    Failed {
        failure: PriceFailureDto,
        http_status: Option<u16>,
        retryable: bool,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct AssetRefreshDto {
    pub asset: String,
    pub outcome: RefreshOutcomeDto,
    pub gap_days_filled: Option<u32>,
    pub gap_days_remaining: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum CategoryOutcomeDto {
    Categorized {
        category: String,
    },
    NoCoinId,
    Failed {
        failure: PriceFailureDto,
        http_status: Option<u16>,
    },
    Deferred,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct CategoryRefreshDto {
    pub asset: String,
    pub outcome: CategoryOutcomeDto,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct MarketRefreshDto {
    pub complete_through: String,
    pub prices: Vec<AssetRefreshDto>,
    pub categories: Vec<CategoryRefreshDto>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct SourceCloseDto {
    pub hour: String,
    pub close: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum SourcePreviewDto {
    Found {
        source: String,
        closes: Vec<SourceCloseDto>,
    },
    NotListed,
    NeedsCoinId {
        candidates: Vec<CoinCandidateDto>,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct MarketSettingsDto {
    pub benchmark_asset: String,
    pub target_allocation: BTreeMap<String, String>,
    pub coin_ids: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum BacktestWindowInput {
    Days90,
    Days365,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct BacktestPointDto {
    pub day: String,
    pub actual_index: Option<String>,
    pub target_index: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct BacktestDto {
    pub points: Vec<BacktestPointDto>,
    pub partial_days: u32,
}

fn optional_text(value: Option<Decimal>) -> Option<String> {
    value.map(decimal_text)
}

fn failure_dto(kind: PriceFailureKind) -> (PriceFailureDto, Option<u16>) {
    match kind {
        PriceFailureKind::RateLimited => (PriceFailureDto::RateLimited, None),
        PriceFailureKind::Network => (PriceFailureDto::Network, None),
        PriceFailureKind::Status(status) => (PriceFailureDto::Status, Some(status)),
        PriceFailureKind::Malformed => (PriceFailureDto::Malformed, None),
        PriceFailureKind::Rejected => (PriceFailureDto::Rejected, None),
        PriceFailureKind::Store => (PriceFailureDto::Store, None),
        PriceFailureKind::Other => (PriceFailureDto::Other, None),
    }
}

fn candidate_dtos(candidates: Vec<CoinCandidate>) -> Vec<CoinCandidateDto> {
    candidates
        .into_iter()
        .map(|candidate| CoinCandidateDto {
            id: candidate.id,
            symbol: candidate.symbol,
            name: candidate.name,
        })
        .collect()
}

pub fn refresh_outcome_dto(outcome: RefreshOutcome) -> RefreshOutcomeDto {
    match outcome {
        RefreshOutcome::Stored {
            source,
            requested,
            inserted,
        } => RefreshOutcomeDto::Stored {
            source,
            requested_from: timestamp_text(requested.start()),
            requested_to: timestamp_text(requested.end()),
            inserted,
        },
        RefreshOutcome::UpToDate => RefreshOutcomeDto::UpToDate,
        RefreshOutcome::NotListed => RefreshOutcomeDto::NotListed,
        RefreshOutcome::NeedsCoinId { candidates } => RefreshOutcomeDto::NeedsCoinId {
            candidates: candidate_dtos(candidates),
        },
        RefreshOutcome::JumpNeedsConfirmation {
            hour,
            previous_close,
            candidate_close,
            inserted,
        } => RefreshOutcomeDto::JumpNeedsConfirmation {
            hour: timestamp_text(hour),
            previous_close: decimal_text(previous_close),
            candidate_close: decimal_text(candidate_close),
            inserted,
        },
        RefreshOutcome::Failed {
            kind, retryable, ..
        } => {
            let (failure, http_status) = failure_dto(kind);
            RefreshOutcomeDto::Failed {
                failure,
                http_status,
                retryable,
            }
        }
    }
}

fn asset_refresh_dto(refresh: AssetRefresh) -> AssetRefreshDto {
    AssetRefreshDto {
        asset: refresh.asset,
        outcome: refresh_outcome_dto(refresh.outcome),
        gap_days_filled: refresh.gap_days_filled,
        gap_days_remaining: refresh.gap_days_remaining,
    }
}

fn category_outcome_dto(outcome: CategoryOutcome) -> CategoryOutcomeDto {
    match outcome {
        CategoryOutcome::Categorized(category) => CategoryOutcomeDto::Categorized {
            category: category.as_code().to_owned(),
        },
        CategoryOutcome::NoCoinId => CategoryOutcomeDto::NoCoinId,
        CategoryOutcome::Failed { kind, .. } => {
            let (failure, http_status) = failure_dto(kind);
            CategoryOutcomeDto::Failed {
                failure,
                http_status,
            }
        }
        CategoryOutcome::Deferred => CategoryOutcomeDto::Deferred,
    }
}

pub fn market_refresh_dto(
    prices: PriceRefreshReport,
    categories: CategoryRefreshReport,
) -> MarketRefreshDto {
    MarketRefreshDto {
        complete_through: timestamp_text(prices.complete_through),
        prices: prices.assets.into_iter().map(asset_refresh_dto).collect(),
        categories: categories
            .assets
            .into_iter()
            .map(|refresh| CategoryRefreshDto {
                asset: refresh.asset,
                outcome: category_outcome_dto(refresh.outcome),
            })
            .collect(),
    }
}

pub fn source_preview_dto(lookup: PriceLookup) -> SourcePreviewDto {
    match lookup {
        PriceLookup::Found(sourced) => SourcePreviewDto::Found {
            source: sourced.source,
            closes: sourced
                .closes
                .into_iter()
                .map(|close: HourlyClose| SourceCloseDto {
                    hour: timestamp_text(close.hour_start),
                    close: decimal_text(close.close),
                })
                .collect(),
        },
        PriceLookup::NotListed => SourcePreviewDto::NotListed,
        PriceLookup::NeedsCoinId(candidates) => SourcePreviewDto::NeedsCoinId {
            candidates: candidate_dtos(candidates),
        },
    }
}

pub fn valuation_dto(
    valuation: Valuation,
    drift: Vec<AllocationDrift>,
    categories: &BTreeMap<String, AssetCategory>,
    marks: &BTreeMap<String, LiveMark>,
    live_assets: &BTreeSet<String>,
) -> ValuationDto {
    let holdings = valuation
        .holdings
        .into_iter()
        .map(|holding| {
            let live = live_assets.contains(&holding.asset);
            let priced_at = match marks.get(&holding.asset) {
                Some(mark) if live => Some(mark.fetched_at),
                _ => holding.priced_at,
            };
            HoldingDto {
                category: categories
                    .get(&holding.asset)
                    .map(|category| category.as_code().to_owned()),
                quantity: decimal_text(holding.quantity),
                cost: decimal_text(holding.cost),
                price: optional_text(holding.price),
                priced_at: priced_at.map(timestamp_text),
                value: optional_text(holding.value),
                unrealized_pnl: optional_text(holding.unrealized_pnl),
                weight: optional_text(holding.weight),
                stale: holding.stale,
                live,
                asset: holding.asset,
            }
        })
        .collect();
    ValuationDto {
        cash: decimal_text(valuation.cash),
        cash_weight: optional_text(valuation.cash_weight),
        holdings,
        priced_value: decimal_text(valuation.priced_value),
        total_value: optional_text(valuation.total_value),
        unpriced_assets: valuation.unpriced_assets,
        is_partial: valuation.is_partial,
        dust_count: valuation.dust_count,
        dust_value: decimal_text(valuation.dust_value),
        drift: drift
            .into_iter()
            .map(|entry| AllocationDriftDto {
                asset: entry.asset,
                current_weight: optional_text(entry.current_weight),
                target_weight: optional_text(entry.target_weight),
                drift: optional_text(entry.drift),
            })
            .collect(),
    }
}

pub fn market_settings_dto(settings: &Settings) -> MarketSettingsDto {
    let as_text = |map: &BTreeMap<String, Decimal>| {
        map.iter()
            .map(|(asset, weight)| (asset.clone(), decimal_text(*weight)))
            .collect()
    };
    MarketSettingsDto {
        benchmark_asset: settings.benchmark_asset.clone(),
        target_allocation: as_text(&settings.target_allocation),
        coin_ids: settings.coin_ids.clone(),
    }
}

pub fn backtest_dto(backtest: AllocationBacktest) -> BacktestDto {
    BacktestDto {
        points: backtest
            .points
            .into_iter()
            .map(|point| BacktestPointDto {
                day: point.day.to_string(),
                actual_index: optional_text(point.actual_index),
                target_index: optional_text(point.target_index),
            })
            .collect(),
        partial_days: backtest.partial_days,
    }
}

pub fn target_allocation(
    target: BTreeMap<String, String>,
) -> Result<BTreeMap<String, Decimal>, CommandError> {
    let parsed = target
        .into_iter()
        .map(|(asset, weight)| Ok((asset, parse_decimal("target weight", &weight)?)))
        .collect::<Result<BTreeMap<_, _>, CommandError>>()?;
    ledger_app::validate_target_allocation(&parsed)?;
    Ok(parsed)
}

fn required_timestamp(field: &str, text: String) -> Result<DateTime<Utc>, CommandError> {
    parse_timestamp(field, Some(text))?.ok_or_else(|| {
        CommandError::new(
            CommandErrorKind::InvalidQuery,
            format!("{field} must be an RFC 3339 timestamp"),
        )
    })
}

fn backtest_window(window: BacktestWindowInput) -> BacktestWindow {
    match window {
        BacktestWindowInput::Days90 => BacktestWindow::Days90,
        BacktestWindowInput::Days365 => BacktestWindow::Days365,
    }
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
    let held: Vec<String> = ledger_app::current_state(ledger)
        .await?
        .positions
        .into_iter()
        .filter(|(_, position)| position.quantity > Decimal::ZERO)
        .map(|(asset, _)| asset)
        .collect();
    let marks = ticker.marks(&held, now).await;
    let overlay = LivePriceStore::new(prices, &marks, now);
    let valued = ledger_app::valuation(ledger, &overlay, clock).await?;
    let targets = ledger_app::load_settings(settings).await?.target_allocation;
    let drift = ledger_app::allocation_drift(&valued, &targets);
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
        .load_all()
        .await?
        .into_iter()
        .filter_map(|stored| stored.event.asset)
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

async fn change_settings(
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
pub async fn allocation_backtest(
    state: State<'_, AppState>,
    target: BTreeMap<String, String>,
    window: BacktestWindowInput,
) -> Result<BacktestDto, CommandError> {
    let store = state.store().await?;
    backtest(&store, &store, &SystemClock, target, window).await
}

#[cfg(test)]
mod tests {
    use std::{
        future::poll_fn,
        pin::pin,
        str::FromStr,
        sync::{
            Arc,
            atomic::{AtomicU32, Ordering},
        },
        task::Poll,
        time::Duration,
    };

    use chrono::TimeDelta;
    use ledger_app::{
        AppError, EventDraft, InMemoryCategoryStore, InMemoryLedgerStore, InMemoryPriceStore,
        InMemorySettingsStore, MAX_TARGET_ALLOCATION_ENTRIES, SaltSource, SourcedCloses,
        record_event,
    };
    use ledger_core::EventType;
    use tauri::async_runtime::{block_on, spawn};

    use super::*;
    use crate::live::TickerReply;

    struct FixedClock;

    impl Clock for FixedClock {
        fn now(&self) -> DateTime<Utc> {
            at("2026-02-01T10:20:30Z")
        }
    }

    struct FixedSalt;

    impl SaltSource for FixedSalt {
        fn next_salt(&self) -> Result<[u8; 32], AppError> {
            Ok([7; 32])
        }
    }

    struct NoSleep;

    impl Sleeper for NoSleep {
        async fn sleep(&self, _duration: Duration) {}
    }

    struct StaticTicker(TickerReply);

    impl TickerFetch for StaticTicker {
        async fn fetch(&self, _pairs: Option<&[String]>) -> TickerReply {
            self.0.clone()
        }
    }

    struct FakeSource;

    fn closes_from(range: HourRange, prices: &[&str]) -> PriceLookup {
        PriceLookup::Found(SourcedCloses {
            source: "binance".into(),
            closes: prices
                .iter()
                .zip(0..)
                .map(|(price, offset)| HourlyClose {
                    hour_start: range.start() + TimeDelta::hours(offset),
                    close: decimal(price),
                })
                .collect(),
        })
    }

    fn candidate() -> CoinCandidate {
        CoinCandidate {
            id: "made-up-coin".into(),
            symbol: "eth".into(),
            name: "Made Up".into(),
        }
    }

    impl PriceSource for FakeSource {
        async fn hourly_closes(
            &self,
            asset: &str,
            _coin_id: Option<&str>,
            range: HourRange,
        ) -> Result<PriceLookup, AppError> {
            match asset {
                "BTC" => Ok(closes_from(range, &["100", "101"])),
                "ETH" => Ok(PriceLookup::NeedsCoinId(vec![candidate()])),
                "SOL" => Ok(closes_from(range, &["10", "200"])),
                _ => Err(AppError::PriceSource {
                    kind: PriceFailureKind::Status(503),
                    detail: "made-up".into(),
                }),
            }
        }
    }

    impl CategorySource for FakeSource {
        async fn coin_categories(&self, _coin_id: &str) -> Result<Vec<String>, AppError> {
            Ok(vec!["Layer 1 (L1)".into()])
        }
    }

    fn at(text: &str) -> DateTime<Utc> {
        DateTime::parse_from_rfc3339(text)
            .unwrap()
            .with_timezone(&Utc)
    }

    fn decimal(text: &str) -> Decimal {
        Decimal::from_str(text).unwrap()
    }

    fn draft(
        event_type: EventType,
        asset: Option<&str>,
        quantity_and_price: Option<(&str, &str)>,
        amount: &str,
    ) -> EventDraft {
        EventDraft {
            event_type,
            asset: asset.map(str::to_owned),
            quantity: quantity_and_price.map(|(quantity, _)| decimal(quantity)),
            price_usd: quantity_and_price.map(|(_, price)| decimal(price)),
            amount_usd: decimal(amount),
            fee_usd: Decimal::ZERO,
            note: None,
            reverses_seq: None,
            occurred_at: at("2026-01-02T10:00:00Z"),
            source: "manual".into(),
        }
    }

    async fn ledger() -> InMemoryLedgerStore {
        let store = InMemoryLedgerStore::default();
        for event in [
            draft(EventType::Deposit, None, None, "1000"),
            draft(EventType::Buy, Some("BTC"), Some(("2", "100")), "200"),
            draft(EventType::Buy, Some("ETH"), Some(("10", "30")), "300"),
            draft(EventType::Buy, Some("SOL"), Some(("0.01", "50")), "0.5"),
        ] {
            record_event(&store, &FixedClock, &FixedSalt, event)
                .await
                .unwrap();
        }
        store
    }

    fn map(entries: &[(&str, &str)]) -> BTreeMap<String, String> {
        entries
            .iter()
            .map(|(key, value)| ((*key).to_owned(), (*value).to_owned()))
            .collect()
    }

    async fn settings_with(entries: &[(&str, &str)]) -> InMemorySettingsStore {
        let store = InMemorySettingsStore::default();
        let settings = Settings {
            risk_free_rate: decimal("0.04"),
            benchmark_asset: "ETH".into(),
            target_allocation: entries
                .iter()
                .map(|(asset, weight)| ((*asset).to_owned(), decimal(weight)))
                .collect(),
            backup_target: Some("made-up-target".into()),
            backup_interval_hours: Some(24),
            coin_ids: BTreeMap::from([("BTC".into(), "bitcoin".into())]),
        };
        store.save_settings(&settings).await.unwrap();
        store
    }

    type Flight = SingleFlight<u32, String>;

    fn counted(runs: &AtomicU32, value: Result<(), String>) -> Result<u32, String> {
        let run = runs.fetch_add(1, Ordering::SeqCst) + 1;
        value.map(|()| run)
    }

    #[test]
    fn single_flight_coalesces_overlapping_runs() {
        let flight = Flight::new();
        let runs = AtomicU32::new(0);
        let gate = Mutex::new(());
        block_on(async {
            let closed = gate.lock().await;
            let mut first = pin!(flight.run(Instant::now(), Duration::ZERO, async {
                let _open = gate.lock().await;
                counted(&runs, Ok(()))
            }));
            let mut second = pin!(flight.run(Instant::now(), Duration::ZERO, async {
                counted(&runs, Ok(()))
            }));
            poll_fn(|context| {
                assert!(first.as_mut().poll(context).is_pending());
                assert!(second.as_mut().poll(context).is_pending());
                Poll::Ready(())
            })
            .await;
            drop(closed);
            assert_eq!((first.await, second.await), (Ok(1), Ok(1)));
        });
        assert_eq!(runs.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn overlapping_waiters_share_an_error_but_a_later_call_runs_again() {
        let flight = Flight::new();
        let runs = AtomicU32::new(0);
        let gate = Mutex::new(());
        block_on(async {
            let closed = gate.lock().await;
            let mut first = pin!(flight.run(Instant::now(), REFRESH_REUSE_FOR, async {
                let _open = gate.lock().await;
                counted(&runs, Err("made-up failure".into()))
            }));
            let mut second = pin!(flight.run(Instant::now(), REFRESH_REUSE_FOR, async {
                counted(&runs, Ok(()))
            }));
            poll_fn(|context| {
                assert!(first.as_mut().poll(context).is_pending());
                assert!(second.as_mut().poll(context).is_pending());
                Poll::Ready(())
            })
            .await;
            drop(closed);
            let failed = Err("made-up failure".to_owned());
            assert_eq!((first.await, second.await), (failed.clone(), failed));
            let retried = flight
                .run(Instant::now(), REFRESH_REUSE_FOR, async {
                    counted(&runs, Ok(()))
                })
                .await;
            assert_eq!(retried, Ok(2));
        });
    }

    #[test]
    fn a_panicking_run_releases_the_slot() {
        let flight = Arc::new(Flight::new());
        let panicking = Arc::clone(&flight);
        let joined = block_on(spawn(async move {
            panicking
                .run(Instant::now(), REFRESH_REUSE_FOR, async {
                    panic!("made-up panic")
                })
                .await
        }));
        assert!(joined.is_err());
        let next = block_on(flight.run(Instant::now(), REFRESH_REUSE_FOR, async { Ok(7) }));
        assert_eq!(next, Ok(7));
    }

    #[test]
    fn a_recent_success_is_reused_until_the_minimum_interval_passes() {
        let flight = Flight::new();
        let runs = AtomicU32::new(0);
        block_on(async {
            let first = flight
                .run(Instant::now(), REFRESH_REUSE_FOR, async {
                    counted(&runs, Ok(()))
                })
                .await;
            let within = flight
                .run(Instant::now(), REFRESH_REUSE_FOR, async {
                    counted(&runs, Ok(()))
                })
                .await;
            let soon = Instant::now() + Duration::from_secs(29);
            let near_end = flight
                .run(soon, REFRESH_REUSE_FOR, async { counted(&runs, Ok(())) })
                .await;
            assert_eq!((first, within, near_end), (Ok(1), Ok(1), Ok(1)));
            let after = Instant::now() + REFRESH_REUSE_FOR + Duration::from_secs(1);
            let rerun = flight
                .run(after, REFRESH_REUSE_FOR, async { counted(&runs, Ok(())) })
                .await;
            assert_eq!(rerun, Ok(2));
        });
    }

    #[test]
    fn target_map_is_limited_at_the_command_boundary() {
        let full: BTreeMap<String, String> = (0..MAX_TARGET_ALLOCATION_ENTRIES)
            .map(|index| (format!("A{index}"), "0".to_owned()))
            .collect();
        assert_eq!(
            target_allocation(full.clone()).unwrap().len(),
            MAX_TARGET_ALLOCATION_ENTRIES
        );
        let mut over = full;
        over.insert("OVER".into(), "0".into());
        assert_eq!(
            target_allocation(over).unwrap_err().kind,
            CommandErrorKind::InvalidSettings
        );
        for symbol in ["", "btc", "BTC ", "B-TC", "ВТС", &"A".repeat(21)] {
            assert_eq!(
                target_allocation(map(&[(symbol, "0.1")])).unwrap_err().kind,
                CommandErrorKind::InvalidSettings,
                "{symbol:?}"
            );
        }
        let duplicated: BTreeMap<String, String> =
            serde_json::from_str(r#"{"BTC":"0.9","BTC":"0.2"}"#).unwrap();
        assert_eq!(
            target_allocation(duplicated).unwrap(),
            BTreeMap::from([("BTC".to_owned(), decimal("0.2"))])
        );
    }

    #[test]
    fn exponent_decimals_serialise_as_plain_strings() {
        let tiny = Decimal::from_scientific("2.5e-8").unwrap();
        let large = Decimal::from_scientific("1.5e10").unwrap();
        let outcome = refresh_outcome_dto(RefreshOutcome::JumpNeedsConfirmation {
            hour: at("2026-02-01T08:00:00Z"),
            previous_close: large,
            candidate_close: tiny,
            inserted: 0,
        });
        let RefreshOutcomeDto::JumpNeedsConfirmation {
            previous_close,
            candidate_close,
            ..
        } = outcome
        else {
            panic!("expected a jump confirmation");
        };
        assert_eq!(previous_close, "15000000000");
        assert_eq!(candidate_close, "0.000000025");
        let weights = market_settings_dto(&Settings {
            target_allocation: BTreeMap::from([(
                "BTC".to_owned(),
                Decimal::from_scientific("5e-1").unwrap(),
            )]),
            ..Settings::default()
        });
        assert_eq!(weights.target_allocation["BTC"], "0.5");
    }

    #[test]
    fn refresh_reports_every_outcome_the_ui_acts_on() {
        block_on(async {
            let ledger = ledger().await;
            let prices = InMemoryPriceStore::default();
            let settings = settings_with(&[("ADA", "0.1")]).await;
            let categories = InMemoryCategoryStore::default();
            let report = refresh_market_data(
                &ledger,
                &prices,
                &settings,
                &categories,
                &FakeSource,
                &FakeSource,
                &FixedClock,
                &NoSleep,
            )
            .await
            .unwrap();
            assert_eq!(report.complete_through, "2026-02-01T10:00:00.000000Z");
            let outcome = |asset: &str| {
                report
                    .prices
                    .iter()
                    .find(|refresh| refresh.asset == asset)
                    .unwrap()
                    .outcome
                    .clone()
            };
            let assets: Vec<&str> = report.prices.iter().map(|r| r.asset.as_str()).collect();
            assert_eq!(assets, vec!["ADA", "BTC", "ETH", "SOL"]);
            assert_eq!(
                outcome("ADA"),
                RefreshOutcomeDto::Failed {
                    failure: PriceFailureDto::Status,
                    http_status: Some(503),
                    retryable: true,
                }
            );
            assert!(matches!(
                outcome("BTC"),
                RefreshOutcomeDto::Stored { inserted: 2, .. }
            ));
            assert_eq!(
                outcome("ETH"),
                RefreshOutcomeDto::NeedsCoinId {
                    candidates: vec![CoinCandidateDto {
                        id: "made-up-coin".into(),
                        symbol: "eth".into(),
                        name: "Made Up".into(),
                    }],
                }
            );
            let RefreshOutcomeDto::JumpNeedsConfirmation {
                previous_close,
                candidate_close,
                ..
            } = outcome("SOL")
            else {
                panic!("expected a jump confirmation");
            };
            assert_eq!(
                (previous_close.as_str(), candidate_close.as_str()),
                ("10", "200")
            );
            assert_eq!(
                report.categories,
                vec![
                    CategoryRefreshDto {
                        asset: "BTC".into(),
                        outcome: CategoryOutcomeDto::Categorized {
                            category: "layer1".into()
                        },
                    },
                    CategoryRefreshDto {
                        asset: "ETH".into(),
                        outcome: CategoryOutcomeDto::NoCoinId,
                    },
                    CategoryRefreshDto {
                        asset: "SOL".into(),
                        outcome: CategoryOutcomeDto::NoCoinId,
                    },
                ]
            );
        });
    }

    fn live_ticker(body: &str) -> LiveTicker<StaticTicker> {
        LiveTicker::new(StaticTicker(TickerReply::Body(body.as_bytes().to_vec())))
    }

    #[test]
    fn valuation_overlays_live_marks_and_maps_decimals_as_strings() {
        block_on(async {
            let ledger = ledger().await;
            let prices = InMemoryPriceStore::default();
            prices
                .insert_closes(
                    "BTC",
                    "binance",
                    &[HourlyClose {
                        hour_start: at("2026-02-01T09:00:00Z"),
                        close: decimal("100"),
                    }],
                )
                .await
                .unwrap();
            prices
                .insert_closes(
                    "SOL",
                    "binance",
                    &[HourlyClose {
                        hour_start: at("2026-01-30T09:00:00Z"),
                        close: decimal("50"),
                    }],
                )
                .await
                .unwrap();
            let settings = settings_with(&[("BTC", "0.5")]).await;
            let categories = InMemoryCategoryStore::default();
            categories
                .upsert_category("BTC", AssetCategory::Layer1, at("2026-01-01T00:00:00Z"))
                .await
                .unwrap();
            let ticker = live_ticker(r#"[{"symbol":"BTCUSDT","price":"110.5"}]"#);
            let dto = live_valuation(
                &ledger,
                &prices,
                &settings,
                &categories,
                &ticker,
                &FixedClock,
            )
            .await
            .unwrap();
            let btc = &dto.holdings[0];
            assert_eq!(btc.asset, "BTC");
            assert_eq!(btc.price.as_deref(), Some("110.5"));
            assert_eq!(btc.value.as_deref(), Some("221"));
            assert_eq!(btc.unrealized_pnl.as_deref(), Some("21"));
            assert_eq!(
                btc.priced_at.as_deref(),
                Some("2026-02-01T10:20:30.000000Z")
            );
            assert!(btc.live && !btc.stale);
            assert_eq!(btc.category.as_deref(), Some("layer1"));
            let eth = dto.holdings.iter().find(|h| h.asset == "ETH").unwrap();
            assert_eq!((eth.price.clone(), eth.value.clone()), (None, None));
            assert_eq!((eth.priced_at.clone(), eth.weight.clone()), (None, None));
            assert!(!eth.live);
            assert_eq!(eth.category, None);
            assert!(dto.is_partial);
            assert_eq!(dto.total_value, None);
            assert_eq!(dto.unpriced_assets, vec!["ETH".to_owned()]);
            assert_eq!(dto.cash, "499.5");
            assert_eq!(dto.dust_count, 1);
            assert_eq!(dto.dust_value, "0.5");
            let btc_drift = dto.drift.iter().find(|d| d.asset == "BTC").unwrap();
            assert_eq!(btc_drift.target_weight.as_deref(), Some("0.5"));
            assert_eq!(btc_drift.drift, None);
        });
    }

    #[test]
    fn valuation_without_marks_uses_stored_closes_and_flags_stale_ones() {
        block_on(async {
            let ledger = InMemoryLedgerStore::default();
            for event in [
                draft(EventType::Deposit, None, None, "100"),
                draft(EventType::Buy, Some("BTC"), Some(("1", "50")), "50"),
            ] {
                record_event(&ledger, &FixedClock, &FixedSalt, event)
                    .await
                    .unwrap();
            }
            let prices = InMemoryPriceStore::default();
            prices
                .insert_closes(
                    "BTC",
                    "binance",
                    &[HourlyClose {
                        hour_start: at("2026-01-30T09:00:00Z"),
                        close: decimal("60"),
                    }],
                )
                .await
                .unwrap();
            let ticker = LiveTicker::new(StaticTicker(TickerReply::Failed));
            let dto = live_valuation(
                &ledger,
                &prices,
                &InMemorySettingsStore::default(),
                &InMemoryCategoryStore::default(),
                &ticker,
                &FixedClock,
            )
            .await
            .unwrap();
            let btc = &dto.holdings[0];
            assert!(!btc.live && btc.stale);
            assert_eq!(
                btc.priced_at.as_deref(),
                Some("2026-01-30T09:00:00.000000Z")
            );
            assert_eq!(dto.total_value.as_deref(), Some("110"));
            assert_eq!(
                btc.weight.as_deref(),
                Some(decimal_text(decimal("60") / decimal("110")).as_str())
            );
            assert!(!dto.is_partial);
        });
    }

    #[test]
    fn coin_id_update_keeps_every_other_setting() {
        block_on(async {
            let store = settings_with(&[("BTC", "0.6")]).await;
            let before = store.load_settings().await.unwrap();
            let lock = Mutex::new(());
            let dto = assign_coin_id(&store, &lock, "ETH".into(), "ethereum".into())
                .await
                .unwrap();
            assert_eq!(
                dto.coin_ids,
                map(&[("BTC", "bitcoin"), ("ETH", "ethereum")])
            );
            assert_eq!(dto.target_allocation, map(&[("BTC", "0.6")]));
            assert_eq!(dto.benchmark_asset, "ETH");
            let after = store.load_settings().await.unwrap();
            assert_eq!(
                after,
                Settings {
                    coin_ids: after.coin_ids.clone(),
                    ..before
                }
            );
        });
    }

    #[test]
    fn target_update_keeps_every_other_setting() {
        block_on(async {
            let store = settings_with(&[("BTC", "0.6")]).await;
            let before = store.load_settings().await.unwrap();
            let lock = Mutex::new(());
            let dto =
                replace_target_allocation(&store, &lock, map(&[("ETH", "0.25"), ("USDT", "0.1")]))
                    .await
                    .unwrap();
            assert_eq!(
                dto.target_allocation,
                map(&[("ETH", "0.25"), ("USDT", "0.1")])
            );
            let after = store.load_settings().await.unwrap();
            assert_eq!(after.target_allocation["ETH"], decimal("0.25"));
            assert_eq!(
                after,
                Settings {
                    target_allocation: after.target_allocation.clone(),
                    ..before
                }
            );
            assert_eq!(market_settings(&store).await.unwrap(), dto);
        });
    }

    #[test]
    fn untrusted_settings_input_is_rejected_before_anything_is_saved() {
        block_on(async {
            let store = settings_with(&[("BTC", "0.6")]).await;
            let before = store.load_settings().await.unwrap();
            let lock = Mutex::new(());
            for (asset, coin_id, kind) in [
                ("eth", "ethereum", CommandErrorKind::InvalidQuery),
                ("ETH ", "ethereum", CommandErrorKind::InvalidQuery),
                ("ETH", "Ethereum", CommandErrorKind::InvalidQuery),
                ("ETH", "", CommandErrorKind::InvalidQuery),
                ("ETH", "eth/../x", CommandErrorKind::InvalidQuery),
                ("USDT", "tether", CommandErrorKind::InvalidSettings),
            ] {
                let error = assign_coin_id(&store, &lock, asset.into(), coin_id.into())
                    .await
                    .unwrap_err();
                assert_eq!(error.kind, kind, "{asset} {coin_id}");
            }
            for (target, kind) in [
                (map(&[("BTC", "abc")]), CommandErrorKind::InvalidQuery),
                (map(&[("BTC", "1e-1")]), CommandErrorKind::InvalidQuery),
                (map(&[("btc", "0.1")]), CommandErrorKind::InvalidSettings),
                (
                    map(&[("BTC", "0.6"), ("ETH", "0.5")]),
                    CommandErrorKind::InvalidSettings,
                ),
                (map(&[("BTC", "-0.1")]), CommandErrorKind::InvalidSettings),
            ] {
                let replaced = replace_target_allocation(&store, &lock, target.clone())
                    .await
                    .unwrap_err();
                assert_eq!(replaced.kind, kind, "{target:?}");
                let ledger = InMemoryLedgerStore::default();
                let prices = InMemoryPriceStore::default();
                let tested = backtest(
                    &ledger,
                    &prices,
                    &FixedClock,
                    target,
                    BacktestWindowInput::Days90,
                )
                .await
                .unwrap_err();
                assert_eq!(tested.kind, kind);
            }
            assert_eq!(store.load_settings().await.unwrap(), before);
        });
    }

    #[test]
    fn backtest_runs_a_candidate_target_without_saving_it() {
        block_on(async {
            let ledger = ledger().await;
            let prices = InMemoryPriceStore::default();
            let result = backtest(
                &ledger,
                &prices,
                &FixedClock,
                map(&[("BTC", "0.5")]),
                BacktestWindowInput::Days90,
            )
            .await
            .unwrap();
            assert_eq!(result.points.len(), 90);
            assert_eq!(result.points.last().unwrap().day, "2026-01-31");
            assert!(
                result
                    .points
                    .iter()
                    .all(|point| point.actual_index.is_none())
            );
            assert_eq!(result.partial_days, 0);
            let year = backtest(
                &ledger,
                &prices,
                &FixedClock,
                BTreeMap::new(),
                BacktestWindowInput::Days365,
            )
            .await
            .unwrap();
            assert_eq!(year.points.len(), 365);
        });
    }

    #[test]
    fn source_preview_and_jump_acceptance_validate_their_input() {
        block_on(async {
            let settings = settings_with(&[]).await;
            let preview = source_preview(
                &settings,
                &FakeSource,
                "BTC".into(),
                "2026-01-31T00:00:00Z".into(),
                "2026-01-31T02:00:00Z".into(),
            )
            .await
            .unwrap();
            assert_eq!(
                preview,
                SourcePreviewDto::Found {
                    source: "binance".into(),
                    closes: vec![
                        SourceCloseDto {
                            hour: "2026-01-31T00:00:00.000000Z".into(),
                            close: "100".into(),
                        },
                        SourceCloseDto {
                            hour: "2026-01-31T01:00:00.000000Z".into(),
                            close: "101".into(),
                        },
                    ],
                }
            );
            for (asset, from, to) in [
                ("btc", "2026-01-31T00:00:00Z", "2026-01-31T02:00:00Z"),
                ("BTC", "2026-01-31T00:30:00Z", "2026-01-31T02:00:00Z"),
                ("BTC", "2026-01-31T02:00:00Z", "2026-01-31T00:00:00Z"),
                ("BTC", "yesterday", "2026-01-31T02:00:00Z"),
                ("BTC", "", "2026-01-31T02:00:00Z"),
                ("BTC", "2026-13-01T00:00:00Z", "2026-01-31T02:00:00Z"),
                ("BTC", "2026-01-31T00:00:00.5Z", "2026-01-31T02:00:00Z"),
                ("BTC", "2026-01-31T00:00:00Z", "2026-01-31T02:00:01Z"),
            ] {
                let error =
                    source_preview(&settings, &FakeSource, asset.into(), from.into(), to.into())
                        .await
                        .unwrap_err();
                assert_eq!(error.kind, CommandErrorKind::InvalidQuery);
            }
        });
    }

    struct PriceAndSettings {
        prices: InMemoryPriceStore,
        settings: InMemorySettingsStore,
    }

    impl PriceStore for PriceAndSettings {
        async fn last_stored_hour(&self, asset: &str) -> Result<Option<DateTime<Utc>>, AppError> {
            self.prices.last_stored_hour(asset).await
        }

        async fn insert_closes(
            &self,
            asset: &str,
            source: &str,
            closes: &[HourlyClose],
        ) -> Result<u64, AppError> {
            self.prices.insert_closes(asset, source, closes).await
        }

        async fn latest_close(&self, asset: &str) -> Result<Option<HourlyClose>, AppError> {
            self.prices.latest_close(asset).await
        }

        async fn daily_closes(
            &self,
            asset: &str,
            first_day: chrono::NaiveDate,
            last_day: chrono::NaiveDate,
        ) -> Result<BTreeMap<chrono::NaiveDate, Decimal>, AppError> {
            self.prices.daily_closes(asset, first_day, last_day).await
        }

        async fn price_series(
            &self,
            asset: &str,
            interval: ledger_app::PriceInterval,
            range: HourRange,
        ) -> Result<Vec<ledger_app::PricePoint>, AppError> {
            self.prices.price_series(asset, interval, range).await
        }
    }

    impl SettingsStore for PriceAndSettings {
        async fn load_settings(&self) -> Result<Settings, AppError> {
            self.settings.load_settings().await
        }

        async fn save_settings(&self, settings: &Settings) -> Result<(), AppError> {
            self.settings.save_settings(settings).await
        }
    }

    #[test]
    fn accepted_jump_stores_the_confirmed_closes() {
        block_on(async {
            let store = PriceAndSettings {
                prices: InMemoryPriceStore::default(),
                settings: settings_with(&[]).await,
            };
            store
                .insert_closes(
                    "SOL",
                    "binance",
                    &[HourlyClose {
                        hour_start: at("2026-02-01T07:00:00Z"),
                        close: decimal("10"),
                    }],
                )
                .await
                .unwrap();
            for (hour, expected) in [
                ("2026-02-01T08:00:00", "10"),
                ("", "10"),
                ("2026-02-01T08:30:00Z", "10"),
                ("2026-02-01T09:00:00Z", "10"),
                ("2026-02-01T08:00:00Z", "ten"),
                ("2026-02-01T08:00:00Z", "11"),
            ] {
                assert!(
                    confirm_price_jump(
                        &store,
                        &FakeSource,
                        &FixedClock,
                        "SOL".into(),
                        hour.into(),
                        expected.into()
                    )
                    .await
                    .is_err()
                );
            }
            let outcome = confirm_price_jump(
                &store,
                &FakeSource,
                &FixedClock,
                "SOL".into(),
                "2026-02-01T08:00:00Z".into(),
                "10".into(),
            )
            .await
            .unwrap();
            assert!(matches!(
                outcome,
                RefreshOutcomeDto::JumpNeedsConfirmation { inserted: 1, .. }
            ));
        });
    }

    #[test]
    fn failure_kinds_map_without_detail() {
        let failed = refresh_outcome_dto(RefreshOutcome::Failed {
            kind: PriceFailureKind::RateLimited,
            retryable: true,
            detail: "made-up secret detail".into(),
        });
        let json = serde_json::to_string(&failed).unwrap();
        assert_eq!(
            json,
            r#"{"status":"failed","failure":"rate_limited","http_status":null,"retryable":true}"#
        );
        let deferred =
            serde_json::to_string(&category_outcome_dto(CategoryOutcome::Deferred)).unwrap();
        assert_eq!(deferred, r#"{"status":"deferred"}"#);
    }
}
