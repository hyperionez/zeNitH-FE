use std::{
    collections::BTreeMap,
    fs,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::Duration,
};

use adapter_exchanges::BybitCredentials;
use adapter_secrets::{ExposeSecret, SecretString};
use chrono::{DateTime, Duration as ChronoDuration, TimeZone, Utc};
use ledger_app::{
    AccountScope, AppError, Clock, ExchangeApiKeyInfo, ExchangeClientError, ExchangeErrorKind,
    ExchangeFill, ExchangeFillStore, ExchangeId, ExchangeSource, ExchangeSyncBatch,
    ExchangeSyncCursor, FillKind, ImportErrorCode, ImportFailure, ImportRowError,
    ImportRowErrorCode, InMemoryReconciliationStore, IngestChannel, KEY_EXPIRES_SOON_DAYS,
    MAX_RECONCILE_LIMIT, ProposalSource, ProposalWarningCode, Sleeper, StatementCsvPreset,
    StatementImportReport, SyncProgress, SyncProgressSink, SyncStream, TradeSide,
    WalletBalanceSnapshot,
};
use rust_decimal::Decimal;
use serde_json::json;
use tauri::async_runtime::block_on;
use uuid::Uuid;

use super::{
    credentials::{
        self, BybitCredentialsStore, EXCHANGE_FILE, ExchangeFile, KeyMetadata,
        MAX_BYBIT_CREDENTIAL_CHARS, parse_credentials, store_verified_key,
    },
    dto::{
        AccountScopeDto, ExchangeIdDto, FindingKindDto, IngestChannelDto, ReconciliationQueryInput,
        StatementCsvPresetDto, StatementImportOutcomeDto, SyncProgressDto, SyncStreamDto,
        cursor_dtos, reconciliation_query,
    },
    *,
};
use crate::{
    error::{CommandError, CommandErrorKind, ExchangeErrorReason},
    proposals::dto::{ImportErrorCodeDto, ProposalSourceDto, ProposalWarningCodeDto},
};

const FAKE_KEY: &str = "fake-bybit-key-9012";
const FAKE_SECRET: &str = "fake-bybit-secret-3456";

fn fixed_time(year: i32, month: u32, day: u32, hour: u32) -> DateTime<Utc> {
    Utc.with_ymd_and_hms(year, month, day, hour, 0, 0).unwrap()
}

fn temp_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "zenith-reconcile-{name}-{}-{}",
        std::process::id(),
        Uuid::new_v4()
    ));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
}

