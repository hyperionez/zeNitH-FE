use analytics::HistogramBin;
use ledger_app::{
    AssetAttribution, AssetShock, BenchmarkMetrics, CorrelationReport, DrawdownPoint,
    ExcludedAsset, ExclusionReason, ForwardRisk, MonthlyReturn, PerformanceHistory,
    PerformanceMetrics, ReturnAttribution, RiskReport, RiskWindow, RollingPoint, ShockMethod,
    StressReport, StressResult, StressScenario, Undefined, WeightedAsset,
};
use serde::{Deserialize, Serialize};
use specta_typescript::Number;

use crate::dto::decimal_text;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum RiskWindowInput {
    Days30,
    Days90,
    Days365,
    SinceInception,
}

pub fn risk_window(window: RiskWindowInput) -> RiskWindow {
    match window {
        RiskWindowInput::Days30 => RiskWindow::ThirtyDays,
        RiskWindowInput::Days90 => RiskWindow::NinetyDays,
        RiskWindowInput::Days365 => RiskWindow::OneYear,
        RiskWindowInput::SinceInception => RiskWindow::SinceInception,
    }
}

pub fn statistic_text(value: f64) -> Option<String> {
    value.is_finite().then(|| value.to_string())
}

fn optional_statistic(value: Option<f64>) -> Option<String> {
    value.and_then(statistic_text)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum UndefinedReasonDto {
    NoHistory,
    FirstDay,
    ZeroPriorValue,
    PriorDayUndefined,
    MissingPrice,
    ReplayFailed,
    ArithmeticOverflow,
    Gap,
    EmptyPortfolio,
    NotComputable,
}

pub fn undefined_reason(undefined: &Undefined) -> UndefinedReasonDto {
    match undefined {
        Undefined::NoHistory => UndefinedReasonDto::NoHistory,
        Undefined::FirstDay => UndefinedReasonDto::FirstDay,
        Undefined::ZeroPriorValue => UndefinedReasonDto::ZeroPriorValue,
        Undefined::PriorDayUndefined => UndefinedReasonDto::PriorDayUndefined,
        Undefined::MissingPrice { .. } => UndefinedReasonDto::MissingPrice,
        Undefined::ReplayFailed(_) => UndefinedReasonDto::ReplayFailed,
        Undefined::ArithmeticOverflow => UndefinedReasonDto::ArithmeticOverflow,
        Undefined::Gap { .. } => UndefinedReasonDto::Gap,
        Undefined::EmptyPortfolio => UndefinedReasonDto::EmptyPortfolio,
        Undefined::NotComputable => UndefinedReasonDto::NotComputable,
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct RiskMetricsDto {
    #[specta(type = Number)]
    pub days: usize,
    pub total_return: Option<String>,
    pub annualized_return: Option<String>,
    pub annualized_volatility: Option<String>,
    pub max_drawdown: Option<String>,
    pub sharpe_ratio: Option<String>,
    pub sortino_ratio: Option<String>,
    pub calmar_ratio: Option<String>,
    pub value_at_risk: Option<String>,
    pub conditional_value_at_risk: Option<String>,
    pub best_day: Option<String>,
    pub worst_day: Option<String>,
    pub positive_day_ratio: Option<String>,
}

fn metrics_dto(metrics: &PerformanceMetrics) -> RiskMetricsDto {
    RiskMetricsDto {
        days: metrics.days,
        total_return: statistic_text(metrics.total_return),
        annualized_return: optional_statistic(metrics.annualized_return),
        annualized_volatility: optional_statistic(metrics.annualized_volatility),
        max_drawdown: statistic_text(metrics.max_drawdown),
        sharpe_ratio: optional_statistic(metrics.sharpe_ratio),
        sortino_ratio: optional_statistic(metrics.sortino_ratio),
        calmar_ratio: optional_statistic(metrics.calmar_ratio),
        value_at_risk: optional_statistic(metrics.value_at_risk),
        conditional_value_at_risk: optional_statistic(metrics.conditional_value_at_risk),
        best_day: optional_statistic(metrics.best_day),
        worst_day: optional_statistic(metrics.worst_day),
        positive_day_ratio: optional_statistic(metrics.positive_day_ratio),
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct BenchmarkMetricsDto {
    pub asset: String,
    pub benchmark_total_return: Option<String>,
    pub beta: Option<String>,
    pub correlation: Option<String>,
    pub jensen_alpha: Option<String>,
    pub tracking_error: Option<String>,
    pub information_ratio: Option<String>,
    pub treynor_ratio: Option<String>,
}

fn benchmark_dto(benchmark: &BenchmarkMetrics) -> BenchmarkMetricsDto {
    BenchmarkMetricsDto {
        asset: benchmark.asset.clone(),
        benchmark_total_return: statistic_text(benchmark.benchmark_total_return),
        beta: optional_statistic(benchmark.beta),
        correlation: optional_statistic(benchmark.correlation),
        jensen_alpha: optional_statistic(benchmark.jensen_alpha),
        tracking_error: optional_statistic(benchmark.tracking_error),
        information_ratio: optional_statistic(benchmark.information_ratio),
        treynor_ratio: optional_statistic(benchmark.treynor_ratio),
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct WeightedAssetDto {
    pub asset: String,
    pub weight: String,
    pub risk_contribution: Option<String>,
}

fn weighted_asset_dto(asset: &WeightedAsset) -> WeightedAssetDto {
    WeightedAssetDto {
        asset: asset.asset.clone(),
        weight: decimal_text(asset.weight),
        risk_contribution: optional_statistic(asset.risk_contribution),
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(tag = "reason", rename_all = "snake_case")]
pub enum ExclusionDto {
    Unpriced {
        asset: String,
    },
    ShortHistory {
        asset: String,
        #[specta(type = Number)]
        days: usize,
    },
}

fn exclusion_dto(excluded: &ExcludedAsset) -> ExclusionDto {
    let asset = excluded.asset.clone();
    match excluded.reason {
        ExclusionReason::Unpriced => ExclusionDto::Unpriced { asset },
        ExclusionReason::ShortHistory { days } => ExclusionDto::ShortHistory { asset, days },
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct ForwardRiskDto {
    pub first_day: String,
    pub excluded_assets: Vec<ExclusionDto>,
    pub assets: Vec<WeightedAssetDto>,
    pub metrics: RiskMetricsDto,
    pub benchmark: Option<BenchmarkMetricsDto>,
    pub diversification_ratio: Option<String>,
    pub herfindahl_index: Option<String>,
    pub effective_position_count: Option<String>,
    pub largest_weight: Option<String>,
}

fn forward_dto(forward: &ForwardRisk) -> ForwardRiskDto {
    ForwardRiskDto {
        first_day: forward.first_day.to_string(),
        excluded_assets: forward.excluded_assets.iter().map(exclusion_dto).collect(),
        assets: forward.assets.iter().map(weighted_asset_dto).collect(),
        metrics: metrics_dto(&forward.metrics),
        benchmark: forward.benchmark.as_ref().ok().map(benchmark_dto),
        diversification_ratio: optional_statistic(forward.diversification_ratio),
        herfindahl_index: optional_statistic(forward.herfindahl_index),
        effective_position_count: optional_statistic(forward.effective_position_count),
        largest_weight: optional_statistic(forward.largest_weight),
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct RiskReportDto {
    pub through_day: String,
    pub risk_free_rate: String,
    pub benchmark_asset: String,
    pub forward: Option<ForwardRiskDto>,
    pub forward_undefined: Option<UndefinedReasonDto>,
    #[specta(type = Number)]
    pub historical_days: usize,
    #[specta(type = Number)]
    pub historical_partial_days: usize,
    pub historical: Option<RiskMetricsDto>,
    pub historical_benchmark: Option<BenchmarkMetricsDto>,
}

pub fn risk_report_dto(report: RiskReport) -> RiskReportDto {
    RiskReportDto {
        through_day: report.through_day.to_string(),
        risk_free_rate: decimal_text(report.risk_free_rate),
        benchmark_asset: report.benchmark_asset,
        forward: report.forward.as_ref().ok().map(forward_dto),
        forward_undefined: report.forward.as_ref().err().map(undefined_reason),
        historical_days: report.historical.daily_returns.len(),
        historical_partial_days: report.historical.partial_days,
        historical: report.historical.metrics.as_ref().ok().map(metrics_dto),
        historical_benchmark: report.historical.benchmark.as_ref().ok().map(benchmark_dto),
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum ShockMethodDto {
    Benchmark,
    Beta,
    AssumedBetaOne,
    Fixed,
    Historical,
    BetaProxy,
    Stable,
}

fn shock_method(method: &ShockMethod) -> ShockMethodDto {
    match method {
        ShockMethod::Benchmark => ShockMethodDto::Benchmark,
        ShockMethod::Beta => ShockMethodDto::Beta,
        ShockMethod::AssumedBetaOne => ShockMethodDto::AssumedBetaOne,
        ShockMethod::Fixed => ShockMethodDto::Fixed,
        ShockMethod::Historical => ShockMethodDto::Historical,
        ShockMethod::BetaProxy => ShockMethodDto::BetaProxy,
        ShockMethod::Stable => ShockMethodDto::Stable,
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum StressScenarioDto {
    BenchmarkShock {
        benchmark_shock: Option<String>,
    },
    BenchmarkAndAltcoinShock {
        benchmark_shock: Option<String>,
        altcoin_shock: Option<String>,
    },
    HistoricalReplay {
        first_day: String,
        last_day: String,
        benchmark_return: Option<String>,
    },
}

fn scenario_dto(scenario: &StressScenario) -> StressScenarioDto {
    match scenario {
        StressScenario::BenchmarkShock { benchmark_shock } => StressScenarioDto::BenchmarkShock {
            benchmark_shock: statistic_text(*benchmark_shock),
        },
        StressScenario::BenchmarkAndAltcoinShock {
            benchmark_shock,
            altcoin_shock,
        } => StressScenarioDto::BenchmarkAndAltcoinShock {
            benchmark_shock: statistic_text(*benchmark_shock),
            altcoin_shock: statistic_text(*altcoin_shock),
        },
        StressScenario::HistoricalReplay {
            first_day,
            last_day,
            benchmark_return,
        } => StressScenarioDto::HistoricalReplay {
            first_day: first_day.to_string(),
            last_day: last_day.to_string(),
            benchmark_return: statistic_text(*benchmark_return),
        },
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct AssetShockDto {
    pub asset: String,
    pub value: String,
    pub weight: Option<String>,
    pub beta: Option<String>,
    pub shock: Option<String>,
    pub impact_usd: String,
    pub method: ShockMethodDto,
}

fn asset_shock_dto(shock: &AssetShock) -> AssetShockDto {
    AssetShockDto {
        asset: shock.asset.clone(),
        value: decimal_text(shock.value),
        weight: shock.weight.map(decimal_text),
        beta: optional_statistic(shock.beta),
        shock: statistic_text(shock.shock),
        impact_usd: decimal_text(shock.impact_usd),
        method: shock_method(&shock.method),
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct StressResultDto {
    pub scenario: StressScenarioDto,
    pub impact_usd: String,
    pub impact_ratio: Option<String>,
    pub assets: Vec<AssetShockDto>,
}

fn stress_result_dto(result: &StressResult) -> StressResultDto {
    StressResultDto {
        scenario: scenario_dto(&result.scenario),
        impact_usd: decimal_text(result.impact_usd),
        impact_ratio: result.impact_ratio.map(decimal_text),
        assets: result.assets.iter().map(asset_shock_dto).collect(),
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct StressReportDto {
    pub through_day: String,
    pub benchmark_asset: String,
    pub priced_value: String,
    pub unpriced_assets: Vec<String>,
    pub scenarios: Vec<StressResultDto>,
    pub historical_replay: Option<StressResultDto>,
}

pub fn stress_report_dto(report: StressReport) -> StressReportDto {
    StressReportDto {
        through_day: report.through_day.to_string(),
        benchmark_asset: report.benchmark_asset,
        priced_value: decimal_text(report.priced_value),
        unpriced_assets: report.unpriced_assets,
        scenarios: report.scenarios.iter().map(stress_result_dto).collect(),
        historical_replay: report
            .historical_replay
            .as_ref()
            .ok()
            .map(stress_result_dto),
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct CorrelationReportDto {
    #[specta(type = Number)]
    pub effective_days: i64,
    pub through_day: String,
    pub assets: Vec<String>,
    pub values: Vec<Vec<Option<String>>>,
    #[specta(type = Vec<Vec<Number>>)]
    pub observations: Vec<Vec<usize>>,
}

pub fn correlation_dto(report: CorrelationReport) -> CorrelationReportDto {
    CorrelationReportDto {
        effective_days: report.effective_days,
        through_day: report.through_day.to_string(),
        assets: report.assets,
        values: report
            .values
            .into_iter()
            .map(|row| row.into_iter().map(optional_statistic).collect())
            .collect(),
        observations: report.observations,
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct RollingPointDto {
    pub day: String,
    pub annualized_volatility: Option<String>,
    pub sharpe_ratio: Option<String>,
}

fn rolling_dto(point: &RollingPoint) -> RollingPointDto {
    RollingPointDto {
        day: point.day.to_string(),
        annualized_volatility: optional_statistic(point.annualized_volatility),
        sharpe_ratio: optional_statistic(point.sharpe_ratio),
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct DrawdownPointDto {
    pub day: String,
    pub drawdown: Option<String>,
}

fn drawdown_dto(point: &DrawdownPoint) -> DrawdownPointDto {
    DrawdownPointDto {
        day: point.day.to_string(),
        drawdown: statistic_text(point.drawdown),
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct MonthlyReturnDto {
    #[specta(type = Number)]
    pub year: i32,
    #[specta(type = Number)]
    pub month: u32,
    #[specta(type = Number)]
    pub days: usize,
    pub portfolio: Option<String>,
    pub benchmark: Option<String>,
}

fn monthly_dto(month: &MonthlyReturn) -> MonthlyReturnDto {
    MonthlyReturnDto {
        year: month.year,
        month: month.month,
        days: month.days,
        portfolio: statistic_text(month.portfolio),
        benchmark: optional_statistic(month.benchmark),
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct HistogramBinDto {
    pub lower: Option<String>,
    pub upper: Option<String>,
    #[specta(type = Number)]
    pub count: usize,
}

fn bin_dto(bin: &HistogramBin) -> HistogramBinDto {
    HistogramBinDto {
        lower: statistic_text(bin.lower),
        upper: statistic_text(bin.upper),
        count: bin.count,
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct PerformanceHistoryDto {
    pub through_day: String,
    pub benchmark_asset: String,
    pub risk_free_rate: String,
    #[specta(type = Number)]
    pub defined_days: usize,
    #[specta(type = Number)]
    pub partial_days: usize,
    pub rolling: Vec<RollingPointDto>,
    pub drawdown: Vec<DrawdownPointDto>,
    pub monthly: Vec<MonthlyReturnDto>,
    pub bins: Vec<HistogramBinDto>,
    pub value_at_risk: Option<String>,
    #[specta(type = Option<Number>)]
    pub value_at_risk_bin: Option<usize>,
}

pub fn performance_history_dto(history: PerformanceHistory) -> PerformanceHistoryDto {
    PerformanceHistoryDto {
        through_day: history.through_day.to_string(),
        benchmark_asset: history.benchmark_asset,
        risk_free_rate: decimal_text(history.risk_free_rate),
        defined_days: history.defined_days,
        partial_days: history.partial_days,
        rolling: history.rolling.iter().map(rolling_dto).collect(),
        drawdown: history.drawdown.iter().map(drawdown_dto).collect(),
        monthly: history.monthly.iter().map(monthly_dto).collect(),
        bins: history.distribution.bins.iter().map(bin_dto).collect(),
        value_at_risk: optional_statistic(history.distribution.value_at_risk),
        value_at_risk_bin: history.distribution.value_at_risk_bin,
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct AssetAttributionDto {
    pub asset: String,
    pub contribution: Option<String>,
}

fn attribution_asset_dto(asset: &AssetAttribution) -> AssetAttributionDto {
    AssetAttributionDto {
        asset: asset.asset.clone(),
        contribution: statistic_text(asset.contribution),
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct ReturnAttributionDto {
    pub through_day: String,
    #[specta(type = Number)]
    pub defined_days: usize,
    pub assets: Vec<AssetAttributionDto>,
    pub time_weighted_return: Option<String>,
    pub residual_trading_and_events: Option<String>,
    pub residual_compounding: Option<String>,
}

pub fn attribution_dto(attribution: ReturnAttribution) -> ReturnAttributionDto {
    ReturnAttributionDto {
        through_day: attribution.through_day.to_string(),
        defined_days: attribution.defined_days,
        assets: attribution
            .assets
            .iter()
            .map(attribution_asset_dto)
            .collect(),
        time_weighted_return: statistic_text(attribution.time_weighted_return),
        residual_trading_and_events: statistic_text(attribution.residual_trading_and_events),
        residual_compounding: statistic_text(attribution.residual_compounding),
    }
}
