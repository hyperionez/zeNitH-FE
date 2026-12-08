use chrono::{DateTime, Utc};
use ledger_app::{
    AccountScope, ExchangeFindingValues, ExchangeId, ExchangeSyncCursor, ExchangeSyncReport,
    FillKind, FindingKind, IngestChannel, LedgerFindingValues, MAX_RECONCILE_LIMIT,
    ReconciliationCoverage, ReconciliationDiff, ReconciliationFinding, ReconciliationQuery,
    ReconciliationResolution, ReconciliationSummary, ResolutionStatus, StatementCsvPreset,
    StatementImportReport, SyncProgress, SyncStream, TradeSide, WalletDelta,
};
use serde::{Deserialize, Serialize};
use specta_typescript::Number;

use crate::{
    dto::{decimal_text, event_type_name, parse_timestamp, timestamp_text},
    error::{CommandError, CommandErrorKind},
    proposals::dto::{ImportErrorCodeDto, ImportRowErrorDto},
};

#[derive(
    Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, specta::Type,
)]
#[serde(rename_all = "snake_case")]
pub enum ExchangeIdDto {
    Binance,
    Bybit,
}

impl From<ExchangeId> for ExchangeIdDto {
    fn from(exchange: ExchangeId) -> Self {
        match exchange {
            ExchangeId::Bybit => Self::Bybit,
            ExchangeId::Binance => Self::Binance,
        }
    }
}

