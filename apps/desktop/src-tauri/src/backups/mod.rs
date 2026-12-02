use std::{
    path::{Path, PathBuf},
    time::{Duration, Instant},
};

use adapter_secrets::{CredentialStore, ExposeSecret, SecretString};
use backup::files;
use chrono::{DateTime, TimeDelta, Utc};
use ledger_app::{Clock, LedgerExport, SettingsStore, SystemClock};
use serde::Serialize;
use specta_typescript::Number;
use tauri::{
    AppHandle, State,
    async_runtime::{Mutex, spawn_blocking},
};
use tauri_plugin_dialog::DialogExt;

use crate::{
    commands::AppState,
    demo,
    dto::{hash_hex, timestamp_text},
    error::{CommandError, CommandErrorKind},
    market::{SingleFlight, change_settings},
};

pub const PASSPHRASE_ACCOUNT: &str = "backup-passphrase";
pub const OVERDUE_AFTER_HOURS: i64 = 48;
pub const FOLDER_NOT_SET: &str = "backup folder is not set";
pub const PASSPHRASE_NOT_SET: &str = "backup passphrase is not set";
pub const FILE_NOT_CHOSEN: &str = "no backup file is chosen";
pub const FOLDER_UNAVAILABLE: &str = "backup folder is not available";
pub const PASSPHRASE_TOO_LONG: &str = "passphrase is too long";
pub const MAX_PASSPHRASE_BYTES: usize = 1024;

const SCHEDULE_INTERVAL: Duration = Duration::from_secs(24 * 60 * 60);
const BACKUP_EXTENSION: &str = "zbk";

pub trait PassphraseStore {
    fn read_passphrase(&self) -> Result<Option<SecretString>, CommandError>;
    fn write_passphrase(&self, passphrase: &SecretString) -> Result<(), CommandError>;
}

impl PassphraseStore for CredentialStore {
    fn read_passphrase(&self) -> Result<Option<SecretString>, CommandError> {
        Ok(self
            .read(PASSPHRASE_ACCOUNT)?
            .filter(|passphrase| !passphrase.expose_secret().is_empty()))
    }

