use std::{
    path::{Path, PathBuf},
    time::Duration,
};

use adapter_postgres::PostgresLedgerStore;
use adapter_secrets::{CredentialStore, ExposeSecret, SecretString};
use chrono::{DateTime, Utc};
use ledger_app::{
    AppError, Clock, LedgerReader, LedgerStore, OsSaltSource, SaltSource, SystemClock,
};
use serde::Serialize;
use sqlx::postgres::PgPoolOptions;
use tauri::{State, async_runtime::RwLock};

use crate::{
    backups::BackupServices,
    dto::{
        self, EventDraftInput, EventDto, EventFilterInput, EventPageDto, HealthDto, PreviewDto,
        SummaryDto, VerificationDto,
    },
    error::{CommandError, CommandErrorKind},
    market::MarketServices,
    news::NewsServices,
    settings::{self, ConnectionSettingsInput},
};

const CREDENTIAL_SERVICE: &str = "id.zenith.ledger";
const PASSWORD_ACCOUNT: &str = "database-password";
const ACQUIRE_TIMEOUT: Duration = Duration::from_secs(3);

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct ConnectionSettingsDto {
    pub host: String,
    pub port: u32,
    pub database: String,
    pub user: String,
    pub allow_remote: bool,
    pub has_password: bool,
}

type VerificationCache = RwLock<Option<VerificationDto>>;

fn has_text(password: &SecretString) -> bool {
    !password.expose_secret().is_empty()
}

pub trait Credentials {
    fn read_password(&self) -> Result<Option<SecretString>, CommandError>;
    fn write_password(&self, password: &SecretString) -> Result<(), CommandError>;
    fn delete_password(&self) -> Result<(), CommandError>;
}

impl Credentials for CredentialStore {
    fn read_password(&self) -> Result<Option<SecretString>, CommandError> {
        Ok(self.read(PASSWORD_ACCOUNT)?.filter(has_text))
    }

    fn write_password(&self, password: &SecretString) -> Result<(), CommandError> {
        Ok(self.write(PASSWORD_ACCOUNT, password)?)
    }

    fn delete_password(&self) -> Result<(), CommandError> {
        Ok(self.delete(PASSWORD_ACCOUNT)?)
    }
}

pub fn apply_connection_settings(
    config_dir: &Path,
    credentials: &impl Credentials,
    settings: &ConnectionSettingsInput,
    password: Option<SecretString>,
) -> Result<(), CommandError> {
    settings::validated_port(settings)?;
    let Some(password) = password.filter(has_text) else {
        if settings::saved(config_dir).as_ref() != Some(settings) {
            return Err(CommandError::new(
                CommandErrorKind::InvalidSettings,
                "password required when connection target changes",
            ));
        }
        return settings::save(config_dir, settings);
    };
    let previous = credentials.read_password()?;
    credentials.write_password(&password)?;
    if let Err(error) = settings::save(config_dir, settings) {
        match previous {
            Some(previous) => credentials.write_password(&previous)?,
            None => credentials.delete_password()?,
        }
        return Err(error);
    }
    Ok(())
}

pub struct AppState {
    config_dir: PathBuf,
    pub(crate) credentials: CredentialStore,
    store: RwLock<Option<PostgresLedgerStore>>,
    last_verification: VerificationCache,
    pub(crate) market: MarketServices,
    pub(crate) news: NewsServices,
    pub(crate) backup: BackupServices,
}

impl AppState {
    pub fn new(config_dir: PathBuf) -> Self {
        Self {
            config_dir,
            credentials: CredentialStore::new(CREDENTIAL_SERVICE),
            store: RwLock::new(None),
            last_verification: RwLock::new(None),
            market: MarketServices::public(),
            news: NewsServices::public(),
            backup: BackupServices::new(),
        }
    }

    async fn connect(&self) -> Result<PostgresLedgerStore, CommandError> {
        let settings = settings::load(&self.config_dir)?;
        let password = self.credentials.read_password()?.ok_or_else(|| {
            CommandError::new(
                CommandErrorKind::NotConfigured,
                "database password is not set",
            )
        })?;
        let options = settings::connect_options(&settings, &password)?;
        let pool = PgPoolOptions::new()
            .acquire_timeout(ACQUIRE_TIMEOUT)
            .connect_with(options)
            .await
            .map_err(|error| settings::connection_failure(&error))?;
        let store = PostgresLedgerStore::from_pool(pool);
        store.ensure_schema_current().await?;
        Ok(store)
    }

