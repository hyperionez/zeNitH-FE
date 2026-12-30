use chrono::{DateTime, Duration, Utc};
use ledger_app::{
    AssetCoverage, AssetMarketStats, CarriedPrice, CoveredDailyReturn, PerformanceOverview,
    PerformancePeriod, PeriodPerformance, RebalanceLeg, RebalancePlan, RebalanceSkip,
    STALE_AFTER_HOURS, Undefined,
};
use rust_decimal::Decimal;
use serde::Serialize;
use specta_typescript::Number;

use super::dto::optional_text;
use crate::dto::{decimal_text, timestamp_text};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum PerformancePeriodDto {
    Day,
    Week,
    Month,
    Quarter,
    YearToDate,
    Year,
    SinceInception,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct CarriedPriceDto {
    pub asset: String,
    pub close_day: String,
    #[specta(type = Number)]
    pub age_days: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct PeriodPerformanceDto {
    pub period: PerformancePeriodDto,
    pub start: String,
    pub starts_at_inception: bool,
    pub start_value: Option<String>,
    pub change_usd: Option<String>,
    pub change_ratio: Option<String>,
    pub net_flow_usd: Option<String>,
    pub time_weighted_return: Option<String>,
    pub benchmark_return: Option<String>,
    pub excess_return: Option<String>,
    pub partial: bool,
    pub held_at_cost: Vec<String>,
    pub carried_prices: Vec<CarriedPriceDto>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum PartialReasonDto {
    HeldAtCost,
    CarriedPrice,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct PartialCauseDto {
    pub asset: String,
    pub reason: PartialReasonDto,
    pub close_day: Option<String>,
    #[specta(type = Option<Number>)]
    pub age_days: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct DailyPerformanceDto {
    pub day: String,
    pub value: Option<String>,
    pub daily_return: Option<String>,
    pub partial: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub partial_causes: Vec<PartialCauseDto>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct PerformanceOverviewDto {
    pub as_of: String,
    pub benchmark_asset: String,
    pub value_now: String,
    pub held_at_cost: Vec<String>,
    pub periods: Vec<PeriodPerformanceDto>,
    pub daily: Vec<DailyPerformanceDto>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct AssetMarketStatsDto {
    pub asset: String,
    pub held: bool,
    pub targeted: bool,
    pub is_benchmark: bool,
    pub last_price: Option<String>,
    pub priced_at: Option<String>,
    pub change_24h: Option<String>,
    pub change_7d: Option<String>,
    pub change_30d: Option<String>,
    pub pnl_24h_usd: Option<String>,
    pub pnl_24h_bps: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum RebalanceSkipDto {
    Unpriced,
    BelowThreshold,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct RebalanceLegDto {
    pub asset: String,
    pub price: Option<String>,
    pub priced_at: Option<String>,
    pub stale: bool,
    pub current_value: Option<String>,
    pub current_weight: Option<String>,
    pub target_weight: String,
    pub target_value: Option<String>,
    pub value_delta: Option<String>,
    pub quantity_delta: Option<String>,
    pub skipped: Option<RebalanceSkipDto>,
    pub scaled_to_cash: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct RebalancePlanDto {
    pub priced_value: String,
    pub legs: Vec<RebalanceLegDto>,
    pub cash_after: String,
    pub cash_short: bool,
    pub unpriced_assets: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum PriceRouteDto {
    Binance,
    Coingecko,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum CoverageStatusDto {
    Ok,
    InvalidSymbol,
    NoPrices,
    Stale,
    Gaps,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct AssetCoverageDto {
    pub asset: String,
    pub held: bool,
    pub targeted: bool,
    pub is_benchmark: bool,
    pub source: PriceRouteDto,
    pub coin_id: Option<String>,
    pub stored_close: Option<String>,
    pub stored_close_hour: Option<String>,
    pub first_close_day: Option<String>,
    pub last_close_day: Option<String>,
    pub missing_days: u32,
    pub status: CoverageStatusDto,
}

fn defined(value: Result<Decimal, Undefined>) -> Option<String> {
    value.ok().map(decimal_text)
}

fn period_dto(period: PerformancePeriod) -> PerformancePeriodDto {
    match period {
        PerformancePeriod::Day => PerformancePeriodDto::Day,
        PerformancePeriod::Week => PerformancePeriodDto::Week,
        PerformancePeriod::Month => PerformancePeriodDto::Month,
        PerformancePeriod::Quarter => PerformancePeriodDto::Quarter,
        PerformancePeriod::YearToDate => PerformancePeriodDto::YearToDate,
        PerformancePeriod::Year => PerformancePeriodDto::Year,
        PerformancePeriod::SinceInception => PerformancePeriodDto::SinceInception,
    }
}

fn carried_dtos(carried: Vec<CarriedPrice>) -> Vec<CarriedPriceDto> {
    carried
        .into_iter()
        .map(|price| CarriedPriceDto {
            asset: price.asset,
            close_day: price.close_day.to_string(),
            age_days: price.age_days,
        })
        .collect()
}

fn period_performance_dto(performance: PeriodPerformance) -> PeriodPerformanceDto {
    PeriodPerformanceDto {
        partial: performance.is_partial(),
        period: period_dto(performance.period),
        start: timestamp_text(performance.start),
        starts_at_inception: performance.starts_at_inception,
        start_value: defined(performance.start_value),
        change_usd: defined(performance.change_usd),
        change_ratio: defined(performance.change_ratio),
        net_flow_usd: defined(performance.net_flow_usd),
        time_weighted_return: defined(performance.time_weighted_return),
        benchmark_return: defined(performance.benchmark_return),
        excess_return: defined(performance.excess_return),
        held_at_cost: performance.held_at_cost,
        carried_prices: carried_dtos(performance.carried_prices),
    }
}

fn partial_causes(
    held_at_cost: Vec<String>,
    carried_prices: Vec<CarriedPrice>,
) -> Vec<PartialCauseDto> {
    let held = held_at_cost.into_iter().map(|asset| PartialCauseDto {
        asset,
        reason: PartialReasonDto::HeldAtCost,
        close_day: None,
        age_days: None,
    });
    let carried = carried_prices.into_iter().map(|price| PartialCauseDto {
        asset: price.asset,
        reason: PartialReasonDto::CarriedPrice,
        close_day: Some(price.close_day.to_string()),
        age_days: Some(price.age_days),
    });
    held.chain(carried).collect()
}

fn daily_dto(daily: CoveredDailyReturn) -> DailyPerformanceDto {
    DailyPerformanceDto {
        partial: !daily.held_at_cost.is_empty() || !daily.carried_prices.is_empty(),
        day: daily.day.to_string(),
        value: defined(daily.value),
        daily_return: defined(daily.daily_return),
        partial_causes: partial_causes(daily.held_at_cost, daily.carried_prices),
    }
}

pub fn performance_overview_dto(overview: PerformanceOverview) -> PerformanceOverviewDto {
    PerformanceOverviewDto {
        as_of: timestamp_text(overview.as_of),
        benchmark_asset: overview.benchmark_asset,
        value_now: decimal_text(overview.value_now),
        held_at_cost: overview.held_at_cost,
        periods: overview
            .periods
            .into_iter()
            .map(period_performance_dto)
            .collect(),
        daily: overview.daily.into_iter().map(daily_dto).collect(),
    }
}

pub fn market_stats_dto(stats: AssetMarketStats) -> AssetMarketStatsDto {
    AssetMarketStatsDto {
        asset: stats.asset,
        held: stats.held,
        targeted: stats.targeted,
        is_benchmark: stats.is_benchmark,
        last_price: optional_text(stats.last_price),
        priced_at: stats.priced_at.map(timestamp_text),
        change_24h: optional_text(stats.change_24h),
        change_7d: optional_text(stats.change_7d),
        change_30d: optional_text(stats.change_30d),
        pnl_24h_usd: optional_text(stats.pnl_24h_usd),
        pnl_24h_bps: optional_text(stats.pnl_24h_bps),
    }
}

fn rebalance_leg_dto(leg: RebalanceLeg) -> RebalanceLegDto {
    RebalanceLegDto {
        asset: leg.asset,
        price: optional_text(leg.price),
        priced_at: leg.priced_at.map(timestamp_text),
        stale: leg.stale,
        current_value: optional_text(leg.current_value),
        current_weight: optional_text(leg.current_weight),
        target_weight: decimal_text(leg.target_weight),
        target_value: optional_text(leg.target_value),
        value_delta: optional_text(leg.value_delta),
        quantity_delta: optional_text(leg.quantity_delta),
        skipped: leg.skipped.map(|skip| match skip {
            RebalanceSkip::Unpriced => RebalanceSkipDto::Unpriced,
            RebalanceSkip::BelowThreshold => RebalanceSkipDto::BelowThreshold,
        }),
        scaled_to_cash: leg.scaled_to_cash,
    }
}

pub fn rebalance_plan_dto(plan: RebalancePlan) -> RebalancePlanDto {
    RebalancePlanDto {
        priced_value: decimal_text(plan.priced_value),
        cash_short: plan.legs.iter().any(|leg| leg.scaled_to_cash),
        legs: plan.legs.into_iter().map(rebalance_leg_dto).collect(),
        cash_after: decimal_text(plan.cash_after),
        unpriced_assets: plan.unpriced_assets,
    }
}

fn coverage_status(coverage: &AssetCoverage, now: DateTime<Utc>) -> CoverageStatusDto {
    let stale = coverage
        .latest_close
        .is_none_or(|close| now - close.hour_start > Duration::hours(STALE_AFTER_HOURS));
    if !coverage.symbol_valid {
        CoverageStatusDto::InvalidSymbol
    } else if !coverage.has_stored_closes {
        CoverageStatusDto::NoPrices
    } else if stale {
        CoverageStatusDto::Stale
    } else if coverage.missing_days > 0 {
        CoverageStatusDto::Gaps
    } else {
        CoverageStatusDto::Ok
    }
}

pub fn coverage_dto(coverage: AssetCoverage, now: DateTime<Utc>) -> AssetCoverageDto {
    let status = coverage_status(&coverage, now);
    let source = if coverage.coin_id.is_some() || !ledger_app::is_exchange_symbol(&coverage.asset) {
        PriceRouteDto::Coingecko
    } else {
        PriceRouteDto::Binance
    };
    AssetCoverageDto {
        held: coverage.held,
        targeted: coverage.targeted,
        is_benchmark: coverage.is_benchmark,
        source,
        coin_id: coverage.coin_id,
        stored_close: coverage.latest_close.map(|close| decimal_text(close.close)),
        stored_close_hour: coverage
            .latest_close
            .map(|close| timestamp_text(close.hour_start)),
        first_close_day: coverage.first_close_day.map(|day| day.to_string()),
        last_close_day: coverage.last_close_day.map(|day| day.to_string()),
        missing_days: coverage.missing_days,
        status,
        asset: coverage.asset,
    }
}