    fn write_passphrase(&self, passphrase: &SecretString) -> Result<(), CommandError> {
        Ok(self.write(PASSPHRASE_ACCOUNT, passphrase)?)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum BackupAttention {
    NotConfigured,
    Failed,
    Overdue,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct BackupProblemDto {
    pub at: String,
    pub error: CommandError,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct BackupStatusDto {
    pub folder: Option<String>,
    pub has_passphrase: bool,
    pub last_backup_at: Option<String>,
    pub problem: Option<BackupProblemDto>,
    pub attention: Option<BackupAttention>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct BackupCheckDto {
    pub file_name: String,
    pub created_at: String,
    #[specta(type = Number)]
    pub event_count: u64,
    #[specta(type = Option<Number>)]
    pub head_seq: Option<u64>,
    pub head_hash: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BackupProblem {
    pub at: DateTime<Utc>,
    pub error: CommandError,
}

pub struct BackupServices {
    flight: SingleFlight<DateTime<Utc>, CommandError>,
    problem: Mutex<Option<BackupProblem>>,
    last_success: Mutex<Option<Instant>>,
    chosen_file: Mutex<Option<PathBuf>>,
    verifying: Mutex<()>,
}

impl BackupServices {
    pub fn new() -> Self {
        Self {
            flight: SingleFlight::new(),
            problem: Mutex::new(None),
            last_success: Mutex::new(None),
            chosen_file: Mutex::new(None),
            verifying: Mutex::new(()),
        }
    }

    pub async fn run(
        &self,
        ledger: &impl LedgerExport,
        settings: &impl SettingsStore,
        clock: &impl Clock,
        passphrase: &SecretString,
        folder: &Path,
    ) -> Result<DateTime<Utc>, CommandError> {
        let result = self
            .flight
            .run(Instant::now(), Duration::ZERO, async {
                write_backup_now(ledger, settings, clock, passphrase, folder)
                    .await
                    .map(|(written_at, _)| written_at)
            })
            .await;
        *self.problem.lock().await = result.as_ref().err().map(|error| BackupProblem {
            at: clock.now(),
            error: error.clone(),
        });
        if result.is_ok() {
            *self.last_success.lock().await = Some(Instant::now());
        }
        result
    }

    async fn succeeded_recently(&self) -> bool {
        self.last_success
            .lock()
            .await
            .is_some_and(|finished| finished.elapsed() < SCHEDULE_INTERVAL)
    }

    pub async fn clear_problem(&self) {
        *self.problem.lock().await = None;
    }

    pub async fn problem(&self) -> Option<BackupProblem> {
        self.problem.lock().await.clone()
    }
}

fn backup_error(message: &str) -> CommandError {
    CommandError::new(CommandErrorKind::Backup, message)
}

fn internal() -> CommandError {
    CommandError::new(CommandErrorKind::Internal, "background task failed")
}

pub async fn write_backup_now(
    ledger: &impl LedgerExport,
    settings: &impl SettingsStore,
    clock: &impl Clock,
    passphrase: &SecretString,
    folder: &Path,
) -> Result<(DateTime<Utc>, PathBuf), CommandError> {
    let bytes = backup::create_backup(ledger, settings, clock, passphrase).await?;
    let now = clock.now();
    let written = files::write_backup(folder, &bytes, now)?;
    files::prune_backups(folder, files::KEEP_BACKUPS, &written, now)?;
    Ok((now, written))
}

fn healthy_status(folder: String, written_at: DateTime<Utc>) -> BackupStatusDto {
    BackupStatusDto {
        folder: Some(folder),
        has_passphrase: true,
        last_backup_at: Some(timestamp_text(written_at)),
        problem: None,
        attention: None,
    }
}

pub fn attention(
    configured: bool,
    has_problem: bool,
    last_backup_at: Option<DateTime<Utc>>,
    now: DateTime<Utc>,
) -> Option<BackupAttention> {
    if !configured {
        return Some(BackupAttention::NotConfigured);
    }
    if has_problem {
        return Some(BackupAttention::Failed);
    }
    let fresh_since = now - TimeDelta::hours(OVERDUE_AFTER_HOURS);
    match last_backup_at {
        Some(last) if last >= fresh_since => None,
        _ => Some(BackupAttention::Overdue),
    }
}

pub async fn backup_status(
    settings: &impl SettingsStore,
    passphrases: &impl PassphraseStore,
    recorded: Option<BackupProblem>,
    now: DateTime<Utc>,
) -> Result<BackupStatusDto, CommandError> {
    let folder = ledger_app::load_settings(settings).await?.backup_target;
    let has_passphrase = passphrases.read_passphrase()?.is_some();
    let newest = folder
        .as_deref()
        .map(|folder| files::newest_backup_time(Path::new(folder)));
    let (last_backup_at, unreadable) = match newest {
        Some(Ok(last)) => (last, None),
        Some(Err(error)) => (
            None,
            Some(BackupProblem {
                at: now,
                error: error.into(),
            }),
        ),
        None => (None, None),
    };
    let problem = recorded.or(unreadable);
    Ok(BackupStatusDto {
        attention: attention(
            folder.is_some() && has_passphrase,
            problem.is_some(),
            last_backup_at,
            now,
        ),
        folder,
        has_passphrase,
        last_backup_at: last_backup_at.map(timestamp_text),
        problem: problem.map(|problem| BackupProblemDto {
            at: timestamp_text(problem.at),
            error: problem.error,
        }),
    })
}

pub async fn ensure_backup(
    ledger: &impl LedgerExport,
    settings: &impl SettingsStore,
    passphrases: &impl PassphraseStore,
    services: &BackupServices,
    clock: &impl Clock,
) -> Result<BackupStatusDto, CommandError> {
    let folder = ledger_app::load_settings(settings).await?.backup_target;
    if let (Some(folder), Some(passphrase)) = (folder, passphrases.read_passphrase()?) {
        let folder = PathBuf::from(folder);
        if !services.succeeded_recently().await
            && files::is_backup_due(&folder, clock.now()).unwrap_or(false)
        {
            let _ = services
                .run(ledger, settings, clock, &passphrase, &folder)
                .await;
        }
    }
    backup_status(settings, passphrases, services.problem().await, clock.now()).await
}

pub async fn backup_on_demand(
    ledger: &impl LedgerExport,
    settings: &impl SettingsStore,
    passphrases: &impl PassphraseStore,
    services: &BackupServices,
    clock: &impl Clock,
) -> Result<BackupStatusDto, CommandError> {
    let folder = ledger_app::load_settings(settings)
        .await?
        .backup_target
        .ok_or_else(|| backup_error(FOLDER_NOT_SET))?;
    let passphrase = passphrases
        .read_passphrase()?
        .ok_or_else(|| backup_error(PASSPHRASE_NOT_SET))?;
    let written_at = services
        .run(ledger, settings, clock, &passphrase, Path::new(&folder))
        .await?;
    Ok(healthy_status(folder, written_at))
}

pub async fn replace_passphrase(
    ledger: &impl LedgerExport,
    settings: &impl SettingsStore,
    passphrases: &impl PassphraseStore,
    clock: &impl Clock,
    passphrase: &SecretString,
) -> Result<BackupStatusDto, CommandError> {
    if passphrase.expose_secret().len() > MAX_PASSPHRASE_BYTES {
        return Err(backup_error(PASSPHRASE_TOO_LONG));
    }
    let folder = ledger_app::load_settings(settings)
        .await?
        .backup_target
        .ok_or_else(|| backup_error(FOLDER_NOT_SET))?;
    let (written_at, written) =
        write_backup_now(ledger, settings, clock, passphrase, Path::new(&folder)).await?;
    if let Err(error) = passphrases.write_passphrase(passphrase) {
        let _ = std::fs::remove_file(&written);
        return Err(error);
    }
    Ok(healthy_status(folder, written_at))
}

pub async fn assign_folder(
    settings: &impl SettingsStore,
    write_lock: &Mutex<()>,
    folder: &Path,
) -> Result<(), CommandError> {
    let text = folder
        .to_str()
        .filter(|_| folder.is_absolute() && folder.is_dir())
        .ok_or_else(|| backup_error(FOLDER_UNAVAILABLE))?
        .to_owned();
    change_settings(settings, write_lock, |settings| {
        settings.backup_target = Some(text);
    })
    .await?;
    Ok(())
}

pub fn check_file(path: &Path, passphrase: &SecretString) -> Result<BackupCheckDto, CommandError> {
    let bytes = files::read_backup_file(path)?;
    let payload = backup::open_backup(&bytes, passphrase)?;
    Ok(BackupCheckDto {
        file_name: path
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default(),
        created_at: timestamp_text(payload.created_at),
        event_count: payload.event_count,
        head_seq: payload.head_seq,
        head_hash: payload.head_hash.as_ref().map(hash_hex),
    })
}

async fn status_now(state: &AppState) -> Result<BackupStatusDto, CommandError> {
    let store = state.real_store().await?;
    backup_status(
        &store,
        &state.credentials,
        state.backup.problem().await,
        SystemClock.now(),
    )
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn ensure_scheduled_backup(
    state: State<'_, AppState>,
) -> Result<BackupStatusDto, CommandError> {
    demo::ensure_not_demo(state.config_dir())?;
    let store = state.real_store().await?;
    ensure_backup(
        &store,
        &store,
        &state.credentials,
        &state.backup,
        &SystemClock,
    )
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn run_backup_now(state: State<'_, AppState>) -> Result<BackupStatusDto, CommandError> {
    demo::ensure_not_demo(state.config_dir())?;
    let store = state.real_store().await?;
    backup_on_demand(
        &store,
        &store,
        &state.credentials,
        &state.backup,
        &SystemClock,
    )
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn set_backup_passphrase(
    state: State<'_, AppState>,
    passphrase: String,
) -> Result<BackupStatusDto, CommandError> {
    demo::ensure_not_demo(state.config_dir())?;
    let passphrase = SecretString::from(passphrase);
    let store = state.real_store().await?;
    let status = replace_passphrase(
        &store,
        &store,
        &state.credentials,
        &SystemClock,
        &passphrase,
    )
    .await?;
    state.backup.clear_problem().await;
    Ok(status)
}

#[tauri::command]
#[specta::specta]
pub async fn choose_backup_folder(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<BackupStatusDto, CommandError> {
    demo::ensure_not_demo(state.config_dir())?;
    let dialog = app.dialog().file();
    let picked = spawn_blocking(move || dialog.blocking_pick_folder())
        .await
        .map_err(|_| internal())?;
    if let Some(picked) = picked {
        let folder = picked
            .into_path()
            .map_err(|_| backup_error(FOLDER_UNAVAILABLE))?;
        let store = state.real_store().await?;
        assign_folder(&store, &state.market.settings_write, &folder).await?;
        state.backup.clear_problem().await;
    }
    status_now(&state).await
}

#[tauri::command]
#[specta::specta]
pub async fn choose_backup_file(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<String>, CommandError> {
    demo::ensure_not_demo(state.config_dir())?;
    let mut dialog = app
        .dialog()
        .file()
        .add_filter("zeNitH backup", &[BACKUP_EXTENSION]);
    if let Ok(store) = state.real_store().await
        && let Ok(settings) = ledger_app::load_settings(&store).await
        && let Some(folder) = settings.backup_target
    {
        dialog = dialog.set_directory(folder);
    }
    let picked = spawn_blocking(move || dialog.blocking_pick_file())
        .await
        .map_err(|_| internal())?
        .map(|picked| {
            picked
                .into_path()
                .map_err(|_| backup_error(FOLDER_UNAVAILABLE))
        })
        .transpose()?;
    let name = picked
        .as_deref()
        .and_then(Path::file_name)
        .map(|name| name.to_string_lossy().into_owned());
    *state.backup.chosen_file.lock().await = picked;
    Ok(name)
}

#[tauri::command]
#[specta::specta]
pub async fn verify_backup_file(
    state: State<'_, AppState>,
    passphrase: Option<String>,
) -> Result<BackupCheckDto, CommandError> {
    demo::ensure_not_demo(state.config_dir())?;
    let _one_at_a_time = state.backup.verifying.lock().await;
    let path = state
        .backup
        .chosen_file
        .lock()
        .await
        .clone()
        .ok_or_else(|| backup_error(FILE_NOT_CHOSEN))?;
    let passphrase = match passphrase {
        Some(typed) => SecretString::from(typed),
        None => state
            .credentials
            .read_passphrase()?
            .ok_or_else(|| backup_error(PASSPHRASE_NOT_SET))?,
    };
    spawn_blocking(move || check_file(&path, &passphrase))
        .await
        .map_err(|_| internal())?
}

#[cfg(test)]
mod tests;