    pub(crate) async fn store(&self) -> Result<PostgresLedgerStore, CommandError> {
        if let Some(store) = self.store.read().await.as_ref() {
            return Ok(store.clone());
        }
        let mut slot = self.store.write().await;
        if let Some(store) = slot.as_ref() {
            return Ok(store.clone());
        }
        let store = self.connect().await?;
        *slot = Some(store.clone());
        Ok(store)
    }

    async fn probe(&self) -> Result<HealthDto, CommandError> {
        let result = match self.store().await {
            Ok(store) => ledger_app::health(&store).await.map_err(CommandError::from),
            Err(error) => Err(error),
        };
        dto::health_from_result(result)
    }
}

pub async fn summary(store: &impl LedgerStore) -> Result<SummaryDto, CommandError> {
    Ok(dto::summary_dto(ledger_app::ledger_summary(store).await?))
}

pub async fn event_page(
    reader: &impl LedgerReader,
    filter: EventFilterInput,
    page: u32,
    size: u32,
) -> Result<EventPageDto, CommandError> {
    let filter = dto::event_filter(filter)?;
    let request = dto::page_request(page, size)?;
    let events = ledger_app::list_events(reader, &filter, request).await?;
    Ok(dto::event_page_dto(events, request))
}

pub async fn event(reader: &impl LedgerReader, seq: u64) -> Result<EventDto, CommandError> {
    Ok(dto::event_dto(ledger_app::event_detail(reader, seq).await?))
}

pub async fn verification(
    store: &impl LedgerStore,
    checked_at: DateTime<Utc>,
) -> Result<VerificationDto, CommandError> {
    dto::verification_dto(ledger_app::verify_history(store).await, checked_at)
}

async fn with_new_seq<T>(
    store: &impl LedgerStore,
    result: Result<T, AppError>,
) -> Result<T, CommandError> {
    match result {
        Err(error @ AppError::Rejected(_)) => {
            let new_seq = store.load_all().await.ok().and_then(|events| {
                u64::try_from(events.len())
                    .ok()
                    .and_then(|count| count.checked_add(1))
            });
            Err(CommandError {
                new_seq,
                ..CommandError::from(error)
            })
        }
        other => other.map_err(CommandError::from),
    }
}

pub async fn preview(
    store: &impl LedgerStore,
    clock: &impl Clock,
    draft: EventDraftInput,
) -> Result<PreviewDto, CommandError> {
    let draft = dto::event_draft(draft, clock.now())?;
    let previewed = ledger_app::preview_event(store, clock, draft).await;
    dto::preview_dto(with_new_seq(store, previewed).await?)
}

pub async fn record(
    store: &impl LedgerStore,
    clock: &impl Clock,
    salt_source: &impl SaltSource,
    verified: &VerificationCache,
    draft: EventDraftInput,
) -> Result<EventDto, CommandError> {
    let draft = dto::event_draft(draft, clock.now())?;
    let recorded = ledger_app::record_event(store, clock, salt_source, draft).await;
    let stored = with_new_seq(store, recorded).await?;
    *verified.write().await = None;
    Ok(dto::stored_event_dto(stored))
}

pub async fn reversal_preview(
    store: &impl LedgerStore,
    clock: &impl Clock,
    seq: u64,
    note: String,
) -> Result<PreviewDto, CommandError> {
    let note = dto::reversal_note(note)?;
    let previewed = ledger_app::preview_reversal(store, clock, seq, note).await;
    dto::preview_dto(with_new_seq(store, previewed).await?)
}

