use std::{fs, str::FromStr, sync::Mutex as StdMutex};

use backup::BackupError;
use chrono::{DateTime, Utc};
use ledger_app::{
    AppError, EventDraft, InMemoryLedgerStore, InMemorySettingsStore, SaltSource, Settings,
    record_event,
};
use ledger_core::EventType;
use rust_decimal::Decimal;
use tauri::async_runtime::block_on;

use super::*;

const PASSPHRASE: &str = "made-up-correct-horse";

struct FixedClock(DateTime<Utc>);

impl Clock for FixedClock {
    fn now(&self) -> DateTime<Utc> {
        self.0
    }
}

struct FixedSalt;

impl SaltSource for FixedSalt {
    fn next_salt(&self) -> Result<[u8; 32], AppError> {
        Ok([7; 32])
    }
}

#[derive(Default)]
struct MemoryPassphrases(StdMutex<Option<String>>);

impl MemoryPassphrases {
    fn holding(passphrase: &str) -> Self {
        Self(StdMutex::new(Some(passphrase.to_owned())))
    }

    fn stored(&self) -> Option<String> {
        self.0.lock().unwrap().clone()
    }
}

impl PassphraseStore for MemoryPassphrases {
    fn read_passphrase(&self) -> Result<Option<SecretString>, CommandError> {
        Ok(self.stored().map(SecretString::from))
    }

    fn write_passphrase(&self, passphrase: &SecretString) -> Result<(), CommandError> {
        *self.0.lock().unwrap() = Some(passphrase.expose_secret().to_owned());
        Ok(())
    }
}

struct BrokenPassphrases;

impl PassphraseStore for BrokenPassphrases {
    fn read_passphrase(&self) -> Result<Option<SecretString>, CommandError> {
        Ok(None)
    }

    fn write_passphrase(&self, _passphrase: &SecretString) -> Result<(), CommandError> {
        Err(CommandError::new(
            CommandErrorKind::Credential,
            "credential store failed",
        ))
    }
}

fn at(text: &str) -> DateTime<Utc> {
    DateTime::parse_from_rfc3339(text)
        .unwrap()
        .with_timezone(&Utc)
}

fn secret(text: &str) -> SecretString {
    SecretString::from(text.to_owned())
}

fn temp_folder(name: &str) -> PathBuf {
    let folder =
        std::env::temp_dir().join(format!("zenith-backup-test-{}-{name}", std::process::id()));
    let _ = fs::remove_dir_all(&folder);
    fs::create_dir_all(&folder).unwrap();
    folder
}

fn backup_files(folder: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(folder)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .filter(|name| name.ends_with(".zbk"))
        .collect();
    names.sort();
    names
}

async fn ledger() -> InMemoryLedgerStore {
    let store = InMemoryLedgerStore::default();
    let deposit = EventDraft {
        event_type: EventType::Deposit,
        asset: None,
        quantity: None,
        price_usd: None,
        amount_usd: Decimal::from_str("1000").unwrap(),
        fee_usd: Decimal::ZERO,
        note: None,
        reverses_seq: None,
        occurred_at: at("2026-01-02T10:00:00Z"),
        source: "manual".into(),
        to_asset: None,
        to_quantity: None,
    };
    record_event(
        &store,
        &FixedClock(at("2026-01-02T10:00:00Z")),
        &FixedSalt,
        deposit,
    )
    .await
    .unwrap();
    store
}

async fn settings_for(folder: Option<&Path>) -> InMemorySettingsStore {
    let store = InMemorySettingsStore::default();
    let settings = Settings {
        backup_target: folder.map(|folder| folder.to_str().unwrap().to_owned()),
        ..Settings::default()
    };
    store.save_settings(&settings).await.unwrap();
    store
}

#[test]
fn a_written_backup_opens_with_its_passphrase_and_rejects_another() {
    block_on(async {
        let folder = temp_folder("round-trip");
        let ledger = ledger().await;
        let settings = settings_for(Some(&folder)).await;
        let clock = FixedClock(at("2026-03-04T05:06:07Z"));
        write_backup_now(&ledger, &settings, &clock, &secret(PASSPHRASE), &folder)
            .await
            .unwrap();
        let files = backup_files(&folder);
        assert_eq!(files, vec!["zenith-backup-20260304T050607Z.zbk"]);
        let path = folder.join(&files[0]);

        let checked = check_file(&path, &secret(PASSPHRASE)).unwrap();
        assert_eq!(checked.file_name, files[0]);
        assert_eq!(checked.created_at, "2026-03-04T05:06:07.000000Z");
        assert_eq!(checked.event_count, 1);
        assert_eq!(checked.head_seq, Some(1));
        assert_eq!(checked.head_hash.map(|hash| hash.len()), Some(64));

        let wrong = check_file(&path, &secret("made-up-other-phrase")).unwrap_err();
        assert_eq!(wrong.kind, CommandErrorKind::Backup);
        assert_eq!(wrong.message, "wrong passphrase or damaged file");
        let _ = fs::remove_dir_all(&folder);
    });
}

