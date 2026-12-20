use std::{
    path::{Path, PathBuf},
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
};

use adapter_hyperevm::{HyperEvmAnchor, signer_address};
use adapter_postgres::PostgresLedgerStore;
use chrono::{DateTime, TimeDelta, Utc};
use ledger_app::{
    AnchorConfig, AnchorCycleOutcome, AnchorDueReason, AnchorFailureKind, AnchorOverview,
    AnchorRecord, AnchorSchedule, AnchorStatus, AnchorStore, AppError, Clock, FORECAST_STREAM,
    ForecastStore, LEDGER_STREAM, SystemClock, SystemSleeper, anchor_overview, run_anchor_cycle,
    run_forecast_anchor_cycle, verify_proof_package, verify_record,
};
use tauri::{AppHandle, Manager, async_runtime::Mutex};

use crate::{
    commands::AppState,
    dto::timestamp_text,
    error::{CommandError, anchor_failure},
};

mod commands;
pub mod dto;
pub mod files;

pub use commands::*;
use dto::{
    AnchorAlarmDto, AnchorBatchDto, AnchorDue, AnchorRunDto, AnchorRunResult, AnchorSettingsDto,
    AnchorStatusDto, EventProofDto, SignerDto, SignerKeyState,
};

pub const AUTO_RETRY_AFTER_MINUTES: i64 = 55;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RunFailure {
    pub error: CommandError,
    pub alarm: Option<String>,
}

impl From<AppError> for RunFailure {
    fn from(error: AppError) -> Self {
        let alarm = match &error {
            AppError::Anchor(failure) if failure.kind == AnchorFailureKind::Alarm => {
                Some(failure.detail.clone())
            }
            _ => None,
        };
        Self {
            error: error.into(),
            alarm,
        }
    }
}

