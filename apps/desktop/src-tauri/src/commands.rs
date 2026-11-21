use std::{
    path::{Path, PathBuf},
    time::Duration,
};

use adapter_postgres::PostgresLedgerStore;
use adapter_secrets::CredentialStore;
use chrono::{DateTime, Utc};
use ledger_app::{EventFilter, LedgerReader, LedgerStore, PageRequest, PageSize};
use serde::Serialize;
use sqlx::postgres::PgPoolOptions;
use tauri::{State, async_runtime::RwLock};

use crate::{
    dto::{self, EventDto, EventFilterInput, EventPageDto, HealthDto, SummaryDto, VerificationDto},
    error::{CommandError, CommandErrorKind},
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

pub trait Credentials {
    fn read_password(&self) -> Result<Option<String>, CommandError>;
    fn write_password(&self, password: &str) -> Result<(), CommandError>;
    fn delete_password(&self) -> Result<(), CommandError>;
}

impl Credentials for CredentialStore {
    fn read_password(&self) -> Result<Option<String>, CommandError> {
        Ok(self
            .read(PASSWORD_ACCOUNT)?
            .filter(|password| !password.is_empty()))
    }

    fn write_password(&self, password: &str) -> Result<(), CommandError> {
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
    password: Option<String>,
) -> Result<(), CommandError> {
    settings::validated_port(settings)?;
    let Some(password) = password.filter(|password| !password.is_empty()) else {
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
    last_verification: RwLock<Option<VerificationDto>>,
}

impl AppState {
    pub fn new(config_dir: PathBuf) -> Self {
        Self {
            config_dir,
            credentials: CredentialStore::new(CREDENTIAL_SERVICE),
            store: RwLock::new(None),
            last_verification: RwLock::new(None),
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
        store.migrate().await?;
        Ok(store)
    }

    async fn store(&self) -> Result<PostgresLedgerStore, CommandError> {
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
    store: &(impl LedgerStore + LedgerReader),
    checked_at: DateTime<Utc>,
) -> Result<VerificationDto, CommandError> {
    let verified = ledger_app::verify_history(store).await;
    let head = match verified {
        Ok(Some(_)) => {
            let newest_first = PageRequest {
                page: 1,
                size: PageSize::Ten,
            };
            ledger_app::list_events(store, &EventFilter::default(), newest_first)
                .await?
                .items
                .into_iter()
                .next()
        }
        _ => None,
    };
    dto::verification_dto(verified, head.as_ref(), checked_at)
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

#[cfg(test)]
mod tests {
    use std::{
        cell::{Cell, RefCell},
        str::FromStr,
    };

    use ledger_app::{
        AppError, Clock, EventDraft, InMemoryLedgerStore, SaltSource, StoredEvent, record_event,
    };
    use ledger_core::EventType;
    use rust_decimal::Decimal;
    use tauri::async_runtime::block_on;

    use super::*;
    use crate::dto::VerificationStatus;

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
        fn read_password(&self) -> Result<Option<String>, CommandError> {
            self.reads.set(self.reads.get() + 1);
            Ok(self.stored.borrow().clone())
        }

        fn write_password(&self, password: &str) -> Result<(), CommandError> {
            self.writes.set(self.writes.get() + 1);
            *self.stored.borrow_mut() = Some(password.to_owned());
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
            for password in [None, Some(String::new())] {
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
}