fn enable_demo(dir: &Path) {
    fs::write(dir.join("demo.json"), br#"{"enabled":true}"#).unwrap();
}

struct FixedClock(DateTime<Utc>);

impl Clock for FixedClock {
    fn now(&self) -> DateTime<Utc> {
        self.0
    }
}

struct NoopSleeper;

impl Sleeper for NoopSleeper {
    async fn sleep(&self, _duration: Duration) {}
}

#[derive(Default)]
struct FakeKeys {
    stored: Mutex<Option<(String, String)>>,
    fail_write: bool,
    fail_delete: bool,
}

impl FakeKeys {
    fn with_credentials(key: &str, secret: &str) -> Self {
        Self {
            stored: Mutex::new(Some((key.to_owned(), secret.to_owned()))),
            fail_write: false,
            fail_delete: false,
        }
    }

    fn current(&self) -> Option<(String, String)> {
        self.stored.lock().unwrap().clone()
    }
}

impl BybitCredentialsStore for FakeKeys {
    fn read_bybit(&self) -> Result<Option<BybitCredentials>, CommandError> {
        Ok(self
            .stored
            .lock()
            .unwrap()
            .clone()
            .map(|(key, secret)| BybitCredentials {
                api_key: SecretString::from(key),
                api_secret: SecretString::from(secret),
            }))
    }

    fn write_bybit(&self, credentials: &BybitCredentials) -> Result<(), CommandError> {
        if self.fail_write {
            return Err(CommandError::new(
                CommandErrorKind::Credential,
                "credential store failed",
            ));
        }
        *self.stored.lock().unwrap() = Some((
            credentials.api_key.expose_secret().to_owned(),
            credentials.api_secret.expose_secret().to_owned(),
        ));
        Ok(())
    }

    fn delete_bybit(&self) -> Result<(), CommandError> {
        if self.fail_delete {
            return Err(CommandError::new(
                CommandErrorKind::Credential,
                "credential store failed",
            ));
        }
        *self.stored.lock().unwrap() = None;
        Ok(())
    }
}

#[derive(Clone)]
struct FakeSource {
    exchange: ExchangeId,
    verify_result: Result<ExchangeApiKeyInfo, ExchangeClientError>,
    fetch_error: Option<ExchangeClientError>,
    panic_on_fetch: bool,
    fills: Vec<ExchangeFill>,
    balances: Vec<WalletBalanceSnapshot>,
    emitted_progress: Vec<SyncProgress>,
}

impl FakeSource {
    fn valid(now: DateTime<Utc>) -> Self {
        Self {
            exchange: ExchangeId::Bybit,
            verify_result: Ok(ExchangeApiKeyInfo {
                exchange: ExchangeId::Bybit,
                read_only: true,
                is_unified_account: true,
                expires_at: Some(now + ChronoDuration::days(60)),
                expires_soon: false,
                has_ip_restriction: true,
            }),
            fetch_error: None,
            panic_on_fetch: false,
            fills: Vec::new(),
            balances: Vec::new(),
            emitted_progress: vec![
                SyncProgress {
                    stream: SyncStream::SpotExecutions,
                    slice_index: 1,
                    slice_total: 2,
                },
                SyncProgress {
                    stream: SyncStream::WalletBalances,
                    slice_index: 2,
                    slice_total: 2,
                },
            ],
        }
    }
}

impl ExchangeSource for FakeSource {
    fn exchange(&self) -> ExchangeId {
        self.exchange
    }

    async fn verify_read_only_key(
        &self,
        _now: DateTime<Utc>,
    ) -> Result<ExchangeApiKeyInfo, AppError> {
        self.verify_result.clone().map_err(AppError::Exchange)
    }

    async fn fetch_fills(
        &self,
        from: DateTime<Utc>,
        to: DateTime<Utc>,
        _sleeper: &impl Sleeper,
        progress: &impl SyncProgressSink,
    ) -> Result<ExchangeSyncBatch, AppError> {
        for item in &self.emitted_progress {
            progress.report(item.clone());
        }
        if self.panic_on_fetch {
            panic!("simulated fetch panic");
        }
        if let Some(error) = &self.fetch_error {
            return Err(AppError::Exchange(error.clone()));
        }
        Ok(ExchangeSyncBatch {
            fills: self.fills.clone(),
            coverage: vec![ExchangeSyncCursor {
                exchange: self.exchange,
                stream: SyncStream::SpotExecutions,
                synced_from: from,
                synced_to: to,
                last_cursor: None,
            }],
            failure: None,
        })
    }

    async fn fetch_wallet_balances(
        &self,
        _now: DateTime<Utc>,
        _sleeper: &impl Sleeper,
        _progress: &impl SyncProgressSink,
    ) -> Result<Vec<WalletBalanceSnapshot>, AppError> {
        Ok(self.balances.clone())
    }
}

struct FakeConnector {
    source: FakeSource,
    seen: Mutex<Vec<(String, String)>>,
}

impl FakeConnector {
    fn new(source: FakeSource) -> Self {
        Self {
            source,
            seen: Mutex::new(Vec::new()),
        }
    }
}

impl BybitConnector for FakeConnector {
    type Source = FakeSource;

    fn connect(&self, credentials: BybitCredentials) -> Result<Self::Source, CommandError> {
        self.seen.lock().unwrap().push((
            credentials.api_key.expose_secret().to_owned(),
            credentials.api_secret.expose_secret().to_owned(),
        ));
        Ok(self.source.clone())
    }
}

fn made_up_fill(id: &str, occurred_at: DateTime<Utc>) -> ExchangeFill {
    ExchangeFill {
        id: id.to_owned(),
        exchange: ExchangeId::Bybit,
        ingest_channel: IngestChannel::Api,
        account_scope: AccountScope::Unified,
        kind: FillKind::Trade,
        external_order_id: Some("ord-101".to_owned()),
        external_exec_id: Some("exec-101".to_owned()),
        occurred_at,
        asset: "SOL".to_owned(),
        quote_asset: Some("USDT".to_owned()),
        side: Some(TradeSide::Buy),
        quantity: Decimal::new(2, 0),
        price_usd: Some(Decimal::new(150, 0)),
        amount_usd: Some(Decimal::new(300, 0)),
        fee: Decimal::new(3, 1),
        fee_asset: Some("USDT".to_owned()),
        raw: json!({"id": id}),
        imported_at: occurred_at,
    }
}

#[test]
fn parse_credentials_trims_valid_ascii_and_rejects_bad_values_without_echo() {
    let parsed = parse_credentials(
        &SecretString::from(format!("  {FAKE_KEY}  ")),
        &SecretString::from(format!("\t{FAKE_SECRET}\n")),
    )
    .unwrap();
    assert_eq!(parsed.api_key.expose_secret(), FAKE_KEY);
    assert_eq!(parsed.api_secret.expose_secret(), FAKE_SECRET);

    let max_valid = "a".repeat(MAX_BYBIT_CREDENTIAL_CHARS);
    assert!(
        parse_credentials(
            &SecretString::from(max_valid.clone()),
            &SecretString::from(max_valid)
        )
        .is_ok()
    );

    let too_long = "x".repeat(MAX_BYBIT_CREDENTIAL_CHARS + 1);
    for (bad_key, bad_secret) in [
        ("", FAKE_SECRET),
        ("   ", FAKE_SECRET),
        (FAKE_KEY, ""),
        (FAKE_KEY, "   "),
        ("has space", FAKE_SECRET),
        (FAKE_KEY, "bad\x07ctrl"),
        ("kunci-é", FAKE_SECRET),
        (too_long.as_str(), FAKE_SECRET),
        (FAKE_KEY, too_long.as_str()),
    ] {
        let error = parse_credentials(
            &SecretString::from(bad_key.to_owned()),
            &SecretString::from(bad_secret.to_owned()),
        )
        .unwrap_err();
        assert_eq!(error.kind, CommandErrorKind::InvalidSettings);
        assert!(!error.message.contains(FAKE_KEY));
        assert!(!error.message.contains(FAKE_SECRET));
        assert!(!error.message.contains("has space"));
    }
}

#[test]
fn verify_and_store_key_enforces_demo_guard_read_only_and_persists_metadata() {
    let now = fixed_time(2026, 12, 8, 12);
    let clock = FixedClock(now);
    let key = SecretString::from(FAKE_KEY.to_owned());
    let secret = SecretString::from(FAKE_SECRET.to_owned());

    let demo_dir = temp_dir("verify-demo");
    enable_demo(&demo_dir);
    let demo_keys = FakeKeys::default();
    let demo_connector = FakeConnector::new(FakeSource::valid(now));
    let demo_err = block_on(verify_and_store_key(
        &demo_dir,
        &demo_keys,
        &demo_connector,
        &clock,
        &key,
        &secret,
    ))
    .unwrap_err();
    assert_eq!(demo_err.kind, CommandErrorKind::DemoMode);
    assert!(demo_keys.current().is_none());
    assert!(demo_connector.seen.lock().unwrap().is_empty());

    let reject_cases = [
        (
            ExchangeErrorKind::KeyNotReadOnly,
            ExchangeErrorReason::NotReadOnly,
        ),
        (
            ExchangeErrorKind::KeyWithdrawPermission,
            ExchangeErrorReason::WithdrawPermission,
        ),
        (ExchangeErrorKind::KeyExpired, ExchangeErrorReason::Expired),
        (
            ExchangeErrorKind::AccountNotUnified,
            ExchangeErrorReason::NotUnified,
        ),
    ];
    for (kind, reason) in reject_cases {
        let dir = temp_dir("verify-reject");
        let keys = FakeKeys::default();
        let mut source = FakeSource::valid(now);
        source.verify_result = Err(ExchangeClientError::new(kind, "rejected"));
        let connector = FakeConnector::new(source);
        let error = block_on(verify_and_store_key(
            &dir, &keys, &connector, &clock, &key, &secret,
        ))
        .unwrap_err();
        assert_eq!(error.kind, CommandErrorKind::ExchangeKeyRejected);
        assert_eq!(error.exchange_reason, Some(reason));
        assert!(keys.current().is_none());
        assert!(!dir.join(EXCHANGE_FILE).exists());
    }

    let sneaky_dir = temp_dir("verify-sneaky-readonly");
    let sneaky_keys = FakeKeys::default();
    let mut sneaky_source = FakeSource::valid(now);
    sneaky_source.verify_result = Ok(ExchangeApiKeyInfo {
        exchange: ExchangeId::Bybit,
        read_only: false,
        is_unified_account: true,
        expires_at: None,
        expires_soon: false,
        has_ip_restriction: false,
    });
    let sneaky_err = block_on(verify_and_store_key(
        &sneaky_dir,
        &sneaky_keys,
        &FakeConnector::new(sneaky_source),
        &clock,
        &key,
        &secret,
    ))
    .unwrap_err();
    assert_eq!(sneaky_err.kind, CommandErrorKind::ExchangeKeyRejected);
    assert_eq!(
        sneaky_err.exchange_reason,
        Some(ExchangeErrorReason::NotReadOnly)
    );
    assert!(sneaky_keys.current().is_none());

    let non_unified_dir = temp_dir("verify-non-unified");
    let non_unified_keys = FakeKeys::default();
    let mut non_unified_source = FakeSource::valid(now);
    non_unified_source.verify_result = Ok(ExchangeApiKeyInfo {
        exchange: ExchangeId::Bybit,
        read_only: true,
        is_unified_account: false,
        expires_at: None,
        expires_soon: false,
        has_ip_restriction: true,
    });
    let non_unified_err = block_on(verify_and_store_key(
        &non_unified_dir,
        &non_unified_keys,
        &FakeConnector::new(non_unified_source),
        &clock,
        &key,
        &secret,
    ))
    .unwrap_err();
    assert_eq!(non_unified_err.kind, CommandErrorKind::ExchangeKeyRejected);
    assert_eq!(
        non_unified_err.exchange_reason,
        Some(ExchangeErrorReason::NotUnified)
    );
    assert!(non_unified_keys.current().is_none());
    assert!(!non_unified_dir.join(EXCHANGE_FILE).exists());

    let expired_dir = temp_dir("verify-expired-info");
    let expired_keys = FakeKeys::default();
    let mut expired_source = FakeSource::valid(now);
    expired_source.verify_result = Ok(ExchangeApiKeyInfo {
        exchange: ExchangeId::Bybit,
        read_only: true,
        is_unified_account: true,
        expires_at: Some(now),
        expires_soon: true,
        has_ip_restriction: true,
    });
    let expired_err = block_on(verify_and_store_key(
        &expired_dir,
        &expired_keys,
        &FakeConnector::new(expired_source),
        &clock,
        &key,
        &secret,
    ))
    .unwrap_err();
    assert_eq!(expired_err.kind, CommandErrorKind::ExchangeKeyRejected);
    assert_eq!(
        expired_err.exchange_reason,
        Some(ExchangeErrorReason::Expired)
    );
    assert!(expired_keys.current().is_none());
    assert!(!expired_dir.join(EXCHANGE_FILE).exists());

    let ok_dir = temp_dir("verify-ok");
    let ok_keys = FakeKeys::default();
    let ok_connector = FakeConnector::new(FakeSource::valid(now));
    block_on(verify_and_store_key(
        &ok_dir,
        &ok_keys,
        &ok_connector,
        &clock,
        &key,
        &secret,
    ))
    .unwrap();
    assert_eq!(
        ok_keys.current(),
        Some((FAKE_KEY.to_owned(), FAKE_SECRET.to_owned()))
    );
    let saved = credentials::load(&ok_dir).unwrap();
    let meta = saved.bybit.unwrap();
    assert!(meta.read_only);
    assert!(meta.is_unified_account);
    assert!(meta.has_ip_restriction);
    assert_eq!(meta.verified_at, now);
}

#[test]
fn store_verified_key_rolls_back_credentials_when_exchange_file_write_fails() {
    let now = fixed_time(2026, 12, 8, 12);
    let metadata = KeyMetadata {
        read_only: true,
        is_unified_account: true,
        expires_at: None,
        has_ip_restriction: true,
        verified_at: now,
    };
    let next = BybitCredentials {
        api_key: SecretString::from("new-key-1".to_owned()),
        api_secret: SecretString::from("new-secret-1".to_owned()),
    };

    let blocked_dir = temp_dir("rollback-empty");
    fs::create_dir(blocked_dir.join(EXCHANGE_FILE)).unwrap();
    let empty_keys = FakeKeys::default();
    assert!(store_verified_key(&blocked_dir, &empty_keys, &next, metadata.clone()).is_err());
    assert!(empty_keys.current().is_none());

    let replace_dir = temp_dir("rollback-previous");
    fs::create_dir(replace_dir.join(EXCHANGE_FILE)).unwrap();
    let existing_keys = FakeKeys::with_credentials("old-key", "old-secret");
    assert!(store_verified_key(&replace_dir, &existing_keys, &next, metadata).is_err());
    assert_eq!(
        existing_keys.current(),
        Some(("old-key".to_owned(), "old-secret".to_owned()))
    );
}

#[test]
fn delete_key_enforces_demo_guard_clears_metadata_and_succeeds_when_empty() {
    let now = fixed_time(2026, 12, 8, 12);
    let demo_dir = temp_dir("delete-demo");
    enable_demo(&demo_dir);
    let demo_keys = FakeKeys::with_credentials(FAKE_KEY, FAKE_SECRET);
    assert_eq!(
        delete_key(&demo_dir, &demo_keys).unwrap_err().kind,
        CommandErrorKind::DemoMode
    );
    assert!(demo_keys.current().is_some());

    let dir = temp_dir("delete-ok");
    credentials::save(
        &dir,
        &ExchangeFile {
            bybit: Some(KeyMetadata {
                read_only: true,
                is_unified_account: true,
                expires_at: None,
                has_ip_restriction: false,
                verified_at: now,
            }),
            last_sync_at: Some(now),
        },
    )
    .unwrap();
    let keys = FakeKeys::with_credentials(FAKE_KEY, FAKE_SECRET);
    delete_key(&dir, &keys).unwrap();
    assert!(keys.current().is_none());
    let file = credentials::load(&dir).unwrap();
    assert!(file.bybit.is_none());
    assert_eq!(file.last_sync_at, Some(now));

    delete_key(&dir, &keys).unwrap();
}

#[test]
fn run_bybit_sync_enforces_demo_missing_key_single_flight_progress_and_guard_release() {
    let now = fixed_time(2026, 12, 8, 12);
    let clock = FixedClock(now);
    let range = || SyncRange {
        from: now - ChronoDuration::days(7),
        to: now,
    };

    let demo_dir = temp_dir("sync-demo");
    enable_demo(&demo_dir);
    let demo_err = block_on(run_bybit_sync(
        &demo_dir,
        &FakeKeys::with_credentials(FAKE_KEY, FAKE_SECRET),
        &FakeConnector::new(FakeSource::valid(now)),
        &SyncTracker::default(),
        &InMemoryReconciliationStore::default(),
        &clock,
        &NoopSleeper,
        range(),
        |_| {},
    ))
    .unwrap_err();
    assert_eq!(demo_err.kind, CommandErrorKind::DemoMode);

    let dir = temp_dir("sync-main");
    let missing_err = block_on(run_bybit_sync(
        &dir,
        &FakeKeys::default(),
        &FakeConnector::new(FakeSource::valid(now)),
        &SyncTracker::default(),
        &InMemoryReconciliationStore::default(),
        &clock,
        &NoopSleeper,
        range(),
        |_| {},
    ))
    .unwrap_err();
    assert_eq!(missing_err.kind, CommandErrorKind::ExchangeNotConfigured);

    let tracker = SyncTracker::default();
    let held_guard = tracker.begin(now).unwrap();
    let busy_err = block_on(run_bybit_sync(
        &dir,
        &FakeKeys::with_credentials(FAKE_KEY, FAKE_SECRET),
        &FakeConnector::new(FakeSource::valid(now)),
        &tracker,
        &InMemoryReconciliationStore::default(),
        &clock,
        &NoopSleeper,
        range(),
        |_| {},
    ))
    .unwrap_err();
    assert_eq!(busy_err.kind, CommandErrorKind::SyncInProgress);
    drop(held_guard);

    let mut failing_source = FakeSource::valid(now);
    failing_source.fetch_error = Some(ExchangeClientError::new(
        ExchangeErrorKind::Network,
        "dropped",
    ));
    let fail_err = block_on(run_bybit_sync(
        &dir,
        &FakeKeys::with_credentials(FAKE_KEY, FAKE_SECRET),
        &FakeConnector::new(failing_source),
        &tracker,
        &InMemoryReconciliationStore::default(),
        &clock,
        &NoopSleeper,
        range(),
        |_| {},
    ))
    .unwrap_err();
    assert_eq!(fail_err.kind, CommandErrorKind::ExchangeUnavailable);
    assert!(tracker.current().is_none());

    let mut panic_source = FakeSource::valid(now);
    panic_source.panic_on_fetch = true;
    let panic_tracker = SyncTracker::default();
    let panic_result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        block_on(run_bybit_sync(
            &dir,
            &FakeKeys::with_credentials(FAKE_KEY, FAKE_SECRET),
            &FakeConnector::new(panic_source),
            &panic_tracker,
            &InMemoryReconciliationStore::default(),
            &clock,
            &NoopSleeper,
            range(),
            |_| {},
        ))
    }));
    assert!(panic_result.is_err());
    assert!(panic_tracker.current().is_none());

    let mut ok_source = FakeSource::valid(now);
    ok_source.fills = vec![made_up_fill("bybit:exec:e1", now - ChronoDuration::days(1))];
    let store = InMemoryReconciliationStore::default();
    let forwarded = Arc::new(Mutex::new(Vec::new()));
    let forwarded_clone = Arc::clone(&forwarded);
    let report = block_on(run_bybit_sync(
        &dir,
        &FakeKeys::with_credentials(FAKE_KEY, FAKE_SECRET),
        &FakeConnector::new(ok_source),
        &tracker,
        &store,
        &clock,
        &NoopSleeper,
        range(),
        move |progress| {
            forwarded_clone.lock().unwrap().push(progress);
        },
    ))
    .unwrap();
    assert_eq!(report.exchange, ExchangeIdDto::Bybit);
    assert_eq!(report.fills_inserted, 1);
    assert_eq!(report.fills_skipped_duplicate, 0);
    assert!(tracker.current().is_none());
    assert_eq!(
        *forwarded.lock().unwrap(),
        vec![
            SyncProgressDto {
                stream: SyncStreamDto::SpotExecutions,
                slice_index: 1,
                slice_total: 2,
            },
            SyncProgressDto {
                stream: SyncStreamDto::WalletBalances,
                slice_index: 2,
                slice_total: 2,
            },
        ]
    );
    assert_eq!(credentials::load(&dir).unwrap().last_sync_at, Some(now));
}