impl From<CommandError> for RunFailure {
    fn from(error: CommandError) -> Self {
        Self { error, alarm: None }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct StoredAlarm {
    at: DateTime<Utc>,
    detail: String,
}

pub struct RunningGuard {
    running: Arc<AtomicBool>,
}

impl Drop for RunningGuard {
    fn drop(&mut self) {
        self.running.store(false, Ordering::Release);
    }
}

#[derive(Debug, Default)]
struct AnchorRuntime {
    generation: u64,
    alarm: Option<StoredAlarm>,
    last_run: Option<AnchorRunDto>,
    last_auto_attempt: Option<DateTime<Utc>>,
}

pub struct AnchorServices {
    running: Arc<AtomicBool>,
    runtime: Mutex<AnchorRuntime>,
}

impl Default for AnchorServices {
    fn default() -> Self {
        Self::new()
    }
}

impl AnchorServices {
    pub fn new() -> Self {
        Self {
            running: Arc::new(AtomicBool::new(false)),
            runtime: Mutex::new(AnchorRuntime::default()),
        }
    }

    pub fn try_begin(&self) -> Option<RunningGuard> {
        self.running
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .ok()
            .map(|_| RunningGuard {
                running: Arc::clone(&self.running),
            })
    }

    pub fn is_running(&self) -> bool {
        self.running.load(Ordering::Acquire)
    }

    pub async fn generation(&self) -> u64 {
        self.runtime.lock().await.generation
    }

    pub async fn forget(&self) {
        let mut runtime = self.runtime.lock().await;
        *runtime = AnchorRuntime {
            generation: runtime.generation.wrapping_add(1),
            ..AnchorRuntime::default()
        };
    }

    pub async fn note_auto_attempt(&self, generation: u64, at: DateTime<Utc>) {
        let mut runtime = self.runtime.lock().await;
        if runtime.generation == generation {
            runtime.last_auto_attempt = Some(at);
        }
    }

    pub async fn last_auto_attempt(&self) -> Option<DateTime<Utc>> {
        self.runtime.lock().await.last_auto_attempt
    }

    pub async fn has_alarm(&self) -> bool {
        self.runtime.lock().await.alarm.is_some()
    }

    pub async fn record(
        &self,
        generation: u64,
        at: DateTime<Utc>,
        result: Result<AnchorCycleOutcome, RunFailure>,
    ) {
        let mut runtime = self.runtime.lock().await;
        if runtime.generation != generation {
            return;
        }
        match &result {
            Ok(_) => runtime.alarm = None,
            Err(RunFailure {
                alarm: Some(detail),
                ..
            }) => {
                runtime.alarm = Some(StoredAlarm {
                    at,
                    detail: detail.clone(),
                });
            }
            Err(_) => {}
        }
        runtime.last_run = Some(run_dto(at, &result));
    }

    async fn snapshot(&self) -> (Option<AnchorAlarmDto>, Option<AnchorRunDto>) {
        let runtime = self.runtime.lock().await;
        let alarm = runtime.alarm.as_ref().map(|alarm| AnchorAlarmDto {
            at: timestamp_text(alarm.at),
            seq: None,
            detail: alarm.detail.clone(),
        });
        (alarm, runtime.last_run.clone())
    }
}

pub fn run_dto(at: DateTime<Utc>, result: &Result<AnchorCycleOutcome, RunFailure>) -> AnchorRunDto {
    let (result, batch_id, error) = match result {
        Ok(AnchorCycleOutcome::NothingToAnchor { .. }) => {
            (AnchorRunResult::NothingToAnchor, None, None)
        }
        Ok(AnchorCycleOutcome::Submitted { batch_id, .. }) => {
            (AnchorRunResult::Submitted, Some(*batch_id), None)
        }
        Ok(AnchorCycleOutcome::Confirmed { batch_id, .. }) => {
            (AnchorRunResult::Confirmed, Some(*batch_id), None)
        }
        Err(failure) => (AnchorRunResult::Failed, None, Some(failure.error.clone())),
    };
    AnchorRunDto {
        at: timestamp_text(at),
        result,
        batch_id,
        error,
    }
}

pub fn should_start_automatically(
    overview: &AnchorOverview,
    signer_found: bool,
    has_alarm: bool,
    running: bool,
    last_attempt: Option<DateTime<Utc>>,
    now: DateTime<Utc>,
) -> bool {
    let retry_after = TimeDelta::minutes(AUTO_RETRY_AFTER_MINUTES);
    overview.config.is_some()
        && overview.tamper.is_none()
        && signer_found
        && !running
        && (overview.due.is_some() || has_alarm)
        && last_attempt.is_none_or(|attempt| now - attempt >= retry_after)
}

pub fn forecasts_due(forecast_head_seq: u64, records: &[AnchorRecord]) -> bool {
    let anchored_to = records
        .iter()
        .filter(|record| {
            record.key.stream == FORECAST_STREAM && record.status == AnchorStatus::Confirmed
        })
        .map(|record| record.to_seq)
        .max()
        .unwrap_or(0);
    forecast_head_seq > anchored_to
}

pub async fn forecasts_due_now(store: &PostgresLedgerStore) -> Result<bool, CommandError> {
    let Some(config) = store.load_anchor_config().await? else {
        return Ok(false);
    };
    let head = u64::try_from(store.load_forecasts().await?.len()).unwrap_or(u64::MAX);
    let records = store
        .anchors(config.chain_id, config.contract, FORECAST_STREAM)
        .await?;
    Ok(forecasts_due(head, &records))
}

pub fn with_forecast_due(overview: &AnchorOverview, forecast_due: bool) -> AnchorOverview {
    let mut due_overview = overview.clone();
    if forecast_due && due_overview.due.is_none() {
        due_overview.due = Some(AnchorDueReason::Age);
    }
    due_overview
}

pub fn signer_status(env_file: Option<&Path>) -> SignerDto {
    let (state, address) = match files::read_signer_key(env_file) {
        Ok(key) => match signer_address(&key) {
            Ok(address) => (SignerKeyState::Found, Some(address.to_string())),
            Err(_) => (SignerKeyState::Invalid, None),
        },
        Err(state) => (state, None),
    };
    SignerDto {
        env_file: env_file.map(|path| path.to_string_lossy().into_owned()),
        state,
        address,
    }
}

pub fn config_from_input(input: &dto::AnchorSettingsInput) -> Result<AnchorConfig, CommandError> {
    let config = AnchorConfig {
        rpc_url: input.rpc_url.trim().to_owned(),
        chain_id: input.chain_id,
        contract: input.contract.trim().parse()?,
        perp_indices: input.perp_indices.clone(),
    };
    config.validate()?;
    Ok(config)
}

pub async fn status_from_overview(
    overview: &AnchorOverview,
    signer: SignerDto,
    demo: bool,
    services: &AnchorServices,
    now: DateTime<Utc>,
) -> AnchorStatusDto {
    let tamper_alarm = overview.tamper.as_ref().map(|tamper| AnchorAlarmDto {
        at: timestamp_text(now),
        seq: tamper.seq,
        detail: tamper.reason.clone(),
    });
    let (stored_alarm, last_run) = services.snapshot().await;
    let alarm = tamper_alarm.or(stored_alarm);
    AnchorStatusDto {
        settings: overview.config.as_ref().map(AnchorSettingsDto::from),
        signer,
        demo,
        running: services.is_running(),
        ledger_head_seq: overview.ledger_head_seq,
        anchored_to_seq: overview.anchored_to_seq,
        unanchored_events: overview.unanchored_events,
        oldest_unanchored_at: overview.oldest_unanchored_at.map(timestamp_text),
        next_due_at: overview.next_due_at.map(timestamp_text),
        due: overview.due.map(|reason| match reason {
            AnchorDueReason::Age => AnchorDue::Age,
            AnchorDueReason::EventCount => AnchorDue::EventCount,
        }),
        last_batch: overview.latest_batch().map(AnchorBatchDto::from),
        last_run,
        alarm,
    }
}

pub async fn overview_now(store: &PostgresLedgerStore) -> Result<AnchorOverview, CommandError> {
    Ok(anchor_overview(store, store, SystemClock.now(), AnchorSchedule::default()).await?)
}

pub async fn anchor_cycle(
    store: &PostgresLedgerStore,
    env_file: Option<&Path>,
) -> Result<AnchorCycleOutcome, RunFailure> {
    let config = store
        .load_anchor_config()
        .await?
        .ok_or_else(|| anchor_failure(AnchorFailureKind::NotConfigured))?;
    let key = files::read_signer_key(env_file).map_err(files::signer_key_error)?;
    let chain = HyperEvmAnchor::with_signer(&config, &key).map_err(AppError::from)?;
    drop(key);
    let ledger_outcome = run_anchor_cycle(
        store,
        store,
        &chain,
        &SystemSleeper,
        &SystemClock,
        LEDGER_STREAM,
    )
    .await?;
    run_forecast_anchor_cycle(store, store, &chain, &SystemSleeper, &SystemClock).await?;
    Ok(ledger_outcome)
}

pub fn start_cycle(
    app: &AppHandle,
    guard: RunningGuard,
    store: PostgresLedgerStore,
    env_file: Option<PathBuf>,
    generation: u64,
) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let result = anchor_cycle(&store, env_file.as_deref()).await;
        let state = app.state::<AppState>();
        state
            .anchor
            .record(generation, SystemClock.now(), result)
            .await;
        drop(guard);
    });
}