impl From<ExchangeIdDto> for ExchangeId {
    fn from(exchange: ExchangeIdDto) -> Self {
        match exchange {
            ExchangeIdDto::Bybit => Self::Bybit,
            ExchangeIdDto::Binance => Self::Binance,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum IngestChannelDto {
    Api,
    Csv,
}

impl From<IngestChannel> for IngestChannelDto {
    fn from(channel: IngestChannel) -> Self {
        match channel {
            IngestChannel::Api => Self::Api,
            IngestChannel::Csv => Self::Csv,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum SyncStreamDto {
    SpotExecutions,
    UtaTxLog,
    Deposits,
    InternalDeposits,
    Withdrawals,
    Convert,
    WalletBalances,
    CsvImport,
}

impl From<SyncStream> for SyncStreamDto {
    fn from(stream: SyncStream) -> Self {
        match stream {
            SyncStream::SpotExecutions => Self::SpotExecutions,
            SyncStream::UtaTxLog => Self::UtaTxLog,
            SyncStream::Deposits => Self::Deposits,
            SyncStream::InternalDeposits => Self::InternalDeposits,
            SyncStream::Withdrawals => Self::Withdrawals,
            SyncStream::Convert => Self::Convert,
            SyncStream::WalletBalances => Self::WalletBalances,
            SyncStream::CsvImport => Self::CsvImport,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum AccountScopeDto {
    Unified,
    Fund,
    Spot,
    Unknown,
}

impl From<AccountScope> for AccountScopeDto {
    fn from(scope: AccountScope) -> Self {
        match scope {
            AccountScope::Unified => Self::Unified,
            AccountScope::Fund => Self::Fund,
            AccountScope::Spot => Self::Spot,
            AccountScope::Unknown => Self::Unknown,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct SyncProgressDto {
    pub stream: SyncStreamDto,
    pub slice_index: u32,
    pub slice_total: u32,
}

impl From<SyncProgress> for SyncProgressDto {
    fn from(progress: SyncProgress) -> Self {
        Self {
            stream: progress.stream.into(),
            slice_index: progress.slice_index,
            slice_total: progress.slice_total,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct ExchangeCursorDto {
    pub exchange: ExchangeIdDto,
    pub stream: SyncStreamDto,
    pub channel: IngestChannelDto,
    pub synced_from: String,
    pub synced_to: String,
}

impl From<&ExchangeSyncCursor> for ExchangeCursorDto {
    fn from(cursor: &ExchangeSyncCursor) -> Self {
        Self {
            exchange: cursor.exchange.into(),
            stream: cursor.stream.into(),
            channel: cursor.stream.channel().into(),
            synced_from: timestamp_text(cursor.synced_from),
            synced_to: timestamp_text(cursor.synced_to),
        }
    }
}

pub fn cursor_dtos(cursors: &[ExchangeSyncCursor]) -> Vec<ExchangeCursorDto> {
    let mut dtos: Vec<ExchangeCursorDto> = cursors.iter().map(ExchangeCursorDto::from).collect();
    dtos.sort_by(|left, right| {
        left.exchange
            .cmp(&right.exchange)
            .then(left.channel.cmp(&right.channel))
            .then(left.stream.cmp(&right.stream))
    });
    dtos
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct ExchangeKeyInfoDto {
    pub read_only: bool,
    pub is_unified_account: bool,
    pub expires_at: Option<String>,
    pub expires_soon: bool,
    pub has_ip_restriction: bool,
    pub verified_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct ExchangeStatusDto {
    pub bybit_configured: bool,
    pub demo_blocked: bool,
    pub sync_in_progress: bool,
    pub sync_started_at: Option<String>,
    pub sync_progress: Option<SyncProgressDto>,
    pub key_info: Option<ExchangeKeyInfoDto>,
    pub cursors: Vec<ExchangeCursorDto>,
    pub last_sync_at: Option<String>,
    pub wallet_snapshot_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct ExchangeSyncReportDto {
    pub exchange: ExchangeIdDto,
    #[specta(type = Number)]
    pub fills_inserted: u64,
    #[specta(type = Number)]
    pub fills_skipped_duplicate: u64,
    pub streams_synced: Vec<SyncStreamDto>,
    pub balance_accounts_synced: Vec<AccountScopeDto>,
    pub key_expires_soon: bool,
    pub synced_at: String,
}

impl From<ExchangeSyncReport> for ExchangeSyncReportDto {
    fn from(report: ExchangeSyncReport) -> Self {
        Self {
            exchange: report.exchange.into(),
            fills_inserted: report.fills_inserted,
            fills_skipped_duplicate: report.fills_skipped_duplicate,
            streams_synced: report.streams_synced.into_iter().map(Into::into).collect(),
            balance_accounts_synced: report
                .balance_accounts_synced
                .into_iter()
                .map(Into::into)
                .collect(),
            key_expires_soon: report.key_expires_soon,
            synced_at: timestamp_text(report.synced_at),
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum StatementCsvPresetDto {
    #[default]
    Auto,
    BybitSpot,
    BybitUtaLog,
    BinanceSpot,
    BinanceStatements,
}

impl From<StatementCsvPresetDto> for StatementCsvPreset {
    fn from(preset: StatementCsvPresetDto) -> Self {
        match preset {
            StatementCsvPresetDto::Auto => Self::Auto,
            StatementCsvPresetDto::BybitSpot => Self::BybitSpotHistory,
            StatementCsvPresetDto::BybitUtaLog => Self::BybitUtaTransactionLog,
            StatementCsvPresetDto::BinanceSpot => Self::BinanceSpotHistory,
            StatementCsvPresetDto::BinanceStatements => Self::BinanceAllStatements,
        }
    }
}

impl From<StatementCsvPreset> for StatementCsvPresetDto {
    fn from(preset: StatementCsvPreset) -> Self {
        match preset {
            StatementCsvPreset::Auto => Self::Auto,
            StatementCsvPreset::BybitSpotHistory => Self::BybitSpot,
            StatementCsvPreset::BybitUtaTransactionLog => Self::BybitUtaLog,
            StatementCsvPreset::BinanceSpotHistory => Self::BinanceSpot,
            StatementCsvPreset::BinanceAllStatements => Self::BinanceStatements,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct StatementImportReportDto {
    pub preset: StatementCsvPresetDto,
    pub exchange: ExchangeIdDto,
    pub rows_read: u32,
    pub fills_parsed: u32,
    #[specta(type = Number)]
    pub fills_inserted: u64,
    #[specta(type = Number)]
    pub fills_skipped_duplicate: u64,
    pub synced_from: Option<String>,
    pub synced_to: Option<String>,
}

impl From<StatementImportReport> for StatementImportReportDto {
    fn from(report: StatementImportReport) -> Self {
        Self {
            preset: report.preset.into(),
            exchange: report.exchange.into(),
            rows_read: report.rows_read,
            fills_parsed: report.fills_parsed,
            fills_inserted: report.fills_inserted,
            fills_skipped_duplicate: report.fills_skipped_duplicate,
            synced_from: report.synced_from.map(timestamp_text),
            synced_to: report.synced_to.map(timestamp_text),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(tag = "outcome", rename_all = "snake_case")]
pub enum StatementImportOutcomeDto {
    Imported {
        report: StatementImportReportDto,
    },
    Rejected {
        code: ImportErrorCodeDto,
        row_errors: Vec<ImportRowErrorDto>,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum FindingKindDto {
    UnmatchedExchangeFill,
    UnmatchedLedgerEvent,
    DuplicateLedgerEvent,
    MissingCashLegOrTypeMismatch,
    BaseFeeQuantityDelta,
    FeeMismatch,
    AmountMismatch,
    TimestampDrift,
    UnrecordedFeeDrift,
    WalletBalanceGap,
}

impl From<FindingKind> for FindingKindDto {
    fn from(kind: FindingKind) -> Self {
        match kind {
            FindingKind::UnmatchedExchangeFill => Self::UnmatchedExchangeFill,
            FindingKind::UnmatchedLedgerEvent => Self::UnmatchedLedgerEvent,
            FindingKind::DuplicateLedgerEvent => Self::DuplicateLedgerEvent,
            FindingKind::MissingCashLegOrTypeMismatch => Self::MissingCashLegOrTypeMismatch,
            FindingKind::BaseFeeQuantityDelta => Self::BaseFeeQuantityDelta,
            FindingKind::FeeMismatch => Self::FeeMismatch,
            FindingKind::AmountMismatch => Self::AmountMismatch,
            FindingKind::TimestampDrift => Self::TimestampDrift,
            FindingKind::UnrecordedFeeDrift => Self::UnrecordedFeeDrift,
            FindingKind::WalletBalanceGap => Self::WalletBalanceGap,
        }
    }
}

impl From<FindingKindDto> for FindingKind {
    fn from(kind: FindingKindDto) -> Self {
        match kind {
            FindingKindDto::UnmatchedExchangeFill => Self::UnmatchedExchangeFill,
            FindingKindDto::UnmatchedLedgerEvent => Self::UnmatchedLedgerEvent,
            FindingKindDto::DuplicateLedgerEvent => Self::DuplicateLedgerEvent,
            FindingKindDto::MissingCashLegOrTypeMismatch => Self::MissingCashLegOrTypeMismatch,
            FindingKindDto::BaseFeeQuantityDelta => Self::BaseFeeQuantityDelta,
            FindingKindDto::FeeMismatch => Self::FeeMismatch,
            FindingKindDto::AmountMismatch => Self::AmountMismatch,
            FindingKindDto::TimestampDrift => Self::TimestampDrift,
            FindingKindDto::UnrecordedFeeDrift => Self::UnrecordedFeeDrift,
            FindingKindDto::WalletBalanceGap => Self::WalletBalanceGap,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum FillKindDto {
    Trade,
    Deposit,
    Withdraw,
    Convert,
    InternalTransfer,
    Distribution,
    Other,
}

impl From<FillKind> for FillKindDto {
    fn from(kind: FillKind) -> Self {
        match kind {
            FillKind::Trade => Self::Trade,
            FillKind::Deposit => Self::Deposit,
            FillKind::Withdraw => Self::Withdraw,
            FillKind::Convert => Self::Convert,
            FillKind::InternalTransfer => Self::InternalTransfer,
            FillKind::Distribution => Self::Distribution,
            FillKind::Other => Self::Other,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
pub enum TradeSideDto {
    #[serde(rename = "BUY")]
    Buy,
    #[serde(rename = "SELL")]
    Sell,
}

impl From<TradeSide> for TradeSideDto {
    fn from(side: TradeSide) -> Self {
        match side {
            TradeSide::Buy => Self::Buy,
            TradeSide::Sell => Self::Sell,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum ResolutionStatusDto {
    Ignored,
    Resolved,
}

impl From<ResolutionStatus> for ResolutionStatusDto {
    fn from(status: ResolutionStatus) -> Self {
        match status {
            ResolutionStatus::Ignored => Self::Ignored,
            ResolutionStatus::Resolved => Self::Resolved,
        }
    }
}

impl From<ResolutionStatusDto> for ResolutionStatus {
    fn from(status: ResolutionStatusDto) -> Self {
        match status {
            ResolutionStatusDto::Ignored => Self::Ignored,
            ResolutionStatusDto::Resolved => Self::Resolved,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct ReconciliationResolutionDto {
    pub fingerprint: String,
    pub status: ResolutionStatusDto,
    pub note: String,
    pub proposal_batch_id: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

impl From<ReconciliationResolution> for ReconciliationResolutionDto {
    fn from(resolution: ReconciliationResolution) -> Self {
        Self {
            fingerprint: resolution.finding_fingerprint,
            status: resolution.status.into(),
            note: resolution.note,
            proposal_batch_id: resolution.proposal_batch_id.map(|id| id.to_string()),
            created_at: timestamp_text(resolution.created_at),
            updated_at: timestamp_text(resolution.updated_at),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct ExchangeFindingValuesDto {
    pub fill_kind: FillKindDto,
    pub side: Option<TradeSideDto>,
    pub quantity: Option<String>,
    pub price_usd: Option<String>,
    pub amount_usd: Option<String>,
    pub fee: Option<String>,
    pub fee_asset: Option<String>,
    pub fee_usd: Option<String>,
    pub to_asset: Option<String>,
    pub to_quantity: Option<String>,
    pub occurred_at: String,
}

impl From<ExchangeFindingValues> for ExchangeFindingValuesDto {
    fn from(values: ExchangeFindingValues) -> Self {
        Self {
            fill_kind: values.fill_kind.into(),
            side: values.side.map(Into::into),
            quantity: values.quantity.map(decimal_text),
            price_usd: values.price_usd.map(decimal_text),
            amount_usd: values.amount_usd.map(decimal_text),
            fee: values.fee.map(decimal_text),
            fee_asset: values.fee_asset,
            fee_usd: values.fee_usd.map(decimal_text),
            to_asset: values.to_asset,
            to_quantity: values.to_quantity.map(decimal_text),
            occurred_at: timestamp_text(values.occurred_at),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct LedgerFindingValuesDto {
    pub event_type: String,
    pub quantity: Option<String>,
    pub price_usd: Option<String>,
    pub amount_usd: String,
    pub fee_usd: String,
    pub to_asset: Option<String>,
    pub to_quantity: Option<String>,
    pub occurred_at: Option<String>,
}

impl From<LedgerFindingValues> for LedgerFindingValuesDto {
    fn from(values: LedgerFindingValues) -> Self {
        Self {
            event_type: event_type_name(values.event_type),
            quantity: values.quantity.map(decimal_text),
            price_usd: values.price_usd.map(decimal_text),
            amount_usd: decimal_text(values.amount_usd),
            fee_usd: decimal_text(values.fee_usd),
            to_asset: values.to_asset,
            to_quantity: values.to_quantity.map(decimal_text),
            occurred_at: values.occurred_at.map(timestamp_text),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct ReconciliationFindingDto {
    pub fingerprint: String,
    pub kind: FindingKindDto,
    pub exchange: Option<ExchangeIdDto>,
    pub asset: Option<String>,
    pub occurred_at: Option<String>,
    pub estimated_impact_usd: Option<String>,
    pub exchange_ref: Option<String>,
    #[specta(type = Option<Number>)]
    pub ledger_seq: Option<u64>,
    pub proposable: bool,
    pub fair_value_is_estimated: bool,
    pub pending_proposal_batch_id: Option<String>,
    pub exchange_values: Option<ExchangeFindingValuesDto>,
    pub ledger_values: Option<LedgerFindingValuesDto>,
    pub resolution: Option<ReconciliationResolutionDto>,
}

impl From<ReconciliationFinding> for ReconciliationFindingDto {
    fn from(finding: ReconciliationFinding) -> Self {
        Self {
            fingerprint: finding.fingerprint,
            kind: finding.kind.into(),
            exchange: finding.exchange.map(Into::into),
            asset: finding.asset,
            occurred_at: finding.occurred_at.map(timestamp_text),
            estimated_impact_usd: finding.estimated_impact_usd.map(decimal_text),
            exchange_ref: finding.exchange_ref,
            ledger_seq: finding.ledger_seq,
            proposable: finding.proposable,
            fair_value_is_estimated: finding.fair_value_is_estimated,
            pending_proposal_batch_id: finding.pending_proposal_batch_id.map(|id| id.to_string()),
            exchange_values: finding.exchange_values.map(Into::into),
            ledger_values: finding.ledger_values.map(Into::into),
            resolution: finding.resolution.map(Into::into),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct WalletDeltaDto {
    pub asset: String,
    pub ledger_qty: String,
    pub exchange_qty: String,
    pub unified_qty: String,
    pub fund_qty: String,
    pub delta_qty: String,
}

impl From<WalletDelta> for WalletDeltaDto {
    fn from(delta: WalletDelta) -> Self {
        Self {
            asset: delta.asset,
            ledger_qty: decimal_text(delta.ledger_qty),
            exchange_qty: decimal_text(delta.exchange_qty),
            unified_qty: decimal_text(delta.unified_qty),
            fund_qty: decimal_text(delta.fund_qty),
            delta_qty: decimal_text(delta.delta_qty),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct ReconciliationCoverageDto {
    pub exchanges: Vec<ExchangeIdDto>,
    pub synced_from: Option<String>,
    pub synced_to: Option<String>,
    pub fill_count: u32,
    pub aggregated_order_count: u32,
    pub internal_transfer_count: u32,
    pub active_event_count: u32,
    pub outside_coverage_count: u32,
    pub wallet_accounts_checked: Vec<AccountScopeDto>,
    pub wallet_snapshot_at: Option<String>,
    #[specta(type = Option<Number>)]
    pub head_seq: Option<u64>,
}

impl From<ReconciliationCoverage> for ReconciliationCoverageDto {
    fn from(coverage: ReconciliationCoverage) -> Self {
        Self {
            exchanges: coverage.exchanges.into_iter().map(Into::into).collect(),
            synced_from: coverage.synced_from.map(timestamp_text),
            synced_to: coverage.synced_to.map(timestamp_text),
            fill_count: coverage.fill_count,
            aggregated_order_count: coverage.aggregated_order_count,
            internal_transfer_count: coverage.internal_transfer_count,
            active_event_count: coverage.active_event_count,
            outside_coverage_count: coverage.outside_coverage_count,
            wallet_accounts_checked: coverage
                .wallet_accounts_checked
                .into_iter()
                .map(Into::into)
                .collect(),
            wallet_snapshot_at: coverage.wallet_snapshot_at.map(timestamp_text),
            head_seq: coverage.head_seq,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct ReconciliationSummaryDto {
    pub matched_count: u32,
    pub mismatch_count: u32,
    pub unmatched_exchange_count: u32,
    pub unmatched_ledger_count: u32,
    pub duplicate_count: u32,
    pub resolved_count: u32,
    pub unrecorded_fee_total_usd: String,
    pub wallet_deltas: Vec<WalletDeltaDto>,
}

impl From<ReconciliationSummary> for ReconciliationSummaryDto {
    fn from(summary: ReconciliationSummary) -> Self {
        Self {
            matched_count: summary.matched_count,
            mismatch_count: summary.mismatch_count,
            unmatched_exchange_count: summary.unmatched_exchange_count,
            unmatched_ledger_count: summary.unmatched_ledger_count,
            duplicate_count: summary.duplicate_count,
            resolved_count: summary.resolved_count,
            unrecorded_fee_total_usd: decimal_text(summary.unrecorded_fee_total_usd),
            wallet_deltas: summary
                .wallet_deltas
                .into_iter()
                .map(WalletDeltaDto::from)
                .collect(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct ReconciliationDiffDto {
    pub coverage: ReconciliationCoverageDto,
    pub summary: ReconciliationSummaryDto,
    pub filtered_count: u32,
    pub findings: Vec<ReconciliationFindingDto>,
    pub next_cursor: Option<String>,
}

impl From<ReconciliationDiff> for ReconciliationDiffDto {
    fn from(diff: ReconciliationDiff) -> Self {
        Self {
            coverage: diff.coverage.into(),
            summary: diff.summary.into(),
            filtered_count: diff.filtered_count,
            findings: diff
                .findings
                .into_iter()
                .map(ReconciliationFindingDto::from)
                .collect(),
            next_cursor: diff.next_cursor,
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize, specta::Type)]
#[serde(deny_unknown_fields)]
pub struct ReconciliationQueryInput {
    pub exchange: Option<ExchangeIdDto>,
    pub from: Option<String>,
    pub to: Option<String>,
    pub asset: Option<String>,
    pub kinds: Option<Vec<FindingKindDto>>,
    pub include_resolved: Option<bool>,
    pub limit: Option<u32>,
    pub cursor: Option<String>,
}

pub fn reconciliation_query(
    input: ReconciliationQueryInput,
) -> Result<ReconciliationQuery, CommandError> {
    let defaults = ReconciliationQuery::default();
    let limit = input.limit.unwrap_or(defaults.limit);
    if limit == 0 || limit > MAX_RECONCILE_LIMIT {
        return Err(CommandError::new(
            CommandErrorKind::InvalidQuery,
            "limit must be between 1 and 30",
        ));
    }
    let from: Option<DateTime<Utc>> = parse_timestamp("from", input.from)?;
    let to: Option<DateTime<Utc>> = parse_timestamp("to", input.to)?;
    Ok(ReconciliationQuery {
        exchange: input.exchange.map(Into::into),
        from,
        to,
        asset: input
            .asset
            .map(|asset| asset.trim().to_owned())
            .filter(|asset| !asset.is_empty()),
        kinds: input
            .kinds
            .unwrap_or_default()
            .into_iter()
            .map(Into::into)
            .collect(),
        include_resolved: input.include_resolved.unwrap_or(defaults.include_resolved),
        limit,
        cursor: input.cursor.filter(|cursor| !cursor.is_empty()),
    })
}