#[test]
fn run_bybit_sync_rejects_range_exceeding_730_days_by_seconds() {
    let now = fixed_time(2026, 12, 8, 12);
    let clock = FixedClock(now);
    let dir = temp_dir("sync-730-bound");
    let keys = FakeKeys::with_credentials(FAKE_KEY, FAKE_SECRET);
    let connector = FakeConnector::new(FakeSource::valid(now));
    let store = InMemoryReconciliationStore::default();

    let exact_730 = SyncRange {
        from: now - ChronoDuration::days(730),
        to: now,
    };
    assert!(
        block_on(run_bybit_sync(
            &dir,
            &keys,
            &connector,
            &SyncTracker::default(),
            &store,
            &clock,
            &NoopSleeper,
            exact_730,
            |_| {},
        ))
        .is_ok()
    );

    let over_730 = SyncRange {
        from: now - ChronoDuration::days(730) - ChronoDuration::seconds(1),
        to: now,
    };
    let error = block_on(run_bybit_sync(
        &dir,
        &keys,
        &connector,
        &SyncTracker::default(),
        &store,
        &clock,
        &NoopSleeper,
        over_730,
        |_| {},
    ))
    .unwrap_err();
    assert_eq!(error.kind, CommandErrorKind::InvalidQuery);
}