pub async fn batches(store: &PostgresLedgerStore) -> Result<Vec<AnchorBatchDto>, CommandError> {
    let Some(config) = store.load_anchor_config().await? else {
        return Ok(Vec::new());
    };
    let mut records = store
        .anchors(config.chain_id, config.contract, LEDGER_STREAM)
        .await?;
    records.sort_by_key(|record| std::cmp::Reverse(record.key.batch_id));
    Ok(records.iter().map(AnchorBatchDto::from).collect())
}

pub async fn verify_event(
    store: &PostgresLedgerStore,
    seq: u64,
) -> Result<EventProofDto, CommandError> {
    let package = verify_record(store, store, LEDGER_STREAM, seq).await?;
    let config = store
        .load_anchor_config()
        .await?
        .ok_or_else(|| anchor_failure(AnchorFailureKind::NotConfigured))?;
    let chain = HyperEvmAnchor::read_only(&config).map_err(AppError::from)?;
    let check = verify_proof_package(&chain, &package).await?;
    let record = store
        .anchors(config.chain_id, config.contract, LEDGER_STREAM)
        .await?
        .into_iter()
        .find(|record| {
            record.key.batch_id == package.batch_id && record.status == AnchorStatus::Confirmed
        });
    let batch = record.as_ref().map(AnchorBatchDto::from);
    Ok(EventProofDto {
        seq,
        batch_id: package.batch_id,
        chain_id: package.chain_id,
        tx_hash: batch.as_ref().and_then(|batch| batch.tx_hash.clone()),
        explorer_url: batch.as_ref().and_then(|batch| batch.explorer_url.clone()),
        block_number: batch.as_ref().and_then(|batch| batch.block_number),
        block_time: batch.and_then(|batch| batch.block_time),
        leaf_matches: check.leaf_matches,
        root_matches: check.root_matches,
        on_chain: check.on_chain,
    })
}
