use ledger_app::{
    AssetRiskAttribution, CorrelationSource, ForecastRiskAttributionReport, MultivariateFhsMode,
    PortfolioRiskAttribution, TailCount,
};
use serde::Serialize;
use specta_typescript::Number;

use super::{UndefinedReasonDto, statistic_text, undefined_reason};
use crate::dto::timestamp_text;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum CorrelationSourceDto {
    DynamicSnapshot,
    #[serde(rename = "sample_fallback_90d")]
    SampleFallback90d,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum FhsModeDto {
    Direct,
    CholeskyRecolored,
}

impl From<MultivariateFhsMode> for FhsModeDto {
    fn from(mode: MultivariateFhsMode) -> Self {
        match mode {
            MultivariateFhsMode::Direct => Self::Direct,
            MultivariateFhsMode::CholeskyRecolored => Self::CholeskyRecolored,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum AttributionTierDto {
    Core,
    ShortHistory,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct TailCountDto {
    pub level: u8,
    #[specta(type = Number)]
    pub tail_count: usize,
    #[specta(type = Number)]
    pub sample_count: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct EffectiveBetsDto {
    pub effective_bets: Option<String>,
    #[specta(type = Number)]
    pub risky_asset_count: usize,
    pub efficiency_ratio: Option<String>,
    pub factor_shares: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct BtcFactorDto {
    pub portfolio_beta: Option<String>,
    pub systematic_volatility: Option<String>,
    pub idiosyncratic_volatility: Option<String>,
    pub r_squared: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct AssetRiskAttributionDto {
    pub asset: String,
    pub tier: AttributionTierDto,
    pub weight: Option<String>,
    pub mctr: Option<String>,
    pub component_vol: Option<String>,
    pub vol_share: Option<String>,
    pub component_es_95: Option<String>,
    pub es_95_share: Option<String>,
    pub component_es_99: Option<String>,
    pub es_99_share: Option<String>,
    pub btc_beta: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct PortfolioRiskAttributionDto {
    pub correlation_source: CorrelationSourceDto,
    pub correlation_model: Option<String>,
    pub correlation_as_of_date: Option<String>,
    pub correlation_fallback_reason: Option<String>,
    pub fhs_mode: FhsModeDto,
    pub volatility_covered_weight: Option<String>,
    pub volatility_core_weight: Option<String>,
    pub tail_covered_weight: Option<String>,
    pub uncovered_volatility_assets: Vec<String>,
    pub vol_only_short_history_assets: Vec<String>,
    pub tail_counts: Vec<TailCountDto>,
    pub asset_attributions: Vec<AssetRiskAttributionDto>,
    pub effective_bets: Option<EffectiveBetsDto>,
    pub btc_factor: Option<BtcFactorDto>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct ForecastRiskAttributionDto {
    pub generated_at: String,
    pub portfolio: Option<PortfolioRiskAttributionDto>,
    pub portfolio_unavailable: Option<UndefinedReasonDto>,
}

fn level_value(values: &[(u8, f64)], level: u8) -> Option<String> {
    values
        .iter()
        .find(|(entry, _)| *entry == level)
        .and_then(|(_, value)| statistic_text(*value))
}

fn asset_dto(attribution: &AssetRiskAttribution) -> AssetRiskAttributionDto {
    AssetRiskAttributionDto {
        asset: attribution.asset.clone(),
        tier: if attribution.short_history {
            AttributionTierDto::ShortHistory
        } else {
            AttributionTierDto::Core
        },
        weight: statistic_text(attribution.weight),
        mctr: statistic_text(attribution.marginal_volatility),
        component_vol: statistic_text(attribution.component_volatility),
        vol_share: statistic_text(attribution.volatility_share),
        component_es_95: level_value(&attribution.component_es, 95),
        es_95_share: level_value(&attribution.component_es_share, 95),
        component_es_99: level_value(&attribution.component_es, 99),
        es_99_share: level_value(&attribution.component_es_share, 99),
        btc_beta: attribution.btc_beta.and_then(statistic_text),
    }
}

fn tail_count_dto(count: &TailCount) -> TailCountDto {
    TailCountDto {
        level: count.level,
        tail_count: count.tail_count,
        sample_count: count.sample_count,
    }
}

fn portfolio_dto(portfolio: &PortfolioRiskAttribution) -> PortfolioRiskAttributionDto {
    let (correlation_source, correlation_model, correlation_as_of_date, fallback_reason) =
        match &portfolio.correlation_source {
            CorrelationSource::DynamicSnapshot {
                method,
                as_of_date,
                fallback_reason,
            } => (
                CorrelationSourceDto::DynamicSnapshot,
                Some(method.clone()),
                Some(as_of_date.to_string()),
                fallback_reason.clone(),
            ),
            CorrelationSource::SampleFallback90d => {
                (CorrelationSourceDto::SampleFallback90d, None, None, None)
            }
        };
    let core_weight = portfolio.volatility_covered_weight
        - portfolio
            .asset_attributions
            .iter()
            .filter(|attribution| attribution.short_history)
            .map(|attribution| attribution.weight)
            .sum::<f64>();
    PortfolioRiskAttributionDto {
        correlation_source,
        correlation_model,
        correlation_as_of_date,
        correlation_fallback_reason: fallback_reason,
        fhs_mode: portfolio.fhs_mode.into(),
        volatility_covered_weight: statistic_text(portfolio.volatility_covered_weight),
        volatility_core_weight: statistic_text(core_weight),
        tail_covered_weight: statistic_text(portfolio.var_covered_weight),
        uncovered_volatility_assets: portfolio.volatility_uncovered_assets.clone(),
        vol_only_short_history_assets: portfolio
            .var_uncovered_assets
            .iter()
            .filter(|asset| !portfolio.volatility_uncovered_assets.contains(asset))
            .cloned()
            .collect(),
        tail_counts: portfolio.tail_counts.iter().map(tail_count_dto).collect(),
        asset_attributions: portfolio.asset_attributions.iter().map(asset_dto).collect(),
        effective_bets: portfolio
            .effective_bets
            .as_ref()
            .map(|bets| EffectiveBetsDto {
                effective_bets: statistic_text(bets.effective_bets),
                risky_asset_count: bets.risky_asset_count,
                efficiency_ratio: statistic_text(bets.efficiency_ratio),
                factor_shares: bets
                    .factor_shares
                    .iter()
                    .filter_map(|share| statistic_text(*share))
                    .collect(),
            }),
        btc_factor: portfolio.btc_factor.as_ref().map(|factor| BtcFactorDto {
            portfolio_beta: statistic_text(factor.portfolio_beta),
            systematic_volatility: statistic_text(factor.systematic_volatility),
            idiosyncratic_volatility: statistic_text(factor.idiosyncratic_volatility),
            r_squared: statistic_text(factor.r_squared),
        }),
    }
}

pub fn forecast_risk_attribution_dto(
    report: &ForecastRiskAttributionReport,
) -> ForecastRiskAttributionDto {
    let (portfolio, portfolio_unavailable) = match &report.portfolio {
        Ok(portfolio) => (Some(portfolio_dto(portfolio)), None),
        Err(reason) => (None, Some(undefined_reason(reason))),
    };
    ForecastRiskAttributionDto {
        generated_at: timestamp_text(report.generated_at),
        portfolio,
        portfolio_unavailable,
    }
}
