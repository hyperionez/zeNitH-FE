use ledger_app::{AnchorConfig, AnchorRecord, AnchorStatus, hex_text};
use serde::{Deserialize, Serialize};
use specta_typescript::Number;

use crate::{dto::timestamp_text, error::CommandError};

pub const TESTNET_CHAIN_ID: u64 = 998;
pub const TESTNET_EXPLORER: &str = "https://testnet.purrsec.com";

pub fn explorer_tx_url(chain_id: u64, tx_hash: &[u8; 32]) -> Option<String> {
    (chain_id == TESTNET_CHAIN_ID).then(|| format!("{TESTNET_EXPLORER}/tx/{}", hex_text(tx_hash)))
}

pub fn is_explorer_tx_url(url: &str) -> bool {
    url.strip_prefix(TESTNET_EXPLORER)
        .and_then(|rest| rest.strip_prefix("/tx/"))
        .and_then(ledger_app::parse_hash)
        .is_some()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum AnchorBatchStatus {
    Pending,
    Submitted,
    Confirmed,
    Failed,
}

impl From<AnchorStatus> for AnchorBatchStatus {
    fn from(status: AnchorStatus) -> Self {
        match status {
            AnchorStatus::Pending => Self::Pending,
            AnchorStatus::Submitted => Self::Submitted,
            AnchorStatus::Confirmed => Self::Confirmed,
            AnchorStatus::Failed => Self::Failed,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum AnchorBatchFailure {
    Network,
    RateLimited,
    Reverted,
    WrongChain,
    MissingSigner,
    Malformed,
    Superseded,
    TimedOut,
    Interrupted,
    Other,
}

impl AnchorBatchFailure {
    pub fn classify(stored_error: &str) -> Self {
        const CODES: [(&str, AnchorBatchFailure); 6] = [
            ("network:", AnchorBatchFailure::Network),
            ("rate_limited:", AnchorBatchFailure::RateLimited),
            ("reverted:", AnchorBatchFailure::Reverted),
            ("wrong_chain:", AnchorBatchFailure::WrongChain),
            ("missing_signer:", AnchorBatchFailure::MissingSigner),
            ("malformed:", AnchorBatchFailure::Malformed),
        ];
        const PHRASES: [(&str, AnchorBatchFailure); 4] = [
            ("tx revert", AnchorBatchFailure::Reverted),
            ("bukan yang meng-anchor", AnchorBatchFailure::Superseded),
            ("tidak ditemukan", AnchorBatchFailure::TimedOut),
            (
                "berhenti sebelum tx terkirim",
                AnchorBatchFailure::Interrupted,
            ),
        ];
        CODES
            .iter()
            .find(|(code, _)| stored_error.starts_with(code))
            .or_else(|| {
                PHRASES
                    .iter()
                    .find(|(phrase, _)| stored_error.contains(phrase))
            })
            .map_or(Self::Other, |(_, failure)| *failure)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct AnchorBatchDto {
    #[specta(type = Number)]
    pub batch_id: u64,
    #[specta(type = Number)]
    pub from_seq: u64,
    #[specta(type = Number)]
    pub to_seq: u64,
    pub status: AnchorBatchStatus,
    pub merkle_root: String,
    pub tx_hash: Option<String>,
    pub explorer_url: Option<String>,
    #[specta(type = Option<Number>)]
    pub block_number: Option<u64>,
    pub block_time: Option<String>,
    pub created_at: String,
    pub failure: Option<AnchorBatchFailure>,
}

impl From<&AnchorRecord> for AnchorBatchDto {
    fn from(record: &AnchorRecord) -> Self {
        Self {
            batch_id: record.key.batch_id,
            from_seq: record.from_seq,
            to_seq: record.to_seq,
            status: record.status.into(),
            merkle_root: hex_text(&record.merkle_root),
            tx_hash: record.tx_hash.as_ref().map(|hash| hex_text(hash)),
            explorer_url: record
                .tx_hash
                .as_ref()
                .and_then(|hash| explorer_tx_url(record.key.chain_id, hash)),
            block_number: record.block_number,
            block_time: record.block_time.map(timestamp_text),
            created_at: timestamp_text(record.created_at),
            failure: (record.status == AnchorStatus::Failed)
                .then(|| AnchorBatchFailure::classify(record.error.as_deref().unwrap_or_default())),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct AnchorSettingsDto {
    pub rpc_url: String,
    #[specta(type = Number)]
    pub chain_id: u64,
    pub contract: String,
    pub perp_indices: Vec<u32>,
}

impl From<&AnchorConfig> for AnchorSettingsDto {
    fn from(config: &AnchorConfig) -> Self {
        Self {
            rpc_url: config.rpc_url.clone(),
            chain_id: config.chain_id,
            contract: config.contract.to_string(),
            perp_indices: config.perp_indices.clone(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, specta::Type)]
pub struct AnchorSettingsInput {
    pub rpc_url: String,
    #[specta(type = Number)]
    pub chain_id: u64,
    pub contract: String,
    pub perp_indices: Vec<u32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum SignerKeyState {
    NotSet,
    Unreadable,
    Missing,
    Invalid,
    Found,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct SignerDto {
    pub env_file: Option<String>,
    pub state: SignerKeyState,
    pub address: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum AnchorRunResult {
    NothingToAnchor,
    Submitted,
    Confirmed,
    Failed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct AnchorRunDto {
    pub at: String,
    pub result: AnchorRunResult,
    #[specta(type = Option<Number>)]
    pub batch_id: Option<u64>,
    pub error: Option<CommandError>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct AnchorAlarmDto {
    pub at: String,
    #[specta(type = Option<Number>)]
    pub seq: Option<u64>,
    pub detail: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum AnchorDue {
    Age,
    EventCount,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct AnchorStatusDto {
    pub settings: Option<AnchorSettingsDto>,
    pub signer: SignerDto,
    pub demo: bool,
    pub running: bool,
    #[specta(type = Number)]
    pub ledger_head_seq: u64,
    #[specta(type = Number)]
    pub anchored_to_seq: u64,
    #[specta(type = Number)]
    pub unanchored_events: u64,
    pub oldest_unanchored_at: Option<String>,
    pub next_due_at: Option<String>,
    pub due: Option<AnchorDue>,
    pub last_batch: Option<AnchorBatchDto>,
    pub last_run: Option<AnchorRunDto>,
    pub alarm: Option<AnchorAlarmDto>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct AnchorDeploymentDto {
    #[specta(type = Number)]
    pub chain_id: u64,
    pub contract: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct EventProofDto {
    #[specta(type = Number)]
    pub seq: u64,
    #[specta(type = Number)]
    pub batch_id: u64,
    #[specta(type = Number)]
    pub chain_id: u64,
    pub tx_hash: Option<String>,
    pub explorer_url: Option<String>,
    #[specta(type = Option<Number>)]
    pub block_number: Option<u64>,
    pub block_time: Option<String>,
    pub leaf_matches: bool,
    pub root_matches: bool,
    pub on_chain: bool,
}
