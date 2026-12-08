use chrono::{DateTime, Utc};
use ledger_app::{
    AppError, CsvPreset, ImportErrorCode, ImportFailure, ImportRowError, ImportRowErrorCode,
    Proposal, ProposalBatch, ProposalBatchCursor, ProposalBatchPage, ProposalBatchPreview,
    ProposalItemError, ProposalSource, ProposalStatus, ProposalWarning, ProposalWarningCode,
    SummaryDelta,
};
use serde::{Deserialize, Serialize};
use specta_typescript::Number;
use uuid::Uuid;

use crate::{
    dto::{
        PositionDeltaDto, SummaryDeltaDto, SummaryDto, decimal_text, event_type_name, summary_dto,
        timestamp_text,
    },
    error::{CommandError, CommandErrorKind, RejectionReason, draft_rejection},
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum ProposalStatusDto {
    Pending,
    Approved,
    Rejected,
}

impl From<ProposalStatus> for ProposalStatusDto {
    fn from(status: ProposalStatus) -> Self {
        match status {
            ProposalStatus::Pending => Self::Pending,
            ProposalStatus::Approved => Self::Approved,
            ProposalStatus::Rejected => Self::Rejected,
        }
    }
}

impl From<ProposalStatusDto> for ProposalStatus {
    fn from(status: ProposalStatusDto) -> Self {
        match status {
            ProposalStatusDto::Pending => Self::Pending,
            ProposalStatusDto::Approved => Self::Approved,
            ProposalStatusDto::Rejected => Self::Rejected,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
pub enum ProposalSourceDto {
    #[serde(rename = "proposal:assistant")]
    Assistant,
    #[serde(rename = "proposal:mcp")]
    Mcp,
    #[serde(rename = "proposal:reconciliation")]
    Reconciliation,
    #[serde(rename = "import:csv")]
    ImportCsv,
    #[serde(rename = "import:screenshot")]
    ImportScreenshot,
}

impl From<ProposalSource> for ProposalSourceDto {
    fn from(source: ProposalSource) -> Self {
        match source {
            ProposalSource::Assistant => Self::Assistant,
            ProposalSource::Mcp => Self::Mcp,
            ProposalSource::Reconciliation => Self::Reconciliation,
            ProposalSource::ImportCsv => Self::ImportCsv,
            ProposalSource::ImportScreenshot => Self::ImportScreenshot,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum ProposalWarningCodeDto {
    AmountRecomputed,
    FeeInAsset,
    LowConfidence,
    Ambiguity,
    FairValueEstimated,
}

impl From<ProposalWarningCode> for ProposalWarningCodeDto {
    fn from(code: ProposalWarningCode) -> Self {
        match code {
            ProposalWarningCode::AmountRecomputed => Self::AmountRecomputed,
            ProposalWarningCode::FeeInAsset => Self::FeeInAsset,
            ProposalWarningCode::LowConfidence => Self::LowConfidence,
            ProposalWarningCode::Ambiguity => Self::Ambiguity,
            ProposalWarningCode::FairValueEstimated => Self::FairValueEstimated,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct WarningAmountsDto {
    pub from: String,
    pub to: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct ProposalWarningDto {
    pub code: ProposalWarningCodeDto,
    pub asset: Option<String>,
    pub amounts: Option<WarningAmountsDto>,
    pub text: Option<String>,
}

impl From<ProposalWarning> for ProposalWarningDto {
    fn from(warning: ProposalWarning) -> Self {
        Self {
            code: warning.code.into(),
            asset: warning.asset,
            amounts: warning.amounts.map(|amounts| WarningAmountsDto {
                from: decimal_text(amounts.from),
                to: decimal_text(amounts.to),
            }),
            text: warning.text,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct ProposalItemDto {
    pub id: String,
    pub batch_ord: u32,
    pub status: ProposalStatusDto,
    pub event_type: String,
    pub asset: Option<String>,
    pub quantity: Option<String>,
    pub price_usd: Option<String>,
    pub amount_usd: String,
    pub fee_usd: String,
    pub note: Option<String>,
    #[specta(type = Option<Number>)]
    pub reverses_seq: Option<u64>,
    pub occurred_at: String,
    pub warnings: Vec<ProposalWarningDto>,
    #[specta(type = Option<Number>)]
    pub resulting_seq: Option<u64>,
    pub updated_at: String,
    pub to_asset: Option<String>,
    pub to_quantity: Option<String>,
}

impl From<Proposal> for ProposalItemDto {
    fn from(proposal: Proposal) -> Self {
        let draft = proposal.draft;
        Self {
            id: proposal.id.to_string(),
            batch_ord: proposal.batch_ord,
            status: proposal.status.into(),
            event_type: event_type_name(draft.event_type),
            asset: draft.asset,
            quantity: draft.quantity.map(decimal_text),
            price_usd: draft.price_usd.map(decimal_text),
            amount_usd: decimal_text(draft.amount_usd),
            fee_usd: decimal_text(draft.fee_usd),
            note: draft.note,
            reverses_seq: draft.reverses_seq,
            occurred_at: timestamp_text(draft.occurred_at),
            warnings: proposal
                .warnings
                .into_iter()
                .map(ProposalWarningDto::from)
                .collect(),
            resulting_seq: proposal.resulting_seq,
            updated_at: timestamp_text(proposal.updated_at),
            to_asset: draft.to_asset,
            to_quantity: draft.to_quantity.map(decimal_text),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct ProposalBatchDto {
    pub batch_id: String,
    pub source: ProposalSourceDto,
    pub status: ProposalStatusDto,
    pub created_at: String,
    pub updated_at: String,
    pub decided_at: Option<String>,
    pub rationale: String,
    pub item_count: u32,
    pub warning_count: u32,
    pub items: Vec<ProposalItemDto>,
}

impl From<ProposalBatch> for ProposalBatchDto {
    fn from(batch: ProposalBatch) -> Self {
        Self {
            batch_id: batch.batch_id.to_string(),
            source: batch.source.into(),
            status: batch.status.into(),
            created_at: timestamp_text(batch.created_at),
            updated_at: timestamp_text(batch.updated_at),
            decided_at: batch.decided_at.map(timestamp_text),
            rationale: batch.rationale,
            item_count: batch.item_count,
            warning_count: batch.warning_count,
            items: batch.items.into_iter().map(ProposalItemDto::from).collect(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct ProposalBatchCursorDto {
    pub sort_at: String,
    pub batch_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct ProposalBatchPageDto {
    pub batches: Vec<ProposalBatchDto>,
    pub next_cursor: Option<ProposalBatchCursorDto>,
}

impl From<ProposalBatchPage> for ProposalBatchPageDto {
    fn from(page: ProposalBatchPage) -> Self {
        Self {
            batches: page
                .batches
                .into_iter()
                .map(ProposalBatchDto::from)
                .collect(),
            next_cursor: page.next_cursor.map(|cursor| ProposalBatchCursorDto {
                sort_at: timestamp_text(cursor.sort_at),
                batch_id: cursor.batch_id.to_string(),
            }),
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize, specta::Type)]
pub struct ListProposalsInput {
    pub status: Option<ProposalStatusDto>,
    pub limit: Option<u32>,
    pub before_sort_at: Option<String>,
    pub before_batch_id: Option<String>,
}

fn invalid_query(message: &str) -> CommandError {
    CommandError::new(CommandErrorKind::InvalidQuery, message)
}

pub fn parse_id(text: &str) -> Result<Uuid, CommandError> {
    Uuid::parse_str(text.trim()).map_err(|_| invalid_query("proposal id is not valid"))
}

pub fn cursor(
    sort_at: Option<String>,
    batch_id: Option<String>,
) -> Result<Option<ProposalBatchCursor>, CommandError> {
    match (sort_at, batch_id) {
        (None, None) => Ok(None),
        (Some(sort_at), Some(batch_id)) => {
            let sort_at = DateTime::parse_from_rfc3339(&sort_at)
                .map(|parsed| parsed.with_timezone(&Utc))
                .map_err(|_| invalid_query("cursor time is not valid"))?;
            Ok(Some(ProposalBatchCursor {
                sort_at,
                batch_id: parse_id(&batch_id)?,
            }))
        }
        _ => Err(invalid_query("cursor needs both time and batch id")),
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct ProposalItemErrorDto {
    pub batch_ord: u32,
    pub proposal_id: String,
    pub reason: Option<RejectionReason>,
    #[specta(type = Option<Number>)]
    pub seq: Option<u64>,
}

impl From<ProposalItemError> for ProposalItemErrorDto {
    fn from(error: ProposalItemError) -> Self {
        let mapped = draft_rejection(error.reason);
        Self {
            batch_ord: error.batch_ord,
            proposal_id: error.proposal_id.to_string(),
            reason: mapped.reason,
            seq: mapped.seq,
        }
    }
}

fn summary_delta_dto(delta: SummaryDelta) -> SummaryDeltaDto {
    SummaryDeltaDto {
        cash: decimal_text(delta.cash),
        capital: decimal_text(delta.capital),
        realized_pnl: decimal_text(delta.realized_pnl),
        positions: delta
            .positions
            .into_iter()
            .map(|position| PositionDeltaDto {
                asset: position.asset,
                quantity: decimal_text(position.quantity),
                cost: decimal_text(position.cost),
            })
            .collect(),
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct ProposalBatchPreviewDto {
    pub batch_id: String,
    pub valid: bool,
    pub before: SummaryDto,
    pub after: Option<SummaryDto>,
    pub delta: Option<SummaryDeltaDto>,
    pub item_errors: Vec<ProposalItemErrorDto>,
}

impl From<ProposalBatchPreview> for ProposalBatchPreviewDto {
    fn from(preview: ProposalBatchPreview) -> Self {
        Self {
            batch_id: preview.batch_id.to_string(),
            valid: preview.valid,
            before: summary_dto(preview.before),
            after: preview.after.map(summary_dto),
            delta: preview.delta.map(summary_delta_dto),
            item_errors: preview
                .item_errors
                .into_iter()
                .map(ProposalItemErrorDto::from)
                .collect(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, specta::Type)]
pub struct UpdateProposalDraftInput {
    pub id: String,
    pub event_type: String,
    pub asset: Option<String>,
    pub quantity: Option<String>,
    pub price_usd: Option<String>,
    pub amount_usd: Option<String>,
    pub fee_usd: Option<String>,
    pub note: Option<String>,
    pub reverses_seq: Option<u32>,
    pub occurred_at: String,
    pub to_asset: Option<String>,
    pub to_quantity: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct ApproveProposalBatchDto {
    pub batch_id: String,
    #[specta(type = Vec<Number>)]
    pub resulting_seqs: Vec<u64>,
    #[specta(type = Number)]
    pub head_seq: u64,
    pub head_chain_hash: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum ImportFileKindDto {
    Csv,
    Screenshot,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum CsvPresetDto {
    #[default]
    Auto,
    Zenith,
    Bybit,
    Binance,
}

impl From<CsvPresetDto> for CsvPreset {
    fn from(preset: CsvPresetDto) -> Self {
        match preset {
            CsvPresetDto::Auto => Self::Auto,
            CsvPresetDto::Zenith => Self::Zenith,
            CsvPresetDto::Bybit => Self::Bybit,
            CsvPresetDto::Binance => Self::Binance,
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize, specta::Type)]
pub struct ImportCsvInput {
    pub preset: Option<CsvPresetDto>,
    pub allow_llm_mapping: bool,
    pub not_personal_data_confirmed: Option<bool>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize, specta::Type)]
pub struct ImportScreenshotInput {
    pub not_personal_data_confirmed: Option<bool>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum ImportErrorCodeDto {
    CsvTooLarge,
    CsvTooManyRows,
    CsvNotUtf8,
    CsvUnknownFormat,
    CsvEmpty,
    CsvRowValidationFailed,
    ImageUnsupported,
    ImageTooLarge,
    ImageNoTransactions,
}

impl From<ImportErrorCode> for ImportErrorCodeDto {
    fn from(code: ImportErrorCode) -> Self {
        match code {
            ImportErrorCode::CsvTooLarge => Self::CsvTooLarge,
            ImportErrorCode::CsvTooManyRows => Self::CsvTooManyRows,
            ImportErrorCode::CsvNotUtf8 => Self::CsvNotUtf8,
            ImportErrorCode::CsvUnknownFormat => Self::CsvUnknownFormat,
            ImportErrorCode::CsvEmpty => Self::CsvEmpty,
            ImportErrorCode::CsvRowValidationFailed => Self::CsvRowValidationFailed,
            ImportErrorCode::ImageUnsupported => Self::ImageUnsupported,
            ImportErrorCode::ImageTooLarge => Self::ImageTooLarge,
            ImportErrorCode::ImageNoTransactions => Self::ImageNoTransactions,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum ImportRowErrorCodeDto {
    InvalidDate,
    InvalidType,
    InvalidSymbol,
    InvalidNumber,
    NegativeValue,
    AmountMismatch,
    NoteTooLong,
    MissingRequiredField,
    InvalidEvent,
}

impl From<ImportRowErrorCode> for ImportRowErrorCodeDto {
    fn from(code: ImportRowErrorCode) -> Self {
        match code {
            ImportRowErrorCode::InvalidDate => Self::InvalidDate,
            ImportRowErrorCode::InvalidType => Self::InvalidType,
            ImportRowErrorCode::InvalidSymbol => Self::InvalidSymbol,
            ImportRowErrorCode::InvalidNumber => Self::InvalidNumber,
            ImportRowErrorCode::NegativeValue => Self::NegativeValue,
            ImportRowErrorCode::AmountMismatch => Self::AmountMismatch,
            ImportRowErrorCode::NoteTooLong => Self::NoteTooLong,
            ImportRowErrorCode::MissingRequiredField => Self::MissingRequiredField,
            ImportRowErrorCode::InvalidEvent => Self::InvalidEvent,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct ImportRowErrorDto {
    pub row: u32,
    pub column: Option<String>,
    pub code: ImportRowErrorCodeDto,
}

impl From<ImportRowError> for ImportRowErrorDto {
    fn from(error: ImportRowError) -> Self {
        Self {
            row: error.row,
            column: error.column,
            code: error.code.into(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(tag = "outcome", rename_all = "snake_case")]
pub enum ImportOutcomeDto {
    Imported {
        batch: ProposalBatchDto,
    },
    Rejected {
        code: ImportErrorCodeDto,
        row_errors: Vec<ImportRowErrorDto>,
    },
}

impl From<ImportFailure> for ImportOutcomeDto {
    fn from(failure: ImportFailure) -> Self {
        Self::Rejected {
            code: failure.code.into(),
            row_errors: failure
                .row_errors
                .into_iter()
                .map(ImportRowErrorDto::from)
                .collect(),
        }
    }
}

pub fn import_outcome(
    result: Result<ProposalBatch, AppError>,
) -> Result<ImportOutcomeDto, CommandError> {
    match result {
        Ok(batch) => Ok(ImportOutcomeDto::Imported {
            batch: batch.into(),
        }),
        Err(AppError::Import(failure)) => Ok(failure.into()),
        Err(error) => Err(error.into()),
    }
}
