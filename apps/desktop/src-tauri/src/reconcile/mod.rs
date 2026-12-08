use std::{
    path::{Path, PathBuf},
    sync::{Mutex as StdMutex, MutexGuard, PoisonError},
};

use adapter_exchanges::{BybitClient, BybitCredentials, DEFAULT_BYBIT_BASE_URL};
use adapter_secrets::SecretString;
use chrono::{DateTime, Utc};
use ledger_app::{
    AppError, Clock, ExchangeClientError, ExchangeErrorKind, ExchangeFillStore, ExchangeId,
    ExchangeSource, ExchangeSyncCursor, MAX_RECONCILIATION_PROPOSAL_FINDINGS,
    MAX_STATEMENT_CSV_BYTES, ProposalBatch, ProposalStore, Sleeper, StatementImportReport,
    SyncProgress, SyncProgressSink, SystemClock, SystemSleeper,
};
use tauri::{
    AppHandle, State,
    async_runtime::{Mutex, spawn_blocking},
    ipc::Channel,
};
use tauri_plugin_dialog::DialogExt;

use crate::{
    commands::AppState,
    demo,
    dto::{parse_timestamp, timestamp_text},
    error::{CommandError, CommandErrorKind},
    proposals::{
        self,
        dto::{ProposalBatchDto, parse_id},
    },
};

pub mod credentials;
pub mod dto;

use credentials::{BybitCredentialsStore, KeyMetadata};
use dto::{
    ExchangeStatusDto, ExchangeSyncReportDto, ReconciliationDiffDto, ReconciliationQueryInput,
    ReconciliationResolutionDto, ResolutionStatusDto, StatementCsvPresetDto,
    StatementImportOutcomeDto, SyncProgressDto, cursor_dtos, reconciliation_query,
};

fn invalid_query(message: &str) -> CommandError {
    CommandError::new(CommandErrorKind::InvalidQuery, message)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ActiveSync {
    pub started_at: DateTime<Utc>,
    pub progress: Option<SyncProgress>,
}

#[derive(Debug, Default)]
pub struct SyncTracker {
    active: StdMutex<Option<ActiveSync>>,
}

pub struct SyncGuard<'a> {
    tracker: &'a SyncTracker,
}

impl Drop for SyncGuard<'_> {
    fn drop(&mut self) {
        *self.tracker.slot() = None;
    }
}

impl SyncTracker {
    fn slot(&self) -> MutexGuard<'_, Option<ActiveSync>> {
        self.active.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub fn begin(&self, started_at: DateTime<Utc>) -> Result<SyncGuard<'_>, CommandError> {
        let mut slot = self.slot();
        if slot.is_some() {
            return Err(CommandError::sync_in_progress());
        }
        *slot = Some(ActiveSync {
            started_at,
            progress: None,
        });
        Ok(SyncGuard { tracker: self })
    }

    pub fn record(&self, progress: SyncProgress) {
        if let Some(active) = self.slot().as_mut() {
            active.progress = Some(progress);
        }
    }

    pub fn current(&self) -> Option<ActiveSync> {
        self.slot().clone()
    }
}

pub struct ProgressRelay<'a, F> {
    tracker: &'a SyncTracker,
    forward: F,
}

impl<'a, F: Fn(SyncProgressDto) + Send + Sync> ProgressRelay<'a, F> {
    pub fn new(tracker: &'a SyncTracker, forward: F) -> Self {
        Self { tracker, forward }
    }
}

impl<F: Fn(SyncProgressDto) + Send + Sync> SyncProgressSink for ProgressRelay<'_, F> {
    fn report(&self, progress: SyncProgress) {
        self.tracker.record(progress.clone());
        (self.forward)(progress.into());
    }
}

pub trait BybitConnector: Send + Sync {
    type Source: ExchangeSource;

    fn connect(&self, credentials: BybitCredentials) -> Result<Self::Source, CommandError>;
}

pub struct LiveBybit;

impl BybitConnector for LiveBybit {
    type Source = BybitClient<SystemClock>;

    fn connect(&self, credentials: BybitCredentials) -> Result<Self::Source, CommandError> {
        BybitClient::new(DEFAULT_BYBIT_BASE_URL, credentials, SystemClock).map_err(|_| {
            CommandError::new(
                CommandErrorKind::Internal,
                "exchange client cannot be created",
            )
        })
    }
}

#[derive(Default)]
pub struct ReconcileServices {
    chosen_statement_csv: Mutex<Option<PathBuf>>,
    pub(crate) sync: SyncTracker,
}

impl ReconcileServices {
    pub fn new() -> Self {
        Self::default()
    }

