use ledger_app::{MarketRegimeSummary, RegimeLabel, RegimeSnapshot};
use serde::Serialize;

use super::statistic_text;
use crate::dto::timestamp_text;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum RegimeStateDto {
    Calm,
    Bull,
    Stress,
}

impl From<RegimeLabel> for RegimeStateDto {
    fn from(label: RegimeLabel) -> Self {
        match label {
            RegimeLabel::Calm => Self::Calm,
            RegimeLabel::Bull => Self::Bull,
            RegimeLabel::Stress => Self::Stress,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct RegimeSnapshotDto {
    pub as_of_date: String,
    pub asset: String,
    pub method: String,
    pub state_count: u8,
    pub state_label: RegimeStateDto,
    pub stress_prob: String,
    pub jump_penalty: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct MarketRegimeDto {
    pub generated_at: String,
    pub current: RegimeSnapshotDto,
    pub history: Vec<RegimeSnapshotDto>,
}

fn regime_snapshot_dto(snapshot: &RegimeSnapshot) -> Option<RegimeSnapshotDto> {
    Some(RegimeSnapshotDto {
        as_of_date: snapshot.as_of_date.format("%Y-%m-%d").to_string(),
        asset: snapshot.asset.clone(),
        method: snapshot.method.clone(),
        state_count: snapshot.state_count,
        state_label: snapshot.state_label.into(),
        stress_prob: statistic_text(snapshot.stress_prob)?,
        jump_penalty: snapshot.jump_penalty.and_then(statistic_text),
    })
}

pub fn market_regime_dto(summary: Option<&MarketRegimeSummary>) -> Option<MarketRegimeDto> {
    let summary = summary?;
    Some(MarketRegimeDto {
        generated_at: timestamp_text(summary.generated_at),
        current: regime_snapshot_dto(&summary.current)?,
        history: summary
            .history
            .iter()
            .filter_map(regime_snapshot_dto)
            .collect(),
    })
}
