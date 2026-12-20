use std::{
    path::{Path, PathBuf},
    time::Duration,
};

use adapter_postgres::PostgresLedgerStore;
use adapter_secrets::{CredentialStore, ExposeSecret, SecretString};
use chrono::{DateTime, Utc};
use ledger_app::{
    AppError, CachedLedgerStore, Clock, DatabaseClass, LedgerReader, LedgerStore, OsSaltSource,
    SaltSource, SystemClock,
};
use serde::Serialize;
use sqlx::postgres::{PgConnectOptions, PgPool, PgPoolOptions};
use tauri::{State, async_runtime::RwLock};

use crate::{
    ai::{self, AiServices},
    anchor::AnchorServices,
    backups::BackupServices,
    demo,
    dto::{
        self, EventDraftInput, EventDto, EventFilterInput, EventPageDto, HealthDto, PreviewDto,
        SummaryDto, VerificationDto, VerificationStatus,
    },
    error::{CommandError, CommandErrorKind},
    market::MarketServices,
    news::NewsServices,
    proposals::ImportServices,
    reconcile::ReconcileServices,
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

pub(crate) fn has_text(password: &SecretString) -> bool {
    !password.expose_secret().is_empty()
}

pub(crate) async fn open_pool(options: PgConnectOptions) -> Result<PgPool, CommandError> {
    PgPoolOptions::new()
        .acquire_timeout(ACQUIRE_TIMEOUT)
        .connect_with(options)
        .await
        .map_err(|error| settings::connection_failure(&error))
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

#[derive(Clone)]
struct ActiveStore {
    store: CachedLedgerStore<PostgresLedgerStore>,
    demo: bool,
    database_class: DatabaseClass,
}

pub struct AppState {
    config_dir: PathBuf,
    pub(crate) credentials: CredentialStore,
    store: RwLock<Option<ActiveStore>>,
    last_verification: VerificationCache,
    pub(crate) market: MarketServices,
    pub(crate) news: NewsServices,
    pub(crate) backup: BackupServices,
    pub(crate) ai: AiServices,
    pub(crate) imports: ImportServices,
    pub(crate) reconcile: ReconcileServices,
    pub(crate) anchor: AnchorServices,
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
            ai: AiServices::new(),
            imports: ImportServices::new(),
            reconcile: ReconcileServices::new(),
            anchor: AnchorServices::new(),
        }
    }

    async fn connect(&self) -> Result<ActiveStore, CommandError> {
        let settings = settings::load(&self.config_dir)?;
        if demo::enabled(&self.config_dir)? {
            let store = demo::connect(&settings, &self.credentials).await?;
            let verified = demo::is_demo_database(&store).await;
            return Ok(ActiveStore {
                store: CachedLedgerStore::new(store),
                demo: true,
                database_class: ai::database_class(true, verified),
            });
        }
        let password = self.credentials.read_password()?.ok_or_else(|| {
            CommandError::new(
                CommandErrorKind::NotConfigured,
                "database password is not set",
            )
        })?;
        let options = settings::connect_options(&settings, &password)?;
        let store = PostgresLedgerStore::from_pool(open_pool(options).await?);
        store.ensure_schema_current().await?;
        Ok(ActiveStore {
            store: CachedLedgerStore::new(store),
            demo: false,
            database_class: ai::database_class(false, false),
        })
    }

    pub(crate) fn config_dir(&self) -> &Path {
        &self.config_dir
    }

    pub(crate) async fn reset_connection(&self) {
        *self.store.write().await = None;
        *self.last_verification.write().await = None;
        self.market.forget_refresh().await;
        self.anchor.forget().await;
    }

    async fn active_store(&self) -> Result<ActiveStore, CommandError> {
        if let Some(active) = self.store.read().await.as_ref() {
            return Ok(active.clone());
        }
        let mut slot = self.store.write().await;
        if let Some(active) = slot.as_ref() {
            return Ok(active.clone());
        }
        let active = self.connect().await?;
        *slot = Some(active.clone());
        Ok(active)
    }

    pub(crate) async fn store(
        &self,
    ) -> Result<CachedLedgerStore<PostgresLedgerStore>, CommandError> {
        Ok(self.active_store().await?.store)
    }

    pub(crate) async fn classified_store(
        &self,
    ) -> Result<(CachedLedgerStore<PostgresLedgerStore>, DatabaseClass), CommandError> {
        let active = self.active_store().await?;
        Ok((active.store, active.database_class))
    }

    pub(crate) async fn active_database_class(&self) -> DatabaseClass {
        self.active_store()
            .await
            .map_or(DatabaseClass::Real, |active| active.database_class)
    }

    pub(crate) async fn forget_after_tampering<S: LedgerStore, T>(
        &self,
        store: &CachedLedgerStore<S>,
        result: Result<T, CommandError>,
    ) -> Result<T, CommandError> {
        forget_cache_after_tampering(store, &self.last_verification, result).await
    }

    pub(crate) async fn forget_verification_after<T>(&self, written: &Result<T, AppError>) {
        forget_verification_after_write(written, &self.last_verification).await;
    }

    pub(crate) async fn demo_store(&self) -> Result<PostgresLedgerStore, CommandError> {
        let active = self.active_store().await?;
        if !active.demo {
            return Err(CommandError::new(
                CommandErrorKind::InvalidSettings,
                "demo mode is off",
            ));
        }
        Ok(active.store.inner().clone())
    }

    pub(crate) async fn real_store(&self) -> Result<PostgresLedgerStore, CommandError> {
        let active = self.active_store().await?;
        if active.demo {
            return Err(demo::demo_mode_error());
        }
        Ok(active.store.inner().clone())
    }

    pub(crate) async fn probe(&self) -> Result<HealthDto, CommandError> {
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
            let new_seq = store
                .head()
                .await
                .ok()
                .and_then(|head| head.map_or(Some(1), |head| head.seq.checked_add(1)));
            Err(CommandError {
                new_seq,
                ..CommandError::from(error)
            })
        }
        other => other.map_err(CommandError::from),
    }
}

