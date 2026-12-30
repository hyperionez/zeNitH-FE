use ledger_app::{
    AnomalyReport, EcodFeatureKind, MarketAnomaly, MarketAnomalyDirection, MarketAnomalySignal,
    TransactionAnomaly, TransactionAnomalyCode, TransactionAnomalyConfirmation,
    TransactionAnomalyLayer, TransactionAnomalyStatus,
};
use serde::{Deserialize, Serialize};
use specta_typescript::Number;

use super::statistic_text;
use crate::dto::{event_type_name, timestamp_text};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum MarketAnomalySignalDto {
    AbsReturn,
    VarianceSurprise,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum MarketAnomalyDirectionDto {
    Up,
    Down,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct MarketAnomalyDto {
    pub asset: String,
    pub day: String,
    pub signal: MarketAnomalySignalDto,
    pub method: String,
    pub observed_value: String,
    pub threshold_zq: String,
    pub target_q: String,
    pub excess_ratio: String,
    pub direction: Option<MarketAnomalyDirectionDto>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum TransactionAnomalyLayerDto {
    Rule,
    Ecod,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum TransactionAnomalyCodeDto {
    PriceDeviation,
    ExcessiveFee,
    NearDuplicate,
    EcodOutlier,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum EcodFeatureKindDto {
    NotionalUsd,
    FeeRatio,
    PriceDeviation,
    TimeGapSeconds,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum TransactionAnomalyStatusDto {
    ConfirmedValid,
    NeedsReversal,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct TransactionAnomalyConfirmationDto {
    #[specta(type = Number)]
    pub seq: u64,
    pub code: TransactionAnomalyCodeDto,
    pub status: TransactionAnomalyStatusDto,
    pub note: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct TransactionAnomalyDto {
    #[specta(type = Number)]
    pub seq: u64,
    pub occurred_at: String,
    pub event_type: String,
    pub asset: Option<String>,
    pub layer: TransactionAnomalyLayerDto,
    pub code: TransactionAnomalyCodeDto,
    pub observed_value: String,
    pub threshold_value: String,
    pub top_feature: Option<EcodFeatureKindDto>,
    pub top_feature_percentile: Option<String>,
    #[specta(type = Option<Number>)]
    pub peer_seq: Option<u64>,
    pub confirmation: Option<TransactionAnomalyConfirmationDto>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct AnomalyReportDto {
    pub generated_at: String,
    pub market_anomalies: Vec<MarketAnomalyDto>,
    pub transaction_anomalies: Vec<TransactionAnomalyDto>,
    pub ecod_active_groups: Vec<String>,
    #[specta(type = Number)]
    pub open_transaction_anomaly_count: usize,
    #[specta(type = Number)]
    pub needs_reversal_count: usize,
    #[specta(type = Number)]
    pub confirmed_valid_count: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, specta::Type)]
pub struct ConfirmTransactionAnomalyInput {
    #[specta(type = Number)]
    pub seq: u64,
    pub code: TransactionAnomalyCodeDto,
    pub status: TransactionAnomalyStatusDto,
    pub note: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, specta::Type)]
pub struct UnconfirmTransactionAnomalyInput {
    #[specta(type = Number)]
    pub seq: u64,
    pub code: TransactionAnomalyCodeDto,
}

impl From<TransactionAnomalyCode> for TransactionAnomalyCodeDto {
    fn from(code: TransactionAnomalyCode) -> Self {
        match code {
            TransactionAnomalyCode::PriceDeviation => Self::PriceDeviation,
            TransactionAnomalyCode::ExcessiveFee => Self::ExcessiveFee,
            TransactionAnomalyCode::NearDuplicate => Self::NearDuplicate,
            TransactionAnomalyCode::EcodOutlier => Self::EcodOutlier,
        }
    }
}

impl From<TransactionAnomalyCodeDto> for TransactionAnomalyCode {
    fn from(code: TransactionAnomalyCodeDto) -> Self {
        match code {
            TransactionAnomalyCodeDto::PriceDeviation => Self::PriceDeviation,
            TransactionAnomalyCodeDto::ExcessiveFee => Self::ExcessiveFee,
            TransactionAnomalyCodeDto::NearDuplicate => Self::NearDuplicate,
            TransactionAnomalyCodeDto::EcodOutlier => Self::EcodOutlier,
        }
    }
}

impl From<TransactionAnomalyStatus> for TransactionAnomalyStatusDto {
    fn from(status: TransactionAnomalyStatus) -> Self {
        match status {
            TransactionAnomalyStatus::ConfirmedValid => Self::ConfirmedValid,
            TransactionAnomalyStatus::NeedsReversal => Self::NeedsReversal,
        }
    }
}

impl From<TransactionAnomalyStatusDto> for TransactionAnomalyStatus {
    fn from(status: TransactionAnomalyStatusDto) -> Self {
        match status {
            TransactionAnomalyStatusDto::ConfirmedValid => Self::ConfirmedValid,
            TransactionAnomalyStatusDto::NeedsReversal => Self::NeedsReversal,
        }
    }
}

impl From<&TransactionAnomalyConfirmation> for TransactionAnomalyConfirmationDto {
    fn from(confirmation: &TransactionAnomalyConfirmation) -> Self {
        Self {
            seq: confirmation.seq,
            code: confirmation.code.into(),
            status: confirmation.status.into(),
            note: confirmation.note.clone(),
            created_at: timestamp_text(confirmation.created_at),
            updated_at: timestamp_text(confirmation.updated_at),
        }
    }
}

fn market_anomaly_dto(anomaly: &MarketAnomaly) -> Option<MarketAnomalyDto> {
    Some(MarketAnomalyDto {
        asset: anomaly.asset.clone(),
        day: anomaly.day.format("%Y-%m-%d").to_string(),
        signal: match anomaly.signal {
            MarketAnomalySignal::AbsReturn => MarketAnomalySignalDto::AbsReturn,
            MarketAnomalySignal::VarianceSurprise => MarketAnomalySignalDto::VarianceSurprise,
        },
        method: anomaly.method.clone(),
        observed_value: statistic_text(anomaly.observed_value)?,
        threshold_zq: statistic_text(anomaly.threshold_zq)?,
        target_q: statistic_text(anomaly.target_q)?,
        excess_ratio: statistic_text(anomaly.excess_ratio)?,
        direction: anomaly.direction.map(|direction| match direction {
            MarketAnomalyDirection::Up => MarketAnomalyDirectionDto::Up,
            MarketAnomalyDirection::Down => MarketAnomalyDirectionDto::Down,
        }),
    })
}

fn transaction_anomaly_dto(anomaly: &TransactionAnomaly) -> Option<TransactionAnomalyDto> {
    Some(TransactionAnomalyDto {
        seq: anomaly.seq,
        occurred_at: timestamp_text(anomaly.occurred_at),
        event_type: event_type_name(anomaly.event_type),
        asset: anomaly.asset.clone(),
        layer: match anomaly.layer {
            TransactionAnomalyLayer::Rule => TransactionAnomalyLayerDto::Rule,
            TransactionAnomalyLayer::Ecod => TransactionAnomalyLayerDto::Ecod,
        },
        code: anomaly.code.into(),
        observed_value: statistic_text(anomaly.observed_value)?,
        threshold_value: statistic_text(anomaly.threshold_value)?,
        top_feature: anomaly.top_feature.map(|feature| match feature {
            EcodFeatureKind::NotionalUsd => EcodFeatureKindDto::NotionalUsd,
            EcodFeatureKind::FeeRatio => EcodFeatureKindDto::FeeRatio,
            EcodFeatureKind::PriceDeviation => EcodFeatureKindDto::PriceDeviation,
            EcodFeatureKind::TimeGapSeconds => EcodFeatureKindDto::TimeGapSeconds,
        }),
        top_feature_percentile: anomaly.top_feature_percentile.and_then(statistic_text),
        peer_seq: anomaly.peer_seq,
        confirmation: anomaly.confirmation.as_ref().map(Into::into),
    })
}

impl From<&AnomalyReport> for AnomalyReportDto {
    fn from(report: &AnomalyReport) -> Self {
        Self {
            generated_at: timestamp_text(report.generated_at),
            market_anomalies: report
                .market_anomalies
                .iter()
                .filter_map(market_anomaly_dto)
                .collect(),
            transaction_anomalies: report
                .transaction_anomalies
                .iter()
                .filter_map(transaction_anomaly_dto)
                .collect(),
            ecod_active_groups: report.ecod_active_groups.clone(),
            open_transaction_anomaly_count: report.open_transaction_anomaly_count,
            needs_reversal_count: report.needs_reversal_count,
            confirmed_valid_count: report.confirmed_valid_count,
        }
    }
}