#[test]
fn sync_tracker_and_progress_relay_track_active_state_for_recovery() {
    let started = fixed_time(2026, 12, 8, 10);
    let tracker = SyncTracker::default();
    assert!(tracker.current().is_none());
    tracker.record(SyncProgress {
        stream: SyncStream::Deposits,
        slice_index: 1,
        slice_total: 1,
    });
    assert!(tracker.current().is_none());

    let guard = tracker.begin(started).unwrap();
    assert_eq!(
        tracker.current(),
        Some(ActiveSync {
            started_at: started,
            progress: None,
        })
    );
    assert_eq!(
        tracker.begin(started).err().unwrap().kind,
        CommandErrorKind::SyncInProgress
    );

    let seen = Mutex::new(Vec::new());
    let relay = ProgressRelay::new(&tracker, |dto| {
        seen.lock().unwrap().push(dto);
    });
    let step = SyncProgress {
        stream: SyncStream::UtaTxLog,
        slice_index: 2,
        slice_total: 5,
    };
    relay.report(step.clone());
    assert_eq!(
        tracker.current(),
        Some(ActiveSync {
            started_at: started,
            progress: Some(step),
        })
    );
    assert_eq!(seen.lock().unwrap().len(), 1);
    drop(guard);
    assert!(tracker.current().is_none());
}

