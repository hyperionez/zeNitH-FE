use std::collections::{BTreeMap, BTreeSet};

use chrono::{DateTime, Utc};
use ledger_app::{
    AllocationBacktest, AllocationDrift, AssetCategory, AssetRefresh, BacktestWindow,
    CategoryOutcome, CategoryRefreshReport, CoinCandidate, HourlyClose, PriceFailureKind,
    PriceLookup, PriceRefreshReport, RefreshOutcome, Settings, Valuation,
};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use specta_typescript::Number;

use crate::{
    dto::{decimal_text, parse_decimal, parse_timestamp, timestamp_text},
    error::{CommandError, CommandErrorKind},
    live::LiveMark,
};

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
    pub realized_pnl: String,
    pub unrealized_pnl: String,
    pub unrealized_pnl_ratio: Option<String>,
    pub priced_cost: String,
    pub unpriced_cost: String,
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
    pub risk_free_rate_percent: String,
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

pub(super) fn optional_text(value: Option<Decimal>) -> Option<String> {
    value.map(decimal_text)
}

pub(super) fn failure_dto(kind: PriceFailureKind) -> (PriceFailureDto, Option<u16>) {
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

pub(super) fn candidate_dtos(candidates: Vec<CoinCandidate>) -> Vec<CoinCandidateDto> {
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

pub(super) fn asset_refresh_dto(refresh: AssetRefresh) -> AssetRefreshDto {
    AssetRefreshDto {
        asset: refresh.asset,
        outcome: refresh_outcome_dto(refresh.outcome),
        gap_days_filled: refresh.gap_days_filled,
        gap_days_remaining: refresh.gap_days_remaining,
    }
}

pub(super) fn category_outcome_dto(outcome: CategoryOutcome) -> CategoryOutcomeDto {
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
        realized_pnl: decimal_text(valuation.realized_pnl),
        unrealized_pnl: decimal_text(valuation.unrealized_pnl),
        unrealized_pnl_ratio: optional_text(valuation.unrealized_pnl_ratio),
        priced_cost: decimal_text(valuation.priced_cost),
        unpriced_cost: decimal_text(valuation.unpriced_cost),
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
        risk_free_rate_percent: decimal_text(settings.risk_free_rate * Decimal::ONE_HUNDRED),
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

pub(super) fn required_timestamp(field: &str, text: String) -> Result<DateTime<Utc>, CommandError> {
    parse_timestamp(field, Some(text))?.ok_or_else(|| {
        CommandError::new(
            CommandErrorKind::InvalidQuery,
            format!("{field} must be an RFC 3339 timestamp"),
        )
    })
}

pub(super) fn backtest_window(window: BacktestWindowInput) -> BacktestWindow {
    match window {
        BacktestWindowInput::Days90 => BacktestWindow::Days90,
        BacktestWindowInput::Days365 => BacktestWindow::Days365,
    }
}
