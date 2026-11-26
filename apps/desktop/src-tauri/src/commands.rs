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
    dto::{
        self, EventDraftInput, EventDto, EventFilterInput, EventPageDto, HealthDto, PreviewDto,
        SummaryDto, VerificationDto,
    },
    error::{CommandError, CommandErrorKind},
    market::MarketServices,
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
    credentials: CredentialStore,
    store: RwLock<Option<PostgresLedgerStore>>,
    last_verification: VerificationCache,
    pub(crate) market: MarketServices,
}

impl AppState {
    pub fn new(config_dir: PathBuf) -> Self {
        Self {
            config_dir,
            credentials: CredentialStore::new(CREDENTIAL_SERVICE),
            store: RwLock::new(None),
            last_verification: RwLock::new(None),
            market: MarketServices::public(),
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
mod tests {
    use std::{
        cell::{Cell, RefCell},
        str::FromStr,
    };

    use adapter_secrets::SecretError;
    use ledger_app::{
        AppError, Clock, EventDraft, InMemoryLedgerStore, SaltSource, StoredEvent, record_event,
    };
    use ledger_core::EventType;
    use rust_decimal::Decimal;
    use tauri::async_runtime::block_on;

    use super::*;
    use crate::{
        dto::{PositionDeltaDto, SummaryDeltaDto, VerificationStatus},
        error::RejectionReason,
    };

    struct FixedClock;

    impl Clock for FixedClock {
        fn now(&self) -> DateTime<Utc> {
            at("2026-02-01T00:00:00Z")
        }
    }

    struct FixedSalt;

    impl SaltSource for FixedSalt {
        fn next_salt(&self) -> Result<[u8; 32], AppError> {
            Ok([7; 32])
        }
    }

    fn at(text: &str) -> DateTime<Utc> {
        DateTime::parse_from_rfc3339(text)
            .unwrap()
            .with_timezone(&Utc)
    }

    fn decimal(text: &str) -> Decimal {
        Decimal::from_str(text).unwrap()
    }

    fn draft(
        event_type: EventType,
        asset: Option<&str>,
        quantity: Option<&str>,
        price: Option<&str>,
        amount: &str,
        day: u32,
    ) -> EventDraft {
        EventDraft {
            event_type,
            asset: asset.map(str::to_owned),
            quantity: quantity.map(decimal),
            price_usd: price.map(decimal),
            amount_usd: decimal(amount),
            fee_usd: Decimal::ZERO,
            note: None,
            reverses_seq: None,
            occurred_at: at(&format!("2026-01-{day:02}T10:00:00Z")),
            source: "test".into(),
        }
    }

    async fn sample_store() -> InMemoryLedgerStore {
        let store = InMemoryLedgerStore::default();
        for event_draft in [
            draft(EventType::Deposit, None, None, None, "1000", 1),
            draft(
                EventType::Buy,
                Some("ETH"),
                Some("0.5"),
                Some("1200"),
                "600",
                2,
            ),
            draft(
                EventType::Buy,
                Some("BTC"),
                Some("0.001"),
                Some("100000"),
                "100",
                3,
            ),
        ] {
            record_event(&store, &FixedClock, &FixedSalt, event_draft)
                .await
                .unwrap();
        }
        store
    }

    #[test]
    fn summary_over_in_memory_store_uses_string_decimals() {
        block_on(async {
            let store = sample_store().await;
            let dto = summary(&store).await.unwrap();
            assert_eq!(dto.cash, "300");
            assert_eq!(dto.capital, "1000");
            assert_eq!(dto.realized_pnl, "0");
            assert_eq!(dto.event_count, 3);
            assert_eq!(dto.head_seq, Some(3));
            let head = store.load_all().await.unwrap().pop().unwrap();
            assert_eq!(dto.head_chain_hash, Some(dto::hash_hex(&head.chain_hash)));
            let btc = dto.positions.iter().find(|p| p.asset == "BTC").unwrap();
            assert_eq!(btc.quantity, "0.001");
            assert_eq!(btc.cost, "100");
            assert_eq!(btc.average_cost.as_deref(), Some("100000"));
        });
    }

    #[test]
    fn empty_store_summary_has_no_head() {
        block_on(async {
            let dto = summary(&InMemoryLedgerStore::default()).await.unwrap();
            assert_eq!(dto.event_count, 0);
            assert_eq!((dto.head_seq, dto.head_chain_hash), (None, None));
            assert!(dto.positions.is_empty());
        });
    }

    #[test]
    fn list_over_in_memory_store_filters_and_pages_newest_first() {
        block_on(async {
            let store = sample_store().await;
            let all = event_page(&store, EventFilterInput::default(), 1, 10)
                .await
                .unwrap();
            assert_eq!(all.total, 3);
            assert_eq!((all.page, all.size), (1, 10));
            let seqs: Vec<u64> = all.items.iter().map(|item| item.seq).collect();
            assert_eq!(seqs, vec![3, 2, 1]);

            let buys = event_page(
                &store,
                EventFilterInput {
                    event_types: vec!["BUY".into()],
                    asset: Some("eth".into()),
                    ..Default::default()
                },
                1,
                25,
            )
            .await
            .unwrap();
            assert_eq!(buys.total, 1);
            assert_eq!(buys.items[0].event_type, "BUY");
            assert_eq!(buys.items[0].quantity.as_deref(), Some("0.5"));

            let invalid = event_page(&store, EventFilterInput::default(), 1, 7).await;
            assert_eq!(invalid.unwrap_err().kind, CommandErrorKind::InvalidQuery);
        });
    }

    #[test]
    fn event_detail_maps_found_and_missing() {
        block_on(async {
            let store = sample_store().await;
            assert_eq!(
                event(&store, 2).await.unwrap().asset.as_deref(),
                Some("ETH")
            );
            assert_eq!(
                event(&store, 99).await.unwrap_err().kind,
                CommandErrorKind::NotFound
            );
        });
    }

    #[derive(Default)]
    struct FakeCredentials {
        reads: Cell<u32>,
        writes: Cell<u32>,
        stored: RefCell<Option<String>>,
    }

    impl FakeCredentials {
        fn holding(password: &str) -> Self {
            Self {
                stored: RefCell::new(Some(password.to_owned())),
                ..Self::default()
            }
        }
    }

    impl Credentials for FakeCredentials {
        fn read_password(&self) -> Result<Option<SecretString>, CommandError> {
            self.reads.set(self.reads.get() + 1);
            Ok(self.stored.borrow().clone().map(SecretString::from))
        }

        fn write_password(&self, password: &SecretString) -> Result<(), CommandError> {
            self.writes.set(self.writes.get() + 1);
            *self.stored.borrow_mut() = Some(password.expose_secret().to_owned());
            Ok(())
        }

        fn delete_password(&self) -> Result<(), CommandError> {
            *self.stored.borrow_mut() = None;
            Ok(())
        }
    }

    fn config_dir_with(name: &str, saved: Option<&ConnectionSettingsInput>) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "zenith-desktop-commands-{}-{name}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        if let Some(saved) = saved {
            settings::save(&dir, saved).unwrap();
        }
        dir
    }

    fn target(host: &str) -> ConnectionSettingsInput {
        ConnectionSettingsInput {
            host: host.into(),
            port: 6543,
            database: "made_up".into(),
            user: "reader".into(),
            allow_remote: true,
        }
    }

    #[test]
    fn changed_target_without_password_is_rejected_without_reading_the_credential() {
        let stored = target("10.0.0.5");
        for (name, changed) in [
            ("host", target("10.0.0.6")),
            (
                "port",
                ConnectionSettingsInput {
                    port: 6544,
                    ..stored.clone()
                },
            ),
            (
                "user",
                ConnectionSettingsInput {
                    user: "other".into(),
                    ..stored.clone()
                },
            ),
            (
                "database",
                ConnectionSettingsInput {
                    database: "other".into(),
                    ..stored.clone()
                },
            ),
        ] {
            for password in [None, Some(SecretString::from(String::new()))] {
                let dir = config_dir_with(name, Some(&stored));
                let credentials = FakeCredentials::default();
                let error =
                    apply_connection_settings(&dir, &credentials, &changed, password).unwrap_err();
                assert_eq!(error.kind, CommandErrorKind::InvalidSettings);
                assert_eq!(
                    error.message,
                    "password required when connection target changes"
                );
                assert_eq!(credentials.reads.get(), 0);
                assert_eq!(credentials.writes.get(), 0);
                assert_eq!(settings::saved(&dir), Some(stored.clone()));
                let _ = std::fs::remove_dir_all(&dir);
            }
        }
    }

    #[test]
    fn missing_or_unreadable_config_counts_as_a_changed_target() {
        let dir = config_dir_with("missing", None);
        let credentials = FakeCredentials::default();
        let error =
            apply_connection_settings(&dir, &credentials, &target("10.0.0.5"), None).unwrap_err();
        assert_eq!(error.kind, CommandErrorKind::InvalidSettings);
        assert!(!dir.exists());

        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("config.json"), b"{").unwrap();
        let error =
            apply_connection_settings(&dir, &credentials, &target("10.0.0.5"), None).unwrap_err();
        assert_eq!(error.kind, CommandErrorKind::InvalidSettings);
        assert_eq!(credentials.reads.get(), 0);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn same_target_without_password_keeps_the_stored_credential() {
        let stored = target("10.0.0.5");
        let dir = config_dir_with("same", Some(&stored));
        let credentials = FakeCredentials::default();
        apply_connection_settings(&dir, &credentials, &stored, None).unwrap();
        assert_eq!(credentials.reads.get(), 0);
        assert_eq!(credentials.writes.get(), 0);
        assert_eq!(settings::saved(&dir), Some(stored));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn changed_target_with_a_new_password_saves_both() {
        let dir = config_dir_with("new-password", Some(&target("10.0.0.5")));
        let credentials = FakeCredentials::default();
        let changed = target("10.0.0.6");
        apply_connection_settings(&dir, &credentials, &changed, Some("made-up-new".into()))
            .unwrap();
        assert_eq!(credentials.stored.borrow().as_deref(), Some("made-up-new"));
        assert_eq!(settings::saved(&dir), Some(changed));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn allow_remote_change_requires_the_password() {
        let stored = ConnectionSettingsInput::default();
        let dir = config_dir_with("allow-remote", Some(&stored));
        let credentials = FakeCredentials::default();
        let changed = ConnectionSettingsInput {
            allow_remote: true,
            ..stored.clone()
        };
        let error = apply_connection_settings(&dir, &credentials, &changed, None).unwrap_err();
        assert_eq!(
            error.message,
            "password required when connection target changes"
        );
        assert_eq!(settings::saved(&dir), Some(stored));
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn config_dir_that_cannot_be_written(name: &str) -> PathBuf {
        let dir = config_dir_with(name, None);
        std::fs::create_dir_all(dir.join("config.json")).unwrap();
        dir
    }

    fn assert_config_untouched(dir: &Path) {
        assert!(dir.join("config.json").is_dir());
        assert_eq!(std::fs::read_dir(dir).unwrap().count(), 1);
    }

    #[test]
    fn failed_config_write_restores_the_previous_password() {
        let dir = config_dir_that_cannot_be_written("rollback-restore");
        let credentials = FakeCredentials::holding("made-up-old");
        let error = apply_connection_settings(
            &dir,
            &credentials,
            &target("10.0.0.6"),
            Some("made-up-new".into()),
        )
        .unwrap_err();
        assert_eq!(error.kind, CommandErrorKind::Internal);
        assert_eq!(credentials.writes.get(), 2);
        assert_eq!(credentials.stored.borrow().as_deref(), Some("made-up-old"));
        assert_config_untouched(&dir);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn failed_config_write_deletes_a_password_that_did_not_exist() {
        let dir = config_dir_that_cannot_be_written("rollback-delete");
        let credentials = FakeCredentials::default();
        let error = apply_connection_settings(
            &dir,
            &credentials,
            &target("10.0.0.6"),
            Some("made-up-new".into()),
        )
        .unwrap_err();
        assert_eq!(error.kind, CommandErrorKind::Internal);
        assert_eq!(credentials.writes.get(), 1);
        assert_eq!(*credentials.stored.borrow(), None);
        assert_config_untouched(&dir);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn invalid_settings_are_rejected_before_anything_is_written() {
        let dir = config_dir_with("invalid", None);
        let credentials = FakeCredentials::default();
        let error = apply_connection_settings(
            &dir,
            &credentials,
            &target("evil host"),
            Some("made-up-new".into()),
        )
        .unwrap_err();
        assert_eq!(error.kind, CommandErrorKind::InvalidSettings);
        assert_eq!(credentials.writes.get(), 0);
        assert!(!dir.exists());
    }

    #[test]
    fn verification_over_in_memory_store_reports_ok_then_tampered() {
        block_on(async {
            let store = sample_store().await;
            let ok = verification(&store, at("2026-02-02T00:00:00Z"))
                .await
                .unwrap();
            assert_eq!(ok.status, VerificationStatus::Ok);
            assert_eq!(ok.head_seq, Some(3));

            let mut forged: StoredEvent = store.load_all().await.unwrap().pop().unwrap();
            forged.event.seq = 4;
            store.append_with(move |_| Ok(forged)).await.unwrap();
            let tampered = verification(&store, at("2026-02-02T00:00:00Z"))
                .await
                .unwrap();
            assert_eq!(tampered.status, VerificationStatus::Tampered);
            assert_eq!(tampered.tampered_seq, Some(4));
            assert_eq!(tampered.head_seq, None);
        });
    }

    fn input(
        event_type: &str,
        asset: Option<&str>,
        quantity: Option<&str>,
        price: Option<&str>,
        amount: &str,
    ) -> EventDraftInput {
        EventDraftInput {
            event_type: event_type.into(),
            asset: asset.map(str::to_owned),
            quantity: quantity.map(str::to_owned),
            price_usd: price.map(str::to_owned),
            amount_usd: amount.into(),
            fee_usd: "0".into(),
            note: None,
            occurred_at: "2026-01-04T10:00:00Z".into(),
            source: "manual".into(),
        }
    }

    fn empty_cache() -> VerificationCache {
        RwLock::new(None)
    }

    async fn record_input(
        store: &InMemoryLedgerStore,
        draft: EventDraftInput,
    ) -> Result<EventDto, CommandError> {
        record(store, &FixedClock, &FixedSalt, &empty_cache(), draft).await
    }

    async fn reverse_with(
        store: &InMemoryLedgerStore,
        seq: u64,
        source: &str,
    ) -> Result<EventDto, CommandError> {
        reverse(
            store,
            &FixedClock,
            &FixedSalt,
            &empty_cache(),
            seq,
            "made-up mistake".into(),
            source.into(),
        )
        .await
    }

    fn assert_rejected<T: std::fmt::Debug>(
        result: Result<T, CommandError>,
        reason: RejectionReason,
        seq: u64,
        new_seq: u64,
    ) {
        let error = result.unwrap_err();
        assert_eq!(error.kind, CommandErrorKind::Rejected);
        assert_eq!(error.reason, Some(reason));
        assert_eq!(error.seq, Some(seq));
        assert_eq!(error.new_seq, Some(new_seq));
    }

    #[test]
    fn preview_matches_the_summary_after_record() {
        block_on(async {
            let store = sample_store().await;
            let before = summary(&store).await.unwrap();
            let draft = input("BUY", Some("SOL"), Some("2"), Some("50"), "100");
            let previewed = preview(&store, &FixedClock, draft.clone()).await.unwrap();
            assert_eq!(previewed.before, before);
            assert_eq!(store.load_all().await.unwrap().len(), 3);

            let stored = record_input(&store, draft).await.unwrap();
            let after = summary(&store).await.unwrap();
            assert_eq!(stored.seq, 4);
            assert_eq!(previewed.after.head_seq, None);
            assert_eq!(previewed.after.head_chain_hash, None);
            assert_eq!(after.head_seq, Some(4));
            assert_eq!(
                previewed.delta,
                SummaryDeltaDto {
                    cash: "-100".into(),
                    capital: "0".into(),
                    realized_pnl: "0".into(),
                    positions: vec![PositionDeltaDto {
                        asset: "SOL".into(),
                        quantity: "2".into(),
                        cost: "100".into(),
                    }],
                }
            );
            assert_eq!(
                previewed,
                PreviewDto {
                    before,
                    after: SummaryDto {
                        head_seq: None,
                        head_chain_hash: None,
                        ..after
                    },
                    delta: previewed.delta.clone(),
                }
            );
        });
    }

    #[test]
    fn rule_rejections_carry_their_reason_and_the_failing_seq() {
        block_on(async {
            let store = sample_store().await;
            for (draft, reason) in [
                (
                    input("WITHDRAW", None, None, None, "400"),
                    RejectionReason::NegativeCash,
                ),
                (
                    input("SELL", Some("ETH"), Some("1"), Some("1000"), "1000"),
                    RejectionReason::InsufficientQuantity,
                ),
                (
                    input("DEPOSIT", Some("ETH"), None, None, "10"),
                    RejectionReason::InvalidEvent,
                ),
            ] {
                assert_rejected(
                    preview(&store, &FixedClock, draft.clone()).await,
                    reason,
                    4,
                    4,
                );
                assert_rejected(record_input(&store, draft).await, reason, 4, 4);
            }
            assert_rejected(
                reverse_with(&store, 99, "manual").await,
                RejectionReason::TargetNotFound,
                4,
                4,
            );
            assert_rejected(
                reversal_preview(&store, &FixedClock, 1, "made-up".into()).await,
                RejectionReason::NegativeCash,
                2,
                4,
            );
            assert_rejected(
                reverse_with(&store, 1, "manual").await,
                RejectionReason::NegativeCash,
                2,
                4,
            );
            assert_eq!(store.load_all().await.unwrap().len(), 3);

            reverse_with(&store, 3, "manual").await.unwrap();
            assert_rejected(
                reverse_with(&store, 3, "manual").await,
                RejectionReason::AlreadyReversed,
                5,
                5,
            );
            assert_rejected(
                reverse_with(&store, 4, "manual").await,
                RejectionReason::CannotReverseReversal,
                5,
                5,
            );
        });
    }

    #[test]
    fn unhashable_amount_is_a_format_rejection() {
        block_on(async {
            let store = InMemoryLedgerStore::default();
            let draft = input("DEPOSIT", None, None, None, "79228162514264337593543950335");
            let previewed = preview(&store, &FixedClock, draft.clone())
                .await
                .map(|_| ());
            let recorded = record_input(&store, draft).await.map(|_| ());
            for result in [previewed, recorded] {
                let error = result.unwrap_err();
                assert_eq!(error.kind, CommandErrorKind::Rejected);
                assert_eq!(error.reason, Some(RejectionReason::InvalidFormat));
                assert_eq!(error.seq, None);
                assert_eq!(error.new_seq, Some(1));
            }
            assert!(store.load_all().await.unwrap().is_empty());
        });
    }

    #[test]
    fn sources_outside_the_allow_list_store_nothing() {
        block_on(async {
            let store = sample_store().await;
            for source in ["test", "MANUAL", ""] {
                let draft = EventDraftInput {
                    source: source.into(),
                    ..input("DEPOSIT", None, None, None, "10")
                };
                let recorded = record_input(&store, draft).await.unwrap_err();
                let reversed = reverse_with(&store, 3, source).await.unwrap_err();
                for error in [recorded, reversed] {
                    assert_eq!(error.kind, CommandErrorKind::InvalidQuery);
                    assert_eq!(error.new_seq, None);
                }
            }
            assert_eq!(store.load_all().await.unwrap().len(), 3);
            for source in ["manual", "bybit", "legacy"] {
                let draft = EventDraftInput {
                    source: source.into(),
                    ..input("DEPOSIT", None, None, None, "10")
                };
                assert_eq!(
                    record_input(&store, draft).await.unwrap().source.as_deref(),
                    Some(source)
                );
            }
        });
    }

    #[test]
    fn recorded_event_keeps_decimal_strings_and_utc_time() {
        block_on(async {
            let store = sample_store().await;
            let stored = record_input(
                &store,
                EventDraftInput {
                    occurred_at: "2026-01-05T07:00:00+07:00".into(),
                    note: Some("  made up  ".into()),
                    ..input("BUY", Some("SOL"), Some("0.1"), Some("0.3"), "0.03")
                },
            )
            .await
            .unwrap();
            assert_eq!(stored.quantity.as_deref(), Some("0.1"));
            assert_eq!(stored.price_usd.as_deref(), Some("0.3"));
            assert_eq!(stored.amount_usd, "0.03");
            assert_eq!(stored.note.as_deref(), Some("made up"));
            assert_eq!(
                stored.occurred_at.as_deref(),
                Some("2026-01-05T00:00:00.000000Z")
            );
            assert_eq!(summary(&store).await.unwrap().cash, "299.97");
        });
    }

    #[test]
    fn reversal_note_over_the_limit_is_rejected_before_the_store() {
        block_on(async {
            let store = sample_store().await;
            let long = "x".repeat(dto::MAX_NOTE_CHARS + 1);
            let error = reversal_preview(&store, &FixedClock, 3, long.clone())
                .await
                .unwrap_err();
            assert_eq!(error.kind, CommandErrorKind::InvalidQuery);
            let error = reverse(
                &store,
                &FixedClock,
                &FixedSalt,
                &empty_cache(),
                3,
                long,
                "manual".into(),
            )
            .await
            .unwrap_err();
            assert_eq!(error.message, "note must be at most 500 characters");
            assert_eq!(store.load_all().await.unwrap().len(), 3);
        });
    }

    #[test]
    fn reverse_event_stores_a_zero_amount_reversal() {
        block_on(async {
            let store = sample_store().await;
            let previewed = reversal_preview(&store, &FixedClock, 3, "made-up".into())
                .await
                .unwrap();
            assert_eq!(previewed.after.cash, "400");
            assert_eq!(previewed.delta.cash, "100");
            assert_eq!(
                previewed.delta.positions,
                vec![PositionDeltaDto {
                    asset: "BTC".into(),
                    quantity: "-0.001".into(),
                    cost: "-100".into(),
                }]
            );
            let stored = reverse_with(&store, 3, "manual").await.unwrap();
            assert_eq!(stored.seq, 4);
            assert_eq!(stored.event_type, "REVERSAL");
            assert_eq!(stored.amount_usd, "0");
            assert_eq!(stored.fee_usd, "0");
            assert_eq!(stored.reverses_seq, Some(3));
            assert_eq!(stored.note.as_deref(), Some("made-up mistake"));
            assert_eq!(
                stored.occurred_at.as_deref(),
                Some("2026-02-01T00:00:00.000000Z")
            );
            assert_eq!(summary(&store).await.unwrap().cash, "400");
            assert_eq!(event(&store, 3).await.unwrap().reversed_by, Some(4));
        });
    }

    #[test]
    fn successful_writes_clear_the_cached_verification() {
        block_on(async {
            let store = sample_store().await;
            let checked = verification(&store, at("2026-02-02T00:00:00Z"))
                .await
                .unwrap();
            let cache = RwLock::new(Some(checked.clone()));
            let rejected = input("WITHDRAW", None, None, None, "400");
            record(&store, &FixedClock, &FixedSalt, &cache, rejected)
                .await
                .unwrap_err();
            assert_eq!(*cache.read().await, Some(checked.clone()));

            let deposit = input("DEPOSIT", None, None, None, "10");
            record(&store, &FixedClock, &FixedSalt, &cache, deposit)
                .await
                .unwrap();
            assert_eq!(*cache.read().await, None);

            *cache.write().await = Some(checked);
            reverse(
                &store,
                &FixedClock,
                &FixedSalt,
                &cache,
                4,
                "made-up".into(),
                "manual".into(),
            )
            .await
            .unwrap();
            assert_eq!(*cache.read().await, None);
        });
    }

    #[test]
    fn password_never_appears_in_debug_output() {
        let credentials = FakeCredentials::holding("made-up-secret");
        let read = credentials.read_password().unwrap();
        assert!(!format!("{read:?}").contains("made-up-secret"));
        let incoming = Some(SecretString::from("made-up-incoming".to_owned()));
        assert!(!format!("{incoming:?}").contains("made-up-incoming"));
        assert_eq!(
            read.as_ref().map(ExposeSecret::expose_secret),
            Some("made-up-secret")
        );
    }

    struct FailingCredentials(String);

    impl FailingCredentials {
        fn failure(&self) -> CommandError {
            CommandError::from(SecretError::Store(self.0.clone()))
        }
    }

    impl Credentials for FailingCredentials {
        fn read_password(&self) -> Result<Option<SecretString>, CommandError> {
            Err(self.failure())
        }

        fn write_password(&self, _password: &SecretString) -> Result<(), CommandError> {
            Err(self.failure())
        }

        fn delete_password(&self) -> Result<(), CommandError> {
            Err(self.failure())
        }
    }

    #[test]
    fn password_never_appears_in_serialized_errors_or_settings() {
        let secret = "made-up-Zq7-distinctive-secret";
        let dir = config_dir_with("secret-leak", Some(&target("10.0.0.5")));
        let credential_failure = apply_connection_settings(
            &dir,
            &FailingCredentials(format!("keyring refused {secret}")),
            &target("10.0.0.6"),
            Some(SecretString::from(secret.to_owned())),
        )
        .unwrap_err();
        assert_eq!(credential_failure.kind, CommandErrorKind::Credential);
        let _ = std::fs::remove_dir_all(&dir);

        let password = FakeCredentials::holding(secret)
            .read_password()
            .unwrap()
            .unwrap();
        settings::connect_options(&target("10.0.0.5"), &password).unwrap();
        let mut errors = vec![credential_failure];
        for failure in [
            sqlx::Error::Configuration(format!("password={secret}").into()),
            sqlx::Error::Io(std::io::Error::other(secret)),
            sqlx::Error::Tls(secret.into()),
            sqlx::Error::Protocol(secret.into()),
        ] {
            let error = settings::connection_failure(&failure);
            assert_eq!(error.kind, CommandErrorKind::DbUnavailable);
            errors.push(error);
        }
        for error in errors {
            let json = serde_json::to_string(&error).unwrap();
            assert!(!json.contains(secret), "{json}");
            assert!(!json.contains("Zq7"), "{json}");
        }

        let dto = ConnectionSettingsDto {
            host: "127.0.0.1".into(),
            port: 5432,
            database: "made_up".into(),
            user: "reader".into(),
            allow_remote: false,
            has_password: true,
        };
        let json = serde_json::to_value(&dto).unwrap();
        let keys: Vec<&str> = json
            .as_object()
            .unwrap()
            .keys()
            .map(String::as_str)
            .collect();
        assert_eq!(
            keys,
            vec![
                "allow_remote",
                "database",
                "has_password",
                "host",
                "port",
                "user"
            ]
        );
    }

    async fn event_count(store: &InMemoryLedgerStore) -> usize {
        store.load_all().await.unwrap().len()
    }

    #[test]
    fn reversal_drafts_are_refused_by_record_and_preview() {
        block_on(async {
            let store = sample_store().await;
            let draft = EventDraftInput {
                note: Some("made-up".into()),
                ..input("REVERSAL", None, None, None, "0")
            };
            for error in [
                preview(&store, &FixedClock, draft.clone())
                    .await
                    .map(|_| ())
                    .unwrap_err(),
                record_input(&store, draft).await.map(|_| ()).unwrap_err(),
            ] {
                assert_eq!(error.kind, CommandErrorKind::InvalidQuery);
                assert_eq!(
                    error.message,
                    "event_type REVERSAL is recorded only through reverse_event"
                );
            }
            assert_eq!(event_count(&store).await, 3);
        });
    }

    #[test]
    fn occurred_at_outside_the_clock_window_stores_nothing() {
        block_on(async {
            let store = sample_store().await;
            let at = |occurred_at: &str| EventDraftInput {
                occurred_at: occurred_at.into(),
                ..input("DEPOSIT", None, None, None, "10")
            };
            for occurred_at in ["2009-01-02T23:59:59Z", "2026-02-02T00:00:01Z"] {
                for error in [
                    preview(&store, &FixedClock, at(occurred_at))
                        .await
                        .map(|_| ())
                        .unwrap_err(),
                    record_input(&store, at(occurred_at))
                        .await
                        .map(|_| ())
                        .unwrap_err(),
                ] {
                    assert_eq!(error.kind, CommandErrorKind::InvalidQuery);
                    assert_eq!(error.message, "occurred_at is out of range");
                    assert_eq!(error.new_seq, None);
                }
            }
            assert_eq!(event_count(&store).await, 3);
            let latest = at("2026-02-02T00:00:00Z");
            preview(&store, &FixedClock, latest.clone()).await.unwrap();
            record_input(&store, latest).await.unwrap();
            assert_eq!(event_count(&store).await, 4);
        });
    }

    #[test]
    fn a_stale_preview_does_not_let_a_record_spend_cash_twice() {
        block_on(async {
            let store = sample_store().await;
            let withdraw = input("WITHDRAW", None, None, None, "250");
            let previewed = preview(&store, &FixedClock, withdraw.clone())
                .await
                .unwrap();
            assert_eq!(previewed.after.cash, "50");

            record_input(&store, input("WITHDRAW", None, None, None, "100"))
                .await
                .unwrap();
            assert_rejected(
                record_input(&store, withdraw).await,
                RejectionReason::NegativeCash,
                5,
                5,
            );
            assert_eq!(event_count(&store).await, 4);
            assert_eq!(summary(&store).await.unwrap().cash, "200");
        });
    }

    #[test]
    fn reversal_preview_of_an_already_reversed_event_is_rejected() {
        block_on(async {
            let store = sample_store().await;
            reverse_with(&store, 3, "manual").await.unwrap();
            assert_rejected(
                reversal_preview(&store, &FixedClock, 3, "made-up again".into()).await,
                RejectionReason::AlreadyReversed,
                5,
                5,
            );
            assert_eq!(event_count(&store).await, 4);
        });
    }

    #[test]
    fn blank_reversal_note_is_rejected_before_the_store() {
        block_on(async {
            let store = sample_store().await;
            for blank in ["", "   ", "\n\t "] {
                let previewed = reversal_preview(&store, &FixedClock, 99, blank.into())
                    .await
                    .unwrap_err();
                let reversed = reverse(
                    &store,
                    &FixedClock,
                    &FixedSalt,
                    &empty_cache(),
                    99,
                    blank.into(),
                    "manual".into(),
                )
                .await
                .unwrap_err();
                for error in [previewed, reversed] {
                    assert_eq!(error.kind, CommandErrorKind::InvalidQuery);
                    assert_eq!(error.message, "note is required for a reversal");
                    assert_eq!((error.reason, error.new_seq), (None, None));
                }
            }
            assert_eq!(event_count(&store).await, 3);
        });
    }

    #[test]
    fn invalid_asset_or_note_stores_nothing() {
        block_on(async {
            let store = sample_store().await;
            for draft in [
                input("BUY", Some("B\u{200B}TC"), Some("1"), Some("10"), "10"),
                EventDraftInput {
                    note: Some("made\u{202E}up".into()),
                    ..input("DEPOSIT", None, None, None, "10")
                },
            ] {
                let error = record_input(&store, draft).await.unwrap_err();
                assert_eq!(error.kind, CommandErrorKind::InvalidQuery);
            }
            let error = reverse(
                &store,
                &FixedClock,
                &FixedSalt,
                &empty_cache(),
                3,
                "made\u{0}up".into(),
                "manual".into(),
            )
            .await
            .unwrap_err();
            assert_eq!(error.kind, CommandErrorKind::InvalidQuery);
            let listed = event_page(
                &store,
                EventFilterInput {
                    asset: Some("ВТС".into()),
                    ..Default::default()
                },
                1,
                10,
            )
            .await
            .unwrap_err();
            assert_eq!(listed.kind, CommandErrorKind::InvalidQuery);
            assert_eq!(event_count(&store).await, 3);
        });
    }
}