pub async fn reverse(
    store: &impl LedgerStore,
    clock: &impl Clock,
    salt_source: &impl SaltSource,
    verified: &VerificationCache,
    seq: u64,
    note: String,
    source: String,
) -> Result<EventDto, CommandError> {
    let note = dto::reversal_note(note)?;
    let source = dto::parse_source(source)?;
    let reversed =
        ledger_app::reverse_event(store, clock, salt_source, seq, note, clock.now(), source).await;
    let stored = with_new_seq(store, reversed).await?;
    *verified.write().await = None;
    Ok(dto::stored_event_dto(stored))
}

#[tauri::command]
#[specta::specta]
pub async fn get_connection_settings(
    state: State<'_, AppState>,
) -> Result<ConnectionSettingsDto, CommandError> {
    let settings = settings::load(&state.config_dir)?;
    Ok(ConnectionSettingsDto {
        host: settings.host,
        port: settings.port,
        database: settings.database,
        user: settings.user,
        allow_remote: settings.allow_remote,
        has_password: state.credentials.read_password()?.is_some(),
    })
}

#[tauri::command]
#[specta::specta]
pub async fn save_connection_settings(
    state: State<'_, AppState>,
    settings: ConnectionSettingsInput,
    password: Option<String>,
) -> Result<HealthDto, CommandError> {
    let password = password.map(SecretString::from);
    apply_connection_settings(&state.config_dir, &state.credentials, &settings, password)?;
    *state.store.write().await = None;
    state.probe().await
}

#[tauri::command]
#[specta::specta]
pub async fn health_check(state: State<'_, AppState>) -> Result<HealthDto, CommandError> {
    state.probe().await
}

#[tauri::command]
#[specta::specta]
pub async fn get_summary(state: State<'_, AppState>) -> Result<SummaryDto, CommandError> {
    summary(&state.store().await?).await
}

#[tauri::command]
#[specta::specta]
pub async fn list_events(
    state: State<'_, AppState>,
    filter: EventFilterInput,
    page: u32,
    size: u32,
) -> Result<EventPageDto, CommandError> {
    event_page(&state.store().await?, filter, page, size).await
}

#[tauri::command]
#[specta::specta]
pub async fn get_event(state: State<'_, AppState>, seq: u32) -> Result<EventDto, CommandError> {
    event(&state.store().await?, u64::from(seq)).await
}

#[tauri::command]
#[specta::specta]
pub async fn verify_ledger(state: State<'_, AppState>) -> Result<VerificationDto, CommandError> {
    let result = verification(&state.store().await?, Utc::now()).await?;
    *state.last_verification.write().await = Some(result.clone());
    Ok(result)
}

pub fn trade_amount_text(quantity: &str, price: &str) -> Option<String> {
    let positive = |text: &str| {
        dto::plain_decimal(text.trim()).filter(|value| value.is_sign_positive() && !value.is_zero())
    };
    ledger_core::trade_amount(positive(quantity)?, positive(price)?).map(dto::decimal_text)
}

#[tauri::command]
#[specta::specta]
pub fn trade_amount(quantity: String, price: String) -> Option<String> {
    trade_amount_text(&quantity, &price)
}

#[tauri::command]
#[specta::specta]
pub async fn preview_event(
    state: State<'_, AppState>,
    draft: EventDraftInput,
) -> Result<PreviewDto, CommandError> {
    preview(&state.store().await?, &SystemClock, draft).await
}

#[tauri::command]
#[specta::specta]
pub async fn record_event(
    state: State<'_, AppState>,
    draft: EventDraftInput,
) -> Result<EventDto, CommandError> {
    let store = state.store().await?;
    record(
        &store,
        &SystemClock,
        &OsSaltSource,
        &state.last_verification,
        draft,
    )
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn preview_reversal(
    state: State<'_, AppState>,
    seq: u32,
    note: String,
) -> Result<PreviewDto, CommandError> {
    reversal_preview(&state.store().await?, &SystemClock, u64::from(seq), note).await
}

#[tauri::command]
#[specta::specta]
pub async fn reverse_event(
    state: State<'_, AppState>,
    seq: u32,
    note: String,
    source: String,
) -> Result<EventDto, CommandError> {
    let store = state.store().await?;
    reverse(
        &store,
        &SystemClock,
        &OsSaltSource,
        &state.last_verification,
        u64::from(seq),
        note,
        source,
    )
    .await
}

#[cfg(test)]
mod tests;
