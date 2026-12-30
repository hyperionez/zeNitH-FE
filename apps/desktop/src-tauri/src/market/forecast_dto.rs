use ledger_app::{
    AnchorTiming, AssetForecast, AssetTrackRecord, CoverageSummary, ForecastRiskReport,
    LevelForecast, PortfolioForecast, TrackDay,
};
use serde::Serialize;
use specta_typescript::Number;

use super::{UndefinedReasonDto, statistic_text, undefined_reason};
use crate::dto::timestamp_text;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum ForecastAnchorDto {
    Pending,
    BeforeEnd { block_time: String },
    AfterEnd { block_time: String },
}

impl From<AnchorTiming> for ForecastAnchorDto {
    fn from(timing: AnchorTiming) -> Self {
        match timing {
            AnchorTiming::Pending => Self::Pending,
            AnchorTiming::BeforeEnd { block_time } => Self::BeforeEnd {
                block_time: timestamp_text(block_time),
            },
            AnchorTiming::AfterEnd { block_time } => Self::AfterEnd {
                block_time: timestamp_text(block_time),
            },
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct LevelForecastDto {
    pub level: u8,
    pub value_at_risk: Option<String>,
    pub expected_shortfall: Option<String>,
}

fn level_dto(level: &LevelForecast) -> LevelForecastDto {
    LevelForecastDto {
        level: level.level,
        value_at_risk: level.value_at_risk.and_then(statistic_text),
        expected_shortfall: level.expected_shortfall.and_then(statistic_text),
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct AssetForecastDto {
    pub asset: String,
    pub model: String,
    pub valid_from: String,
    pub valid_to: String,
    pub volatility_1d: Option<String>,
    pub volatility_7d: Option<String>,
    pub levels: Vec<LevelForecastDto>,
    pub weight: Option<String>,
    pub anchor: ForecastAnchorDto,
}

fn asset_dto(forecast: &AssetForecast) -> AssetForecastDto {
    AssetForecastDto {
        asset: forecast.asset.clone(),
        model: forecast.model.clone(),
        valid_from: timestamp_text(forecast.valid_from),
        valid_to: timestamp_text(forecast.valid_to),
        volatility_1d: statistic_text(forecast.volatility_1d),
        volatility_7d: forecast.volatility_7d.and_then(statistic_text),
        levels: forecast.levels.iter().map(level_dto).collect(),
        weight: forecast.weight.and_then(statistic_text),
        anchor: forecast.anchor.into(),
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct PortfolioForecastDto {
    pub volatility_1d: Option<String>,
    pub levels: Vec<LevelForecastDto>,
    pub covered_weight: Option<String>,
    pub uncovered_assets: Vec<String>,
}

fn portfolio_dto(portfolio: &PortfolioForecast) -> PortfolioForecastDto {
    PortfolioForecastDto {
        volatility_1d: statistic_text(portfolio.volatility_1d),
        levels: portfolio.levels.iter().map(level_dto).collect(),
        covered_weight: statistic_text(portfolio.covered_weight),
        uncovered_assets: portfolio.uncovered_assets.clone(),
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct LevelValueDto {
    pub level: u8,
    pub value: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct LevelBreachDto {
    pub level: u8,
    pub breached: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct TrackDayDto {
    pub day: String,
    pub forecast_volatility: Option<String>,
    pub realized_volatility: Option<String>,
    pub realized_return: Option<String>,
    pub value_at_risk: Vec<LevelValueDto>,
    pub breaches: Vec<LevelBreachDto>,
    pub anchor: ForecastAnchorDto,
}

fn track_day_dto(day: &TrackDay) -> TrackDayDto {
    TrackDayDto {
        day: day.day.to_string(),
        forecast_volatility: statistic_text(day.forecast_volatility),
        realized_volatility: day.realized_volatility.and_then(statistic_text),
        realized_return: day.realized_return.and_then(statistic_text),
        value_at_risk: day
            .value_at_risk
            .iter()
            .map(|(level, value)| LevelValueDto {
                level: *level,
                value: statistic_text(*value),
            })
            .collect(),
        breaches: day
            .breaches
            .iter()
            .map(|(level, breached)| LevelBreachDto {
                level: *level,
                breached: *breached,
            })
            .collect(),
        anchor: day.anchor.into(),
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct CoverageDto {
    pub level: u8,
    #[specta(type = Number)]
    pub observations: usize,
    #[specta(type = Number)]
    pub violations: usize,
    pub kupiec_p_value: Option<String>,
    pub christoffersen_p_value: Option<String>,
    pub mean_fz0: Option<String>,
    #[specta(type = Number)]
    pub fz0_observations: usize,
}

fn coverage_dto(coverage: &CoverageSummary) -> CoverageDto {
    CoverageDto {
        level: coverage.level,
        observations: coverage.observations,
        violations: coverage.violations,
        kupiec_p_value: statistic_text(coverage.kupiec_p_value),
        christoffersen_p_value: statistic_text(coverage.christoffersen_p_value),
        mean_fz0: coverage.mean_fz0.and_then(statistic_text),
        fz0_observations: coverage.fz0_observations,
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct AssetTrackRecordDto {
    pub asset: String,
    pub days: Vec<TrackDayDto>,
    #[specta(type = Number)]
    pub verified_days: usize,
    pub coverage: Vec<CoverageDto>,
}

fn track_record_dto(record: &AssetTrackRecord) -> AssetTrackRecordDto {
    AssetTrackRecordDto {
        asset: record.asset.clone(),
        days: record.days.iter().map(track_day_dto).collect(),
        verified_days: record.verified_days,
        coverage: record.coverage.iter().map(coverage_dto).collect(),
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct ForecastRiskDto {
    pub generated_at: String,
    #[specta(type = Number)]
    pub forecast_count: u64,
    pub assets: Vec<AssetForecastDto>,
    pub missing_assets: Vec<String>,
    pub portfolio: Option<PortfolioForecastDto>,
    pub portfolio_unavailable: Option<UndefinedReasonDto>,
    pub track_record: Vec<AssetTrackRecordDto>,
}

pub fn forecast_risk_dto(report: &ForecastRiskReport) -> ForecastRiskDto {
    let (portfolio, portfolio_unavailable) = match &report.portfolio {
        Ok(portfolio) => (Some(portfolio_dto(portfolio)), None),
        Err(reason) => (None, Some(undefined_reason(reason))),
    };
    ForecastRiskDto {
        generated_at: timestamp_text(report.generated_at),
        forecast_count: report.forecast_count,
        assets: report.assets.iter().map(asset_dto).collect(),
        missing_assets: report.missing_assets.clone(),
        portfolio,
        portfolio_unavailable,
        track_record: report.track_record.iter().map(track_record_dto).collect(),
    }
}