#[test]
fn exchange_status_sorts_cursors_computes_expires_soon_and_reports_active_sync() {
    let now = fixed_time(2026, 12, 8, 12);
    let dir = temp_dir("status");
    let expires_in_14 = now + ChronoDuration::days(KEY_EXPIRES_SOON_DAYS);
    let expires_in_15 = now + ChronoDuration::days(KEY_EXPIRES_SOON_DAYS + 1);

    let soon_meta = KeyMetadata {
        read_only: true,
        is_unified_account: true,
        expires_at: Some(expires_in_14),
        has_ip_restriction: true,
        verified_at: now - ChronoDuration::hours(2),
    };
    assert!(soon_meta.expires_soon(now));
    let later_meta = KeyMetadata {
        expires_at: Some(expires_in_15),
        ..soon_meta.clone()
    };
    assert!(!later_meta.expires_soon(now));
    let no_expiry = KeyMetadata {
        expires_at: None,
        ..soon_meta.clone()
    };
    assert!(!no_expiry.expires_soon(now));

    credentials::save(
        &dir,
        &ExchangeFile {
            bybit: Some(soon_meta),
            last_sync_at: Some(now - ChronoDuration::hours(1)),
        },
    )
    .unwrap();

    let store = InMemoryReconciliationStore::default();
    let t1 = fixed_time(2026, 10, 1, 0);
    let t2 = fixed_time(2026, 12, 1, 0);
    block_on(async {
        store
            .upsert_sync_cursor(&ExchangeSyncCursor {
                exchange: ExchangeId::Bybit,
                stream: SyncStream::CsvImport,
                synced_from: t1,
                synced_to: t2,
                last_cursor: None,
            })
            .await
            .unwrap();
        store
            .upsert_sync_cursor(&ExchangeSyncCursor {
                exchange: ExchangeId::Bybit,
                stream: SyncStream::Deposits,
                synced_from: t1,
                synced_to: t2,
                last_cursor: None,
            })
            .await
            .unwrap();
        store
            .upsert_sync_cursor(&ExchangeSyncCursor {
                exchange: ExchangeId::Bybit,
                stream: SyncStream::SpotExecutions,
                synced_from: t1,
                synced_to: t2,
                last_cursor: None,
            })
            .await
            .unwrap();
        store
            .upsert_sync_cursor(&ExchangeSyncCursor {
                exchange: ExchangeId::Binance,
                stream: SyncStream::CsvImport,
                synced_from: t1,
                synced_to: t2,
                last_cursor: None,
            })
            .await
            .unwrap();
        store
            .save_balance_snapshot(&WalletBalanceSnapshot {
                id: Uuid::from_u128(1),
                exchange: ExchangeId::Bybit,
                account_scope: AccountScope::Unified,
                captured_at: now - ChronoDuration::hours(3),
                balances: BTreeMap::from([("USDT".to_owned(), Decimal::new(500, 0))]),
            })
            .await
            .unwrap();
        store
            .save_balance_snapshot(&WalletBalanceSnapshot {
                id: Uuid::from_u128(2),
                exchange: ExchangeId::Bybit,
                account_scope: AccountScope::Fund,
                captured_at: now - ChronoDuration::hours(1),
                balances: BTreeMap::from([("BTC".to_owned(), Decimal::new(1, 1))]),
            })
            .await
            .unwrap();
    });
    let data = block_on(exchange_data(&store)).unwrap();
    assert_eq!(
        data.wallet_snapshot_at,
        Some(now - ChronoDuration::hours(1))
    );

    let tracker = SyncTracker::default();
    let _guard = tracker.begin(now).unwrap();
    tracker.record(SyncProgress {
        stream: SyncStream::Withdrawals,
        slice_index: 3,
        slice_total: 4,
    });

    let status = exchange_status(
        &dir,
        &FakeKeys::with_credentials(FAKE_KEY, FAKE_SECRET),
        &tracker,
        &data,
        now,
    )
    .unwrap();
    assert!(status.bybit_configured);
    assert!(!status.demo_blocked);
    assert!(status.sync_in_progress);
    assert_eq!(
        status.sync_started_at.as_deref(),
        Some("2026-12-08T12:00:00.000000Z")
    );
    assert_eq!(
        status.sync_progress,
        Some(SyncProgressDto {
            stream: SyncStreamDto::Withdrawals,
            slice_index: 3,
            slice_total: 4,
        })
    );
    assert!(status.key_info.as_ref().unwrap().expires_soon);
    assert_eq!(
        status.wallet_snapshot_at.as_deref(),
        Some("2026-12-08T11:00:00.000000Z")
    );
    let ordered: Vec<(ExchangeIdDto, IngestChannelDto, SyncStreamDto)> = status
        .cursors
        .iter()
        .map(|cursor| (cursor.exchange, cursor.channel, cursor.stream))
        .collect();
    assert_eq!(
        ordered,
        vec![
            (
                ExchangeIdDto::Binance,
                IngestChannelDto::Csv,
                SyncStreamDto::CsvImport
            ),
            (
                ExchangeIdDto::Bybit,
                IngestChannelDto::Api,
                SyncStreamDto::SpotExecutions
            ),
            (
                ExchangeIdDto::Bybit,
                IngestChannelDto::Api,
                SyncStreamDto::Deposits
            ),
            (
                ExchangeIdDto::Bybit,
                IngestChannelDto::Csv,
                SyncStreamDto::CsvImport
            ),
        ]
    );

    let unconfigured = exchange_status(&dir, &FakeKeys::default(), &tracker, &data, now).unwrap();
    assert!(!unconfigured.bybit_configured);
    assert!(unconfigured.key_info.is_none());

    enable_demo(&dir);
    let demo_status = exchange_status(
        &dir,
        &FakeKeys::with_credentials(FAKE_KEY, FAKE_SECRET),
        &tracker,
        &data,
        now,
    )
    .unwrap();
    assert!(demo_status.demo_blocked);
    assert!(demo_status.bybit_configured);
    assert!(!demo_status.sync_in_progress);
    assert_eq!(demo_status.sync_started_at, None);
    assert_eq!(demo_status.sync_progress, None);
    assert_eq!(demo_status.key_info, None);
    assert_eq!(demo_status.last_sync_at, None);
}