    pub async fn remember(&self, path: Option<PathBuf>) -> Option<String> {
        let name = path
            .as_deref()
            .and_then(Path::file_name)
            .map(|name| name.to_string_lossy().into_owned());
        *self.chosen_statement_csv.lock().await = path;
        name
    }

    pub async fn restore(&self, path: PathBuf) {
        let mut slot = self.chosen_statement_csv.lock().await;
        if slot.is_none() {
            *slot = Some(path);
        }
    }

    pub async fn take(&self) -> Result<PathBuf, CommandError> {
        self.chosen_statement_csv
            .lock()
            .await
            .take()
            .ok_or_else(|| invalid_query("no statement file is chosen"))
    }
}

fn exchange_rejection(kind: ExchangeErrorKind, message: &str) -> CommandError {
    CommandError::from(AppError::Exchange(ExchangeClientError::new(kind, message)))
}

pub async fn verify_and_store_key(
    config_dir: &Path,
    keys: &impl BybitCredentialsStore,
    connector: &impl BybitConnector,
    clock: &impl Clock,
    api_key: &SecretString,
    api_secret: &SecretString,
) -> Result<(), CommandError> {
    demo::ensure_not_demo(config_dir)?;
    let credentials = credentials::parse_credentials(api_key, api_secret)?;
    let source = connector.connect(credentials.clone())?;
    let now = clock.now();
    let info = source.verify_read_only_key(now).await?;
    if !info.read_only {
        return Err(exchange_rejection(
            ExchangeErrorKind::KeyNotReadOnly,
            "key is not read-only",
        ));
    }
    if !info.is_unified_account {
        return Err(exchange_rejection(
            ExchangeErrorKind::AccountNotUnified,
            "account is not a unified trading account",
        ));
    }
    if info.expires_at.is_some_and(|expires_at| expires_at <= now) {
        return Err(exchange_rejection(
            ExchangeErrorKind::KeyExpired,
            "key has expired",
        ));
    }
    demo::ensure_not_demo(config_dir)?;
    credentials::store_verified_key(
        config_dir,
        keys,
        &credentials,
        KeyMetadata::verified(&info, now),
    )
}

pub fn delete_key(
    config_dir: &Path,
    keys: &impl BybitCredentialsStore,
) -> Result<(), CommandError> {
    demo::ensure_not_demo(config_dir)?;
    credentials::forget_key(config_dir, keys)
}

pub struct SyncRange {
    pub from: DateTime<Utc>,
    pub to: DateTime<Utc>,
}

pub fn sync_range(from: String, to: String) -> Result<SyncRange, CommandError> {
    let from = parse_timestamp("from", Some(from))?
        .ok_or_else(|| invalid_query("from must be an RFC 3339 timestamp"))?;
    let to = parse_timestamp("to", Some(to))?
        .ok_or_else(|| invalid_query("to must be an RFC 3339 timestamp"))?;
    Ok(SyncRange { from, to })
}