#[test]
fn a_scheduled_backup_runs_only_when_configured_and_due() {
    block_on(async {
        let folder = temp_folder("scheduled");
        let ledger = ledger().await;
        let services = BackupServices::new();
        let clock = FixedClock(at("2026-03-04T05:06:07Z"));

        let unset = ensure_backup(
            &ledger,
            &settings_for(Some(&folder)).await,
            &MemoryPassphrases::default(),
            &services,
            &clock,
        )
        .await
        .unwrap();
        assert_eq!(unset.attention, Some(BackupAttention::NotConfigured));
        assert!(backup_files(&folder).is_empty());

        let settings = settings_for(Some(&folder)).await;
        let passphrases = MemoryPassphrases::holding(PASSPHRASE);
        let first = ensure_backup(&ledger, &settings, &passphrases, &services, &clock)
            .await
            .unwrap();
        assert_eq!(first.attention, None);
        assert_eq!(
            first.last_backup_at.as_deref(),
            Some("2026-03-04T05:06:07.000000Z")
        );
        assert_eq!(first.problem, None);

        let later = FixedClock(at("2026-03-04T23:00:00Z"));
        ensure_backup(&ledger, &settings, &passphrases, &services, &later)
            .await
            .unwrap();
        assert_eq!(backup_files(&folder).len(), 1);

        let next_day = FixedClock(at("2026-03-05T05:06:08Z"));
        let after_restart = BackupServices::new();
        ensure_backup(&ledger, &settings, &passphrases, &after_restart, &next_day)
            .await
            .unwrap();
        assert_eq!(backup_files(&folder).len(), 2);
        let _ = fs::remove_dir_all(&folder);
    });
}

#[test]
fn a_failed_backup_is_reported_until_the_next_success() {
    block_on(async {
        let folder = temp_folder("failure");
        let missing = folder.join("missing");
        let ledger = ledger().await;
        let passphrases = MemoryPassphrases::holding(PASSPHRASE);
        let services = BackupServices::new();
        let clock = FixedClock(at("2026-03-04T05:06:07Z"));

        let broken = settings_for(Some(&missing)).await;
        let failed = backup_on_demand(&ledger, &broken, &passphrases, &services, &clock)
            .await
            .unwrap_err();
        assert_eq!(failed.message, FOLDER_UNAVAILABLE);
        let status = backup_status(&broken, &passphrases, services.problem().await, clock.now())
            .await
            .unwrap();
        assert_eq!(status.attention, Some(BackupAttention::Failed));
        assert_eq!(
            status.problem.map(|problem| problem.error.message),
            Some(FOLDER_UNAVAILABLE.to_owned())
        );

        let working = settings_for(Some(&folder)).await;
        let recovered = backup_on_demand(&ledger, &working, &passphrases, &services, &clock)
            .await
            .unwrap();
        assert_eq!(recovered.attention, None);
        assert_eq!(recovered.problem, None);
        let _ = fs::remove_dir_all(&folder);
    });
}

#[test]
fn on_demand_backup_needs_a_folder_and_a_passphrase() {
    block_on(async {
        let ledger = ledger().await;
        let services = BackupServices::new();
        let clock = FixedClock(at("2026-03-04T05:06:07Z"));
        let no_folder = backup_on_demand(
            &ledger,
            &settings_for(None).await,
            &MemoryPassphrases::holding(PASSPHRASE),
            &services,
            &clock,
        )
        .await
        .unwrap_err();
        assert_eq!(no_folder.message, FOLDER_NOT_SET);

        let folder = temp_folder("no-passphrase");
        let no_passphrase = backup_on_demand(
            &ledger,
            &settings_for(Some(&folder)).await,
            &MemoryPassphrases::default(),
            &services,
            &clock,
        )
        .await
        .unwrap_err();
        assert_eq!(no_passphrase.message, PASSPHRASE_NOT_SET);
        assert_eq!(services.problem().await, None);
        let _ = fs::remove_dir_all(&folder);
    });
}

#[test]
fn a_new_passphrase_is_stored_only_after_its_first_backup_succeeds() {
    block_on(async {
        let folder = temp_folder("passphrase");
        let ledger = ledger().await;
        let settings = settings_for(Some(&folder)).await;
        let passphrases = MemoryPassphrases::holding("made-up-old-phrase");
        let clock = FixedClock(at("2026-03-04T05:06:07Z"));

        let short = replace_passphrase(&ledger, &settings, &passphrases, &clock, &secret("short"))
            .await
            .unwrap_err();
        assert_eq!(short.message, "passphrase is too short");
        assert_eq!(passphrases.stored().as_deref(), Some("made-up-old-phrase"));
        assert!(backup_files(&folder).is_empty());

        let unset_folder = replace_passphrase(
            &ledger,
            &settings_for(None).await,
            &passphrases,
            &clock,
            &secret(PASSPHRASE),
        )
        .await
        .unwrap_err();
        assert_eq!(unset_folder.message, FOLDER_NOT_SET);
        assert_eq!(passphrases.stored().as_deref(), Some("made-up-old-phrase"));

        replace_passphrase(
            &ledger,
            &settings,
            &passphrases,
            &clock,
            &secret(PASSPHRASE),
        )
        .await
        .unwrap();
        assert_eq!(passphrases.stored().as_deref(), Some(PASSPHRASE));
        let files = backup_files(&folder);
        assert_eq!(files.len(), 1);
        assert!(check_file(&folder.join(&files[0]), &secret(PASSPHRASE)).is_ok());
        let _ = fs::remove_dir_all(&folder);
    });
}