pub async fn verify_through_cache<S: LedgerStore>(
    store: &CachedLedgerStore<S>,
    verified: &VerificationCache,
    checked_at: DateTime<Utc>,
) -> Result<VerificationDto, CommandError> {
    let result = verification(store, checked_at).await?;
    if result.status == VerificationStatus::Tampered {
        store.clear().await;
    }
    *verified.write().await = Some(result.clone());
    Ok(result)
}

async fn forget_cache_after_tampering<S: LedgerStore, T>(
    store: &CachedLedgerStore<S>,
    verified: &VerificationCache,
    result: Result<T, CommandError>,
) -> Result<T, CommandError> {
    if matches!(&result, Err(error) if error.kind == CommandErrorKind::Tampered) {
        store.clear().await;
        *verified.write().await = None;
    }
    result
}

async fn forget_verification_after_write<T>(
    written: &Result<T, AppError>,
    verified: &VerificationCache,
) {
    if matches!(written, Ok(_) | Err(AppError::Tampered { .. })) {
        *verified.write().await = None;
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
    forget_verification_after_write(&recorded, verified).await;
    let stored = with_new_seq(store, recorded).await?;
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
    forget_verification_after_write(&reversed, verified).await;
    let stored = with_new_seq(store, reversed).await?;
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
    demo::ensure_not_demo(&state.config_dir)?;
    let password = password.map(SecretString::from);
    apply_connection_settings(&state.config_dir, &state.credentials, &settings, password)?;
    state.reset_connection().await;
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
    let store = state.store().await?;
    verify_through_cache(&store, &state.last_verification, Utc::now()).await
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
    let store = state.store().await?;
    let previewed = preview(&store, &SystemClock, draft).await;
    forget_cache_after_tampering(&store, &state.last_verification, previewed).await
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
    let store = state.store().await?;
    let previewed = reversal_preview(&store, &SystemClock, u64::from(seq), note).await;
    forget_cache_after_tampering(&store, &state.last_verification, previewed).await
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