#[test]
fn sync_range_parses_rfc3339_and_rejects_bad_timestamps() {
    let range = sync_range(
        "2026-09-01T00:00:00Z".to_owned(),
        "2026-12-01T23:59:59Z".to_owned(),
    )
    .unwrap();
    assert_eq!(range.from, fixed_time(2026, 9, 1, 0));

    for (from, to) in [
        ("", "2026-12-01T00:00:00Z"),
        ("2026-09-01T00:00:00Z", ""),
        ("not-a-date", "2026-12-01T00:00:00Z"),
        ("2026-09-01T00:00:00Z", "2026-12-01"),
    ] {
        assert_eq!(
            sync_range(from.to_owned(), to.to_owned())
                .err()
                .unwrap()
                .kind,
            CommandErrorKind::InvalidQuery
        );
    }
}

#[test]
fn proposal_fingerprints_validates_bounds_and_trims() {
    assert_eq!(
        proposal_fingerprints(Vec::new()).unwrap_err().kind,
        CommandErrorKind::InvalidQuery
    );
    let single = proposal_fingerprints(vec!["  abcd  ".to_owned()]).unwrap();
    assert_eq!(single, vec!["abcd"]);

    let fifty: Vec<String> = (0..50).map(|index| format!("fp-{index}")).collect();
    assert_eq!(proposal_fingerprints(fifty).unwrap().len(), 50);

    let fifty_one: Vec<String> = (0..51).map(|index| format!("fp-{index}")).collect();
    assert_eq!(
        proposal_fingerprints(fifty_one).unwrap_err().kind,
        CommandErrorKind::InvalidQuery
    );
}