#[allow(clippy::too_many_arguments)]
pub async fn run_bybit_sync<F: Fn(SyncProgressDto) + Send + Sync>(
    config_dir: &Path,
    keys: &impl BybitCredentialsStore,
    connector: &impl BybitConnector,
    tracker: &SyncTracker,
    store: &impl ExchangeFillStore,
    clock: &impl Clock,
    sleeper: &impl Sleeper,
    range: SyncRange,
    forward: F,
) -> Result<ExchangeSyncReportDto, CommandError> {
    demo::ensure_not_demo(config_dir)?;
    let credentials = keys
        .read_bybit()?
        .ok_or_else(CommandError::exchange_not_configured)?;
    let _guard = tracker.begin(clock.now())?;
    let source = connector.connect(credentials)?;
    if source.exchange() != ExchangeId::Bybit {
        return Err(CommandError::new(
            CommandErrorKind::Internal,
            "exchange client is not Bybit",
        ));
    }
    let relay = ProgressRelay::new(tracker, forward);
    let report =
        ledger_app::sync_exchange(&source, store, clock, sleeper, &relay, range.from, range.to)
            .await?;
    let _ = credentials::record_sync(config_dir, report.synced_at);
    Ok(report.into())
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ExchangeData {
    pub cursors: Vec<ExchangeSyncCursor>,
    pub wallet_snapshot_at: Option<DateTime<Utc>>,
}

pub async fn exchange_data(store: &impl ExchangeFillStore) -> Result<ExchangeData, CommandError> {
    let cursors = store.load_sync_cursors(None).await?;
    let wallet_snapshot_at = store
        .latest_balance_snapshots(Some(ExchangeId::Bybit))
        .await?
        .iter()
        .map(|snapshot| snapshot.captured_at)
        .max();
    Ok(ExchangeData {
        cursors,
        wallet_snapshot_at,
    })
}

pub fn exchange_status(
    config_dir: &Path,
    keys: &impl BybitCredentialsStore,
    tracker: &SyncTracker,
    data: &ExchangeData,
    now: DateTime<Utc>,
) -> Result<ExchangeStatusDto, CommandError> {
    let demo_blocked = demo::enabled(config_dir)?;
    let bybit_configured = keys.read_bybit()?.is_some();
    let file = credentials::load(config_dir)?;
    let active = tracker.current().filter(|_| !demo_blocked);
    Ok(ExchangeStatusDto {
        bybit_configured,
        demo_blocked,
        sync_in_progress: active.is_some(),
        sync_started_at: active
            .as_ref()
            .map(|active| timestamp_text(active.started_at)),
        sync_progress: active
            .and_then(|active| active.progress)
            .map(SyncProgressDto::from),
        key_info: file
            .bybit
            .filter(|_| bybit_configured && !demo_blocked)
            .map(|metadata| metadata.dto(now)),
        cursors: cursor_dtos(&data.cursors),
        last_sync_at: file
            .last_sync_at
            .filter(|_| !demo_blocked)
            .map(timestamp_text),
        wallet_snapshot_at: data.wallet_snapshot_at.map(timestamp_text),
    })
}

async fn status_after_key_change(state: &AppState) -> Result<ExchangeStatusDto, CommandError> {
    let data = match state.store().await {
        Ok(store) => exchange_data(&store).await.unwrap_or_default(),
        Err(_) => ExchangeData::default(),
    };
    exchange_status(
        state.config_dir(),
        &state.credentials,
        &state.reconcile.sync,
        &data,
        SystemClock.now(),
    )
}

pub fn proposal_fingerprints(fingerprints: Vec<String>) -> Result<Vec<String>, CommandError> {
    if fingerprints.is_empty() || fingerprints.len() > MAX_RECONCILIATION_PROPOSAL_FINDINGS {
        return Err(invalid_query("choose between 1 and 50 findings"));
    }
    let mut unique = Vec::with_capacity(fingerprints.len());
    for fingerprint in fingerprints {
        let trimmed = fingerprint.trim();
        if trimmed.is_empty() {
            return Err(invalid_query("finding fingerprint is empty"));
        }
        if unique.iter().any(|seen: &String| seen == trimmed) {
            return Err(invalid_query("finding fingerprint is duplicated"));
        }
        unique.push(trimmed.to_owned());
    }
    Ok(unique)
}

pub fn proposal_batch_id(text: Option<String>) -> Result<Option<uuid::Uuid>, CommandError> {
    text.filter(|text| !text.trim().is_empty())
        .map(|text| parse_id(&text))
        .transpose()
}

pub fn statement_outcome(
    result: Result<StatementImportReport, AppError>,
) -> Result<StatementImportOutcomeDto, CommandError> {
    match result {
        Ok(report) => Ok(StatementImportOutcomeDto::Imported {
            report: report.into(),
        }),
        Err(AppError::Import(failure)) => Ok(StatementImportOutcomeDto::Rejected {
            code: failure.code.into(),
            row_errors: failure.row_errors.into_iter().map(Into::into).collect(),
        }),
        Err(error) => Err(error.into()),
    }
}

#[tauri::command]
#[specta::specta]
pub async fn get_exchange_status(
    state: State<'_, AppState>,
) -> Result<ExchangeStatusDto, CommandError> {
    let store = state.store().await?;
    let data = exchange_data(&store).await?;
    exchange_status(
        state.config_dir(),
        &state.credentials,
        &state.reconcile.sync,
        &data,
        SystemClock.now(),
    )
}

#[tauri::command]
#[specta::specta]
pub async fn save_bybit_credentials(
    state: State<'_, AppState>,
    api_key: String,
    api_secret: String,
) -> Result<ExchangeStatusDto, CommandError> {
    let api_key = SecretString::from(api_key);
    let api_secret = SecretString::from(api_secret);
    verify_and_store_key(
        state.config_dir(),
        &state.credentials,
        &LiveBybit,
        &SystemClock,
        &api_key,
        &api_secret,
    )
    .await?;
    status_after_key_change(&state).await
}

#[tauri::command]
#[specta::specta]
pub async fn delete_bybit_credentials(
    state: State<'_, AppState>,
) -> Result<ExchangeStatusDto, CommandError> {
    delete_key(state.config_dir(), &state.credentials)?;
    status_after_key_change(&state).await
}

#[tauri::command]
#[specta::specta]
pub async fn sync_bybit(
    state: State<'_, AppState>,
    from: String,
    to: String,
    on_progress: Channel<SyncProgressDto>,
) -> Result<ExchangeSyncReportDto, CommandError> {
    demo::ensure_not_demo(state.config_dir())?;
    let range = sync_range(from, to)?;
    let store = state.real_store().await?;
    run_bybit_sync(
        state.config_dir(),
        &state.credentials,
        &LiveBybit,
        &state.reconcile.sync,
        &store,
        &SystemClock,
        &SystemSleeper,
        range,
        move |progress| {
            let _ = on_progress.send(progress);
        },
    )
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn choose_statement_csv(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<String>, CommandError> {
    let dialog = app.dialog().file().add_filter("CSV", &["csv"]);
    let picked = spawn_blocking(move || dialog.blocking_pick_file())
        .await
        .map_err(|_| CommandError::new(CommandErrorKind::Internal, "file dialog failed"))?
        .map(|picked| {
            picked
                .into_path()
                .map_err(|_| invalid_query("statement file cannot be read"))
        })
        .transpose()?;
    if picked.is_none() {
        return Ok(None);
    }
    Ok(state.reconcile.remember(picked).await)
}

#[tauri::command]
#[specta::specta]
pub async fn import_statement_csv(
    state: State<'_, AppState>,
    preset: StatementCsvPresetDto,
) -> Result<StatementImportOutcomeDto, CommandError> {
    let store = state.store().await?;
    let path = state.reconcile.take().await?;
    let chosen = path.clone();
    let outcome = async {
        let bytes = spawn_blocking(move || proposals::read_limited(&path, MAX_STATEMENT_CSV_BYTES))
            .await
            .map_err(|_| {
                CommandError::new(CommandErrorKind::Internal, "statement read failed")
            })??;
        statement_outcome(
            ledger_app::import_exchange_statement_csv(&store, &SystemClock, &bytes, preset.into())
                .await,
        )
    }
    .await;
    if !matches!(outcome, Ok(StatementImportOutcomeDto::Imported { .. })) {
        state.reconcile.restore(chosen).await;
    }
    outcome
}

#[tauri::command]
#[specta::specta]
pub async fn get_reconciliation_diff(
    state: State<'_, AppState>,
    query: ReconciliationQueryInput,
) -> Result<ReconciliationDiffDto, CommandError> {
    let query = reconciliation_query(query)?;
    let store = state.store().await?;
    let diff = ledger_app::reconciliation_diff(&store, &store, &store, &store, &store, &query)
        .await
        .map(ReconciliationDiffDto::from)
        .map_err(CommandError::from);
    state.forget_after_tampering(&store, diff).await
}

#[tauri::command]
#[specta::specta]
pub async fn count_open_reconciliation_findings(
    state: State<'_, AppState>,
) -> Result<u32, CommandError> {
    let store = state.store().await?;
    let counted =
        ledger_app::count_open_reconciliation_findings(&store, &store, &store, &store, &store)
            .await
            .map_err(CommandError::from);
    state.forget_after_tampering(&store, counted).await
}

#[tauri::command]
#[specta::specta]
pub async fn resolve_reconciliation_finding(
    state: State<'_, AppState>,
    fingerprint: String,
    status: ResolutionStatusDto,
    note: String,
    proposal_batch_id: Option<String>,
) -> Result<ReconciliationResolutionDto, CommandError> {
    let batch_id = self::proposal_batch_id(proposal_batch_id)?;
    let store = state.store().await?;
    let resolution = ledger_app::resolve_reconciliation_finding(
        &store,
        &SystemClock,
        fingerprint.trim(),
        status.into(),
        &note,
        batch_id,
    )
    .await?;
    Ok(resolution.into())
}

#[tauri::command]
#[specta::specta]
pub async fn unresolve_reconciliation_finding(
    state: State<'_, AppState>,
    fingerprint: String,
) -> Result<bool, CommandError> {
    let store = state.store().await?;
    Ok(ledger_app::unresolve_reconciliation_finding(&store, fingerprint.trim()).await?)
}

#[tauri::command]
#[specta::specta]
pub async fn create_reconciliation_proposals(
    state: State<'_, AppState>,
    fingerprints: Vec<String>,
    rationale: Option<String>,
) -> Result<ProposalBatchDto, CommandError> {
    let fingerprints = proposal_fingerprints(fingerprints)?;
    let store = state.store().await?;
    let created = ledger_app::draft_proposals_from_findings(
        &store,
        &store,
        &store,
        &store,
        &store,
        &SystemClock,
        &fingerprints,
        rationale.as_deref(),
    )
    .await
    .map_err(CommandError::from);
    let created = state.forget_after_tampering(&store, created).await?;
    let items = store.load_batch(created.batch_id).await?;
    ProposalBatch::from_items(items)
        .map(ProposalBatchDto::from)
        .ok_or_else(|| CommandError::new(CommandErrorKind::NotFound, "proposal batch not found"))
}

#[cfg(test)]
mod tests;