#[test]
fn a_passphrase_that_cannot_be_stored_leaves_no_backup_behind() {
    block_on(async {
        let folder = temp_folder("credential-failure");
        let ledger = ledger().await;
        let settings = settings_for(Some(&folder)).await;
        let clock = FixedClock(at("2026-03-04T05:06:07Z"));

        let failed = replace_passphrase(
            &ledger,
            &settings,
            &BrokenPassphrases,
            &clock,
            &secret(PASSPHRASE),
        )
        .await
        .unwrap_err();
        assert_eq!(failed.kind, CommandErrorKind::Credential);
        assert!(backup_files(&folder).is_empty());

        let too_long = replace_passphrase(
            &ledger,
            &settings,
            &MemoryPassphrases::default(),
            &clock,
            &secret(&"a".repeat(MAX_PASSPHRASE_BYTES + 1)),
        )
        .await
        .unwrap_err();
        assert_eq!(too_long.message, PASSPHRASE_TOO_LONG);
        assert!(backup_files(&folder).is_empty());
        let _ = fs::remove_dir_all(&folder);
    });
}

#[test]
fn a_future_dated_file_does_not_trigger_a_backup_on_every_check() {
    block_on(async {
        let folder = temp_folder("future-dated");
        fs::write(folder.join("zenith-backup-20991231T000000Z.zbk"), b"x").unwrap();
        let ledger = ledger().await;
        let settings = settings_for(Some(&folder)).await;
        let passphrases = MemoryPassphrases::holding(PASSPHRASE);
        let services = BackupServices::new();
        let clock = FixedClock(at("2026-03-04T05:06:07Z"));
        let later = FixedClock(at("2026-03-04T05:20:00Z"));

        ensure_backup(&ledger, &settings, &passphrases, &services, &clock)
            .await
            .unwrap();
        ensure_backup(&ledger, &settings, &passphrases, &services, &later)
            .await
            .unwrap();

        assert_eq!(backup_files(&folder).len(), 2);
        let _ = fs::remove_dir_all(&folder);
    });
}

#[test]
fn only_an_existing_absolute_folder_can_be_assigned() {
    block_on(async {
        let folder = temp_folder("assign");
        let settings = settings_for(None).await;
        let lock = Mutex::new(());
        for rejected in [Path::new("relative-folder"), &folder.join("missing")] {
            let error = assign_folder(&settings, &lock, rejected).await.unwrap_err();
            assert_eq!(error.message, FOLDER_UNAVAILABLE);
        }
        assign_folder(&settings, &lock, &folder).await.unwrap();
        assert_eq!(
            ledger_app::load_settings(&settings)
                .await
                .unwrap()
                .backup_target
                .as_deref(),
            folder.to_str()
        );
        let _ = fs::remove_dir_all(&folder);
    });
}

#[test]
fn attention_follows_configuration_failure_and_age() {
    let now = at("2026-03-10T12:00:00Z");
    let edge = at("2026-03-08T12:00:00Z");
    let stale = at("2026-03-08T11:59:59Z");
    assert_eq!(
        attention(false, true, Some(now), now),
        Some(BackupAttention::NotConfigured)
    );
    assert_eq!(
        attention(true, true, Some(now), now),
        Some(BackupAttention::Failed)
    );
    assert_eq!(attention(true, false, Some(edge), now), None);
    assert_eq!(
        attention(true, false, Some(stale), now),
        Some(BackupAttention::Overdue)
    );
    assert_eq!(
        attention(true, false, None, now),
        Some(BackupAttention::Overdue)
    );
}

#[test]
fn backup_errors_map_to_fixed_texts_without_details() {
    let cases = [
        (BackupError::BadMagic, CommandErrorKind::Backup),
        (BackupError::Decrypt, CommandErrorKind::Backup),
        (
            BackupError::Malformed("made-up secret".into()),
            CommandErrorKind::Backup,
        ),
        (
            BackupError::ChainBroken("made-up secret".into()),
            CommandErrorKind::Tampered,
        ),
        (
            BackupError::Source("made-up secret".into()),
            CommandErrorKind::DbUnavailable,
        ),
        (
            BackupError::Io("C:\\made-up secret".into()),
            CommandErrorKind::Backup,
        ),
    ];
    for (error, kind) in cases {
        let mapped = CommandError::from(error);
        assert_eq!(mapped.kind, kind);
        assert!(!mapped.message.contains("secret"));
    }
}