#[test]
fn proposal_fingerprints_rejects_whitespace_only_entry() {
    let result = proposal_fingerprints(vec!["   ".to_owned()]);
    assert_eq!(result.unwrap_err().kind, CommandErrorKind::InvalidQuery);
}

#[test]
fn proposal_fingerprints_rejects_duplicate_entries_after_trimming() {
    let duplicate = proposal_fingerprints(vec!["fp-1".to_owned(), "  fp-1  ".to_owned()]);
    assert_eq!(duplicate.unwrap_err().kind, CommandErrorKind::InvalidQuery);
}

#[test]
fn proposal_batch_id_accepts_empty_and_uuid_and_rejects_garbage() {
    assert_eq!(proposal_batch_id(None).unwrap(), None);
    assert_eq!(proposal_batch_id(Some("   ".to_owned())).unwrap(), None);
    let id = Uuid::from_u128(42);
    assert_eq!(
        proposal_batch_id(Some(format!("  {id}  "))).unwrap(),
        Some(id)
    );
    assert_eq!(
        proposal_batch_id(Some("not-a-uuid".to_owned()))
            .unwrap_err()
            .kind,
        CommandErrorKind::InvalidQuery
    );
}

#[test]
fn reconciliation_query_enforces_g10_limit_defaults_and_deny_unknown_fields() {
    let unknown: Result<ReconciliationQueryInput, _> =
        serde_json::from_str(r#"{"limit": 10, "extra": true}"#);
    assert!(unknown.is_err());

    let default_query = reconciliation_query(ReconciliationQueryInput::default()).unwrap();
    assert_eq!(default_query.limit, MAX_RECONCILE_LIMIT);

    let one = reconciliation_query(ReconciliationQueryInput {
        limit: Some(1),
        asset: Some("  btc ".to_owned()),
        cursor: Some(String::new()),
        kinds: Some(vec![FindingKindDto::FeeMismatch]),
        ..ReconciliationQueryInput::default()
    })
    .unwrap();
    assert_eq!(one.limit, 1);
    assert_eq!(one.asset.as_deref(), Some("btc"));
    assert_eq!(one.cursor, None);

    let max = reconciliation_query(ReconciliationQueryInput {
        limit: Some(30),
        ..ReconciliationQueryInput::default()
    })
    .unwrap();
    assert_eq!(max.limit, 30);

    for bad_limit in [0, 31] {
        let error = reconciliation_query(ReconciliationQueryInput {
            limit: Some(bad_limit),
            ..ReconciliationQueryInput::default()
        })
        .unwrap_err();
        assert_eq!(error.kind, CommandErrorKind::InvalidQuery);
    }
}

#[test]
fn statement_outcome_maps_imported_rejected_and_other_errors() {
    let report = StatementImportReport {
        preset: StatementCsvPreset::BybitUtaTransactionLog,
        exchange: ExchangeId::Bybit,
        rows_read: 12,
        fills_parsed: 10,
        fills_inserted: 8,
        fills_skipped_duplicate: 2,
        synced_from: Some(fixed_time(2026, 9, 1, 0)),
        synced_to: Some(fixed_time(2026, 12, 1, 0)),
    };
    let imported = statement_outcome(Ok(report)).unwrap();
    match imported {
        StatementImportOutcomeDto::Imported { report } => {
            assert_eq!(report.preset, StatementCsvPresetDto::BybitUtaLog);
            assert_eq!(report.exchange, ExchangeIdDto::Bybit);
            assert_eq!(report.fills_inserted, 8);
            assert_eq!(report.fills_skipped_duplicate, 2);
            assert_eq!(
                report.synced_from.as_deref(),
                Some("2026-09-01T00:00:00.000000Z")
            );
        }
        StatementImportOutcomeDto::Rejected { .. } => panic!("expected imported"),
    }

    let failure = ImportFailure {
        code: ImportErrorCode::CsvRowValidationFailed,
        row_errors: vec![ImportRowError {
            row: 4,
            column: Some("Quantity".to_owned()),
            code: ImportRowErrorCode::InvalidNumber,
        }],
    };
    let rejected = statement_outcome(Err(AppError::Import(failure))).unwrap();
    match rejected {
        StatementImportOutcomeDto::Rejected { code, row_errors } => {
            assert_eq!(code, ImportErrorCodeDto::CsvRowValidationFailed);
            assert_eq!(row_errors.len(), 1);
            assert_eq!(row_errors[0].row, 4);
            assert_eq!(row_errors[0].column.as_deref(), Some("Quantity"));
        }
        StatementImportOutcomeDto::Imported { .. } => panic!("expected rejected"),
    }

    let db_err = statement_outcome(Err(AppError::Store("down".into()))).unwrap_err();
    assert_eq!(db_err.kind, CommandErrorKind::DbUnavailable);
}

#[test]
fn exchange_file_load_and_save_handle_missing_valid_and_corrupt_files() {
    let dir = temp_dir("exchange-file");
    assert_eq!(credentials::load(&dir).unwrap(), ExchangeFile::default());

    let now = fixed_time(2026, 12, 8, 8);
    let file = ExchangeFile {
        bybit: Some(KeyMetadata {
            read_only: true,
            is_unified_account: true,
            expires_at: Some(now + ChronoDuration::days(30)),
            has_ip_restriction: false,
            verified_at: now,
        }),
        last_sync_at: Some(now),
    };
    credentials::save(&dir, &file).unwrap();
    assert_eq!(credentials::load(&dir).unwrap(), file);

    fs::write(dir.join(EXCHANGE_FILE), b"{broken").unwrap();
    assert_eq!(
        credentials::load(&dir).unwrap_err().kind,
        CommandErrorKind::InvalidSettings
    );
}

#[test]
fn statement_slot_returns_file_name_only_and_takes_once() {
    block_on(async {
        let services = ReconcileServices::new();
        assert_eq!(
            services.take().await.unwrap_err().kind,
            CommandErrorKind::InvalidQuery
        );
        let path = PathBuf::from("C:/made-up/bybit-uta.csv");
        let name = services.remember(Some(path.clone())).await;
        assert_eq!(name.as_deref(), Some("bybit-uta.csv"));
        assert_eq!(services.take().await.unwrap(), path);
        assert_eq!(
            services.take().await.unwrap_err().kind,
            CommandErrorKind::InvalidQuery
        );
    });
}

#[test]
fn statement_slot_restore_refills_when_empty_and_never_overwrites_newer_choice() {
    block_on(async {
        let services = ReconcileServices::new();
        let original = PathBuf::from("C:/made-up/first.csv");
        let replacement = PathBuf::from("C:/made-up/second.csv");

        services.remember(Some(original.clone())).await;
        let taken = services.take().await.unwrap();
        assert_eq!(taken, original);

        services.restore(taken.clone()).await;
        assert_eq!(services.take().await.unwrap(), original);

        services.remember(Some(replacement.clone())).await;
        services.restore(original).await;
        assert_eq!(services.take().await.unwrap(), replacement);
    });
}

#[test]
fn proposal_source_and_warning_codes_serialize_reconciliation_contracts() {
    assert_eq!(
        serde_json::to_value(ProposalSourceDto::from(ProposalSource::Reconciliation)).unwrap(),
        "proposal:reconciliation"
    );
    assert_eq!(
        serde_json::to_value(ProposalWarningCodeDto::from(
            ProposalWarningCode::FairValueEstimated
        ))
        .unwrap(),
        "fair_value_estimated"
    );
    assert_eq!(
        serde_json::to_value(AccountScopeDto::from(AccountScope::Unified)).unwrap(),
        "unified"
    );
    assert_eq!(cursor_dtos(&[]).len(), 0);
}
