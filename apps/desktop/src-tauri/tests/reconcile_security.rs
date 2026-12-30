use std::{
    fs,
    path::{Path, PathBuf},
    str::FromStr,
    sync::{
        Mutex,
        atomic::{AtomicUsize, Ordering},
    },
    time::Duration as StdDuration,
};

use adapter_exchanges::{BybitClient, BybitCredentials};
use adapter_secrets::SecretString;
use chrono::{DateTime, Duration, Utc};
use ledger_app::{
    AccountScope, AppError, Clock, EventDraft, ExchangeApiKeyInfo, ExchangeClientError,
    ExchangeErrorKind, ExchangeFill, ExchangeFillStore, ExchangeId, ExchangeSource,
    ExchangeSyncBatch, FillKind, ImportErrorCode, InMemoryLedgerStore, InMemoryPriceStore,
    InMemoryReconciliationStore, IngestChannel, LedgerStore, MAX_RECONCILIATION_PROPOSAL_FINDINGS,
    MAX_STATEMENT_CSV_BYTES, ProposalStore, ReconciliationQuery, ResolutionStatus, SaltSource,
    Sleeper, StatementCsvPreset, SyncProgress, SyncProgressSink, SyncStream, TradeSide,
    WalletBalanceSnapshot, count_open_reconciliation_findings, draft_proposals_from_findings,
    import_exchange_statement_csv, reconciliation_diff, record_event,
    resolve_reconciliation_finding, unresolve_reconciliation_finding,
};
use ledger_core::EventType;
use rust_decimal::Decimal;
use serde_json::{Value, json};
use tauri::async_runtime::block_on;
use uuid::Uuid;
use zenith_desktop_lib::{
    error::{CommandError, CommandErrorKind, ExchangeErrorReason},
    reconcile::{
        BybitConnector, ExchangeData, ReconcileServices, SyncRange, SyncTracker,
        credentials::{
            BybitCredentialsStore, ExchangeFile, KeyMetadata, parse_credentials, save as save_file,
        },
        delete_key,
        dto::{ReconciliationQueryInput, reconciliation_query},
        exchange_status, proposal_fingerprints, run_bybit_sync, verify_and_store_key,
    },
};

struct FixedClock;

impl Clock for FixedClock {
    fn now(&self) -> DateTime<Utc> {
        parse_utc("2026-05-10T12:00:00Z")
    }
}

struct FixedSalt;

impl SaltSource for FixedSalt {
    fn next_salt(&self) -> Result<[u8; 32], AppError> {
        Ok([23; 32])
    }
}

fn manifest_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
}

fn read_text(path: PathBuf) -> String {
    fs::read_to_string(&path)
        .unwrap_or_else(|error| panic!("failed to read {}: {error}", path.display()))
}

fn read_json(path: PathBuf) -> Value {
    let text = read_text(path);
    serde_json::from_str(&text).unwrap_or_else(|error| panic!("invalid json: {error}"))
}

fn parse_utc(text: &str) -> DateTime<Utc> {
    DateTime::parse_from_rfc3339(text)
        .unwrap_or_else(|error| panic!("invalid rfc3339 {text}: {error}"))
        .with_timezone(&Utc)
}

fn decimal(text: &str) -> Decimal {
    Decimal::from_str(text).unwrap_or_else(|error| panic!("invalid decimal {text}: {error}"))
}

fn extract_ts_block<'a>(source: &'a str, declaration: &str) -> &'a str {
    let start = source
        .find(declaration)
        .unwrap_or_else(|| panic!("{declaration} missing from bindings.ts"));
    let tail = &source[start..];
    let end = tail
        .find('}')
        .unwrap_or_else(|| panic!("closing brace missing for {declaration}"));
    &tail[..=end]
}

fn ts_block_has_field(block: &str, name: &str) -> bool {
    block.lines().any(|line| {
        line.trim()
            .split(':')
            .next()
            .map(|field| field.trim().trim_end_matches('?'))
            == Some(name)
    })
}

fn synthetic_trade_fill(index: usize) -> ExchangeFill {
    let occurred_at = parse_utc("2026-05-01T00:00:00Z") + Duration::minutes(index as i64 * 10);
    ExchangeFill {
        id: format!("bybit:exec:madeup-{index:04}"),
        exchange: ExchangeId::Bybit,
        ingest_channel: IngestChannel::Api,
        account_scope: AccountScope::Unified,
        kind: FillKind::Trade,
        external_order_id: Some(format!("order-madeup-{index:04}")),
        external_exec_id: Some(format!("exec-madeup-{index:04}")),
        occurred_at,
        asset: "AAA".into(),
        quote_asset: Some("USDT".into()),
        side: Some(TradeSide::Buy),
        quantity: decimal("1"),
        price_usd: Some(decimal("10")),
        amount_usd: Some(decimal("10")),
        fee: decimal("0.01"),
        fee_asset: Some("USDT".into()),
        raw: json!({ "synthetic_secret_raw": "never-expose-raw-jsonb" }),
        imported_at: parse_utc("2026-05-10T12:00:00Z"),
    }
}

struct TestStores {
    ledger: InMemoryLedgerStore,
    reconcile: InMemoryReconciliationStore,
    prices: InMemoryPriceStore,
}

async fn seeded_reconcile_store(fill_count: usize) -> TestStores {
    let ledger = InMemoryLedgerStore::default();
    let reconcile = InMemoryReconciliationStore::default();
    let prices = InMemoryPriceStore::default();
    let deposit = EventDraft {
        event_type: EventType::Deposit,
        asset: None,
        quantity: None,
        price_usd: None,
        amount_usd: decimal("10000"),
        fee_usd: Decimal::ZERO,
        note: None,
        reverses_seq: None,
        occurred_at: parse_utc("2026-04-20T00:00:00Z"),
        source: "manual".into(),
        to_asset: None,
        to_quantity: None,
    };
    if let Err(error) = record_event(&ledger, &FixedClock, &FixedSalt, deposit).await {
        panic!("seed deposit failed: {error:?}");
    }
    let fills: Vec<ExchangeFill> = (0..fill_count).map(synthetic_trade_fill).collect();
    if let Err(error) = reconcile.insert_fills(&fills).await {
        panic!("seed fills failed: {error:?}");
    }
    TestStores {
        ledger,
        reconcile,
        prices,
    }
}

#[test]
fn tauri_csp_and_capabilities_keep_exchange_network_and_filesystem_rust_only() {
    let config = read_json(manifest_dir().join("tauri.conf.json"));
    let csp = config
        .pointer("/app/security/csp")
        .and_then(Value::as_object)
        .unwrap_or_else(|| panic!("csp object missing"));

    assert_eq!(
        csp.get("default-src").and_then(Value::as_str),
        Some("'self'")
    );
    assert_eq!(
        csp.get("connect-src").and_then(Value::as_str),
        Some("ipc: http://ipc.localhost")
    );
    assert_eq!(csp.get("base-uri").and_then(Value::as_str), Some("'none'"));
    assert_eq!(
        csp.get("form-action").and_then(Value::as_str),
        Some("'none'")
    );
    assert_eq!(
        csp.get("object-src").and_then(Value::as_str),
        Some("'none'")
    );

    let serialized = serde_json::to_string(csp).unwrap_or_else(|error| panic!("{error}"));
    for forbidden in [
        "bybit",
        "binance",
        "https:",
        "http://api",
        "unsafe-inline",
        "unsafe-eval",
        "*",
    ] {
        assert!(
            !serialized.contains(forbidden),
            "forbidden csp token {forbidden}: {serialized}"
        );
    }

    let capability = read_json(manifest_dir().join("capabilities").join("default.json"));
    let permissions = capability
        .get("permissions")
        .and_then(Value::as_array)
        .unwrap_or_else(|| panic!("permissions missing"));
    assert_eq!(permissions.len(), 1);
    assert_eq!(permissions[0].as_str(), Some("core:default"));
}

#[test]
fn cargo_manifest_and_lock_pin_all_thirteen_backend_crates_to_v0_13_0_without_local_paths() {
    let manifest = read_text(manifest_dir().join("Cargo.toml"));
    let lock = read_text(manifest_dir().join("Cargo.lock"));
    for package in [
        "ledger-core",
        "ledger-hash",
        "ledger-app",
        "adapter-postgres",
        "adapter-secrets",
        "adapter-gemini",
        "adapter-prices",
        "adapter-news",
        "adapter-exchanges",
        "adapter-hyperevm",
        "analytics",
        "backup",
        "ledger-import",
    ] {
        let manifest_line = format!(
            "{package} = {{ git = \"https://github.com/hyperionez/zeNitH-BE\", tag = \"v0.13.0\" }}"
        );
        assert!(
            manifest.contains(&manifest_line),
            "Cargo.toml missing exact v0.13.0 pin for {package}"
        );
        let needle = format!("name = \"{package}\"");
        let start = lock
            .find(&needle)
            .unwrap_or_else(|| panic!("package {package} missing from Cargo.lock"));
        let block = &lock[start..lock.len().min(start + 280)];
        assert!(
            block.contains(
                "git+https://github.com/hyperionez/zeNitH-BE?tag=v0.13.0#7ba7fcaac22130a7321953036dc2f8488ee57741"
            ),
            "package {package} not pinned to v0.13.0 (7ba7fcaac22130a7321953036dc2f8488ee57741) in Cargo.lock: {block}"
        );
    }
    assert!(!lock.contains("portofolio-be"));
    assert!(!manifest.contains("path ="));
}

#[test]
fn bindings_enforce_write_only_bybit_secrets_rust_owned_csv_path_and_no_raw_jsonb() {
    let bindings = read_text(manifest_dir().join("..").join("src").join("bindings.ts"));

    let exchange_status = extract_ts_block(&bindings, "export type ExchangeStatusDto_Serialize =");
    for secret_field in [
        "api_key",
        "api_secret",
        "secret",
        "token",
        "password",
        "signature",
    ] {
        assert!(!ts_block_has_field(exchange_status, secret_field));
    }
    assert!(ts_block_has_field(exchange_status, "bybit_configured"));
    assert!(ts_block_has_field(exchange_status, "demo_blocked"));

    let key_info = extract_ts_block(&bindings, "export type ExchangeKeyInfoDto_Serialize =");
    for secret_field in ["api_key", "api_secret", "secret", "token", "signature"] {
        assert!(!ts_block_has_field(key_info, secret_field));
    }

    let sync_progress = extract_ts_block(&bindings, "export type SyncProgressDto =");
    assert!(ts_block_has_field(sync_progress, "stream"));
    assert!(ts_block_has_field(sync_progress, "slice_index"));
    assert!(ts_block_has_field(sync_progress, "slice_total"));
    for forbidden in ["amount_usd", "quantity", "balance", "api_key", "api_secret"] {
        assert!(!ts_block_has_field(sync_progress, forbidden));
    }

    let finding = extract_ts_block(
        &bindings,
        "export type ReconciliationFindingDto_Serialize =",
    );
    assert!(!ts_block_has_field(finding, "raw"));
    assert!(ts_block_has_field(finding, "proposable"));
    assert!(ts_block_has_field(finding, "pending_proposal_batch_id"));

    let exchange_values = extract_ts_block(
        &bindings,
        "export type ExchangeFindingValuesDto_Serialize =",
    );
    assert!(!ts_block_has_field(exchange_values, "raw"));

    let import_line = bindings
        .lines()
        .find(|line| line.contains("importStatementCsv:"))
        .unwrap_or_else(|| panic!("importStatementCsv missing from bindings.ts"));
    assert!(
        import_line.contains(
            "importStatementCsv: (preset: StatementCsvPresetDto, options?: InvokeOptions)"
        ),
        "unexpected importStatementCsv signature: {import_line}"
    );
    assert!(!import_line.contains("path"));
    assert!(!import_line.contains("bytes"));

    for reason in [
        "\"not_read_only\"",
        "\"withdraw_permission\"",
        "\"expired\"",
        "\"not_unified\"",
        "\"clock_skew\"",
        "\"rejected\"",
    ] {
        assert!(
            bindings.contains(reason),
            "ExchangeErrorReason missing {reason}"
        );
    }
    assert!(bindings.contains("\"proposal:reconciliation\""));
    assert!(bindings.contains("\"fair_value_estimated\""));
}

#[test]
fn rust_reconcile_source_enforces_security_invariants_without_panics_or_secret_storage() {
    let mod_source = read_text(manifest_dir().join("src").join("reconcile").join("mod.rs"));
    let credentials_source = read_text(
        manifest_dir()
            .join("src")
            .join("reconcile")
            .join("credentials.rs"),
    );
    let dto_source = read_text(manifest_dir().join("src").join("reconcile").join("dto.rs"));
    let error_source = read_text(manifest_dir().join("src").join("error.rs"));
    let lib_source = read_text(manifest_dir().join("src").join("lib.rs"));

    for (name, source) in [
        ("reconcile/mod.rs", &mod_source),
        ("reconcile/credentials.rs", &credentials_source),
        ("reconcile/dto.rs", &dto_source),
    ] {
        for forbidden in [
            ".unwrap()",
            ".expect(",
            "panic!(",
            "println!(",
            "eprintln!(",
            "dbg!(",
            "todo!(",
            "unimplemented!(",
        ] {
            assert!(
                !source.contains(forbidden),
                "forbidden call {forbidden} in {name}"
            );
        }
    }

    assert!(dto_source.contains("#[serde(deny_unknown_fields)]"));
    assert!(mod_source.contains("MAX_STATEMENT_CSV_BYTES"));
    assert!(mod_source.contains("proposals::read_limited(&path, MAX_STATEMENT_CSV_BYTES)"));
    assert!(mod_source.contains("state.reconcile.take().await?"));
    assert!(mod_source.contains("MAX_RECONCILIATION_PROPOSAL_FINDINGS"));
    assert!(mod_source.contains("state.real_store().await?"));
    assert!(mod_source.contains("impl Drop for SyncGuard<'_>"));
    assert!(mod_source.contains("source.verify_read_only_key(now).await?"));
    assert!(mod_source.contains("if !info.read_only"));
    assert!(mod_source.contains("parse_id(&text)"));

    let demo_guard_count = mod_source.matches("demo::ensure_not_demo(").count();
    assert!(
        demo_guard_count >= 4,
        "expected demo::ensure_not_demo in save, delete, sync command, and run_bybit_sync, found {demo_guard_count}"
    );
    let tamper_forget_count = mod_source.matches("state.forget_after_tampering(").count();
    assert!(
        tamper_forget_count >= 3,
        "expected forget_after_tampering on diff, open count, and create proposals, found {tamper_forget_count}"
    );

    assert!(credentials_source.contains("pub const EXCHANGE_FILE: &str = \"exchange.json\""));
    assert!(credentials_source.contains("write_config_file(config_dir, EXCHANGE_FILE, &bytes)"));
    assert!(credentials_source.contains("character.is_ascii_graphic()"));
    assert!(credentials_source.contains("if let Err(error) = self.write(BYBIT_SECRET_ACCOUNT"));
    assert!(credentials_source.contains("if let Err(error) = save(config_dir, &next)"));

    let exchange_file_start = credentials_source
        .find("pub struct ExchangeFile")
        .unwrap_or_else(|| panic!("ExchangeFile struct missing"));
    let exchange_file_block = &credentials_source[exchange_file_start..exchange_file_start + 160];
    assert!(!exchange_file_block.contains("api_key"));
    assert!(!exchange_file_block.contains("api_secret"));

    for variant in [
        "ExchangeErrorKind::KeyNotReadOnly",
        "ExchangeErrorKind::KeyWithdrawPermission",
        "ExchangeErrorKind::KeyExpired",
        "ExchangeErrorKind::AccountNotUnified",
        "ExchangeErrorKind::ClockSkew",
        "ExchangeErrorKind::Auth",
        "ExchangeErrorKind::RateLimited",
        "ExchangeErrorKind::Network",
        "ExchangeErrorKind::Status(_)",
        "ExchangeErrorKind::Malformed",
        "ExchangeErrorKind::ResponseTooLarge",
    ] {
        assert!(
            error_source.contains(variant),
            "error.rs missing mapping for {variant}"
        );
    }
    assert!(
        !error_source.contains("error.detail"),
        "error.rs must never forward raw ExchangeClientError.detail into CommandError"
    );

    for command in [
        "reconcile::get_exchange_status",
        "reconcile::save_bybit_credentials",
        "reconcile::delete_bybit_credentials",
        "reconcile::sync_bybit",
        "reconcile::choose_statement_csv",
        "reconcile::import_statement_csv",
        "reconcile::get_reconciliation_diff",
        "reconcile::count_open_reconciliation_findings",
        "reconcile::resolve_reconciliation_finding",
        "reconcile::unresolve_reconciliation_finding",
        "reconcile::create_reconciliation_proposals",
    ] {
        assert!(lib_source.contains(command), "lib.rs missing {command}");
    }
}

#[test]
fn bybit_credentials_debug_redacts_secrets_and_client_rejects_plaintext_remote_url() {
    let fake_key_marker = "synthetic-key-marker-77";
    let fake_secret_marker = "synthetic-secret-marker-88";
    let credentials = BybitCredentials {
        api_key: SecretString::from(fake_key_marker.to_owned()),
        api_secret: SecretString::from(fake_secret_marker.to_owned()),
    };
    let debug_output = format!("{credentials:?}");
    assert!(!debug_output.contains(fake_key_marker));
    assert!(!debug_output.contains(fake_secret_marker));

    let plaintext_remote = BybitClient::new("http://api.bybit.com", credentials, FixedClock);
    assert!(
        plaintext_remote.is_err(),
        "non-HTTPS remote Bybit URL must be rejected"
    );
}

#[test]
fn reconciliation_diff_enforces_limit_bounds_rejects_tampered_cursor_and_omits_raw_jsonb() {
    block_on(async {
        let stores = seeded_reconcile_store(5).await;

        for invalid_limit in [0_u32, 31_u32, 50_u32, u32::MAX] {
            let query = ReconciliationQuery {
                limit: invalid_limit,
                ..ReconciliationQuery::default()
            };
            let result = reconciliation_diff(
                &stores.ledger,
                &stores.reconcile,
                &stores.reconcile,
                &stores.ledger,
                &stores.prices,
                &query,
            )
            .await;
            assert!(
                matches!(result, Err(AppError::InvalidQuery(_))),
                "expected invalid_query for limit={invalid_limit}, got {result:?}"
            );
        }

        for tampered_cursor in [
            "not-base64!!!",
            "e30",
            "../../../../etc/passwd",
            "eyJvZmZzZXQiOi0xfQ",
        ] {
            let query = ReconciliationQuery {
                limit: 30,
                cursor: Some(tampered_cursor.into()),
                ..ReconciliationQuery::default()
            };
            let result = reconciliation_diff(
                &stores.ledger,
                &stores.reconcile,
                &stores.reconcile,
                &stores.ledger,
                &stores.prices,
                &query,
            )
            .await;
            assert!(
                matches!(result, Err(AppError::InvalidQuery(_))),
                "expected invalid_query for tampered cursor {tampered_cursor:?}, got {result:?}"
            );
        }

        let valid = reconciliation_diff(
            &stores.ledger,
            &stores.reconcile,
            &stores.reconcile,
            &stores.ledger,
            &stores.prices,
            &ReconciliationQuery {
                limit: 30,
                ..ReconciliationQuery::default()
            },
        )
        .await
        .unwrap_or_else(|error| panic!("valid diff failed: {error:?}"));
        let serialized = serde_json::to_string(&valid)
            .unwrap_or_else(|error| panic!("serialize failed: {error}"));
        assert!(!serialized.contains("never-expose-raw-jsonb"));
        assert!(!serialized.contains("synthetic_secret_raw"));
    });
}

#[test]
fn proposal_creation_enforces_fifty_limit_unknown_fingerprints_and_g4_conflict_without_writing_events()
 {
    block_on(async {
        let stores = seeded_reconcile_store(55).await;

        let open_count = count_open_reconciliation_findings(
            &stores.ledger,
            &stores.reconcile,
            &stores.reconcile,
            &stores.ledger,
            &stores.prices,
        )
        .await
        .unwrap_or_else(|error| panic!("open count failed: {error:?}"));
        assert_eq!(open_count, 55);

        let page_one = reconciliation_diff(
            &stores.ledger,
            &stores.reconcile,
            &stores.reconcile,
            &stores.ledger,
            &stores.prices,
            &ReconciliationQuery {
                limit: 30,
                ..ReconciliationQuery::default()
            },
        )
        .await
        .unwrap_or_else(|error| panic!("page one failed: {error:?}"));
        let page_two = reconciliation_diff(
            &stores.ledger,
            &stores.reconcile,
            &stores.reconcile,
            &stores.ledger,
            &stores.prices,
            &ReconciliationQuery {
                limit: 30,
                cursor: page_one.next_cursor.clone(),
                ..ReconciliationQuery::default()
            },
        )
        .await
        .unwrap_or_else(|error| panic!("page two failed: {error:?}"));
        let all_fingerprints: Vec<String> = page_one
            .findings
            .iter()
            .chain(page_two.findings.iter())
            .map(|finding| finding.fingerprint.clone())
            .collect();
        assert_eq!(all_fingerprints.len(), 55);

        let empty_result = draft_proposals_from_findings(
            &stores.ledger,
            &stores.reconcile,
            &stores.reconcile,
            &stores.ledger,
            &stores.prices,
            &FixedClock,
            &[],
            None,
        )
        .await;
        assert!(matches!(empty_result, Err(AppError::InvalidQuery(_))));

        let over_limit = &all_fingerprints[..=MAX_RECONCILIATION_PROPOSAL_FINDINGS];
        let over_limit_result = draft_proposals_from_findings(
            &stores.ledger,
            &stores.reconcile,
            &stores.reconcile,
            &stores.ledger,
            &stores.prices,
            &FixedClock,
            over_limit,
            None,
        )
        .await;
        assert!(
            matches!(over_limit_result, Err(AppError::InvalidQuery(_))),
            "expected >50 fingerprints rejection, got {over_limit_result:?}"
        );

        for forged in ["", "   ", &"f".repeat(64), "not-a-hex-fingerprint"] {
            let forged_result = draft_proposals_from_findings(
                &stores.ledger,
                &stores.reconcile,
                &stores.reconcile,
                &stores.ledger,
                &stores.prices,
                &FixedClock,
                &[forged.to_owned()],
                None,
            )
            .await;
            assert!(
                forged_result.is_err(),
                "expected forged fingerprint {forged:?} to fail"
            );
        }

        let chosen = vec![all_fingerprints[0].clone()];
        let created = draft_proposals_from_findings(
            &stores.ledger,
            &stores.reconcile,
            &stores.reconcile,
            &stores.ledger,
            &stores.prices,
            &FixedClock,
            &chosen,
            Some("made-up reconciliation rationale"),
        )
        .await
        .unwrap_or_else(|error| panic!("create proposal failed: {error:?}"));

        let duplicate = draft_proposals_from_findings(
            &stores.ledger,
            &stores.reconcile,
            &stores.reconcile,
            &stores.ledger,
            &stores.prices,
            &FixedClock,
            &chosen,
            None,
        )
        .await;
        assert!(
            matches!(duplicate, Err(AppError::ProposalConflict { .. })),
            "expected G4 ProposalConflict on duplicate pending finding, got {duplicate:?}"
        );

        let refreshed = reconciliation_diff(
            &stores.ledger,
            &stores.reconcile,
            &stores.reconcile,
            &stores.ledger,
            &stores.prices,
            &ReconciliationQuery {
                limit: 30,
                ..ReconciliationQuery::default()
            },
        )
        .await
        .unwrap_or_else(|error| panic!("refreshed diff failed: {error:?}"));
        let pending_finding = refreshed
            .findings
            .iter()
            .find(|finding| finding.fingerprint == chosen[0])
            .unwrap_or_else(|| panic!("finding missing after proposal creation"));
        assert!(!pending_finding.proposable);
        assert_eq!(
            pending_finding.pending_proposal_batch_id,
            Some(created.batch_id)
        );

        let stored_events = stores
            .ledger
            .load_all()
            .await
            .unwrap_or_else(|error| panic!("load_all failed: {error:?}"));
        assert_eq!(stored_events.len(), 1);

        let stored_batch = stores
            .ledger
            .load_batch(created.batch_id)
            .await
            .unwrap_or_else(|error| panic!("load_batch failed: {error:?}"));
        assert_eq!(stored_batch.len(), 1);
    });
}

#[test]
fn statement_csv_import_rejects_oversized_non_utf8_and_abusive_rows_and_strips_binance_user_id() {
    block_on(async {
        let store = InMemoryReconciliationStore::default();

        let oversized = vec![b'a'; MAX_STATEMENT_CSV_BYTES + 1];
        let oversized_result = import_exchange_statement_csv(
            &store,
            &FixedClock,
            &oversized,
            StatementCsvPreset::Auto,
        )
        .await;
        assert!(
            matches!(
                oversized_result,
                Err(AppError::Import(ref failure)) if failure.code == ImportErrorCode::CsvTooLarge
            ),
            "expected CsvTooLarge, got {oversized_result:?}"
        );

        let invalid_utf8 = [0xFF_u8, 0xFE, 0x00, 0x01];
        let utf8_result = import_exchange_statement_csv(
            &store,
            &FixedClock,
            &invalid_utf8,
            StatementCsvPreset::Auto,
        )
        .await;
        assert!(
            matches!(
                utf8_result,
                Err(AppError::Import(ref failure)) if failure.code == ImportErrorCode::CsvNotUtf8
            ),
            "expected CsvNotUtf8, got {utf8_result:?}"
        );

        let negative_qty_csv = concat!(
            "Date(UTC),Pair,Side,Price,Executed,Amount,Fee\n",
            "2026-05-01 10:00:00,AAAUSDT,BUY,10,-2AAA,20USDT,0.02USDT\n"
        );
        let negative_result = import_exchange_statement_csv(
            &store,
            &FixedClock,
            negative_qty_csv.as_bytes(),
            StatementCsvPreset::BinanceSpotHistory,
        )
        .await;
        assert!(
            matches!(negative_result, Err(AppError::Import(_))),
            "expected negative quantity CSV rejection, got {negative_result:?}"
        );

        let binance_statement = concat!(
            "User_ID,UTC_Time,Account,Operation,Coin,Change,Remark\n",
            "9988776655,2026-05-02 10:00:00,Spot,Deposit,AAA,1.5,\n"
        );
        let imported = import_exchange_statement_csv(
            &store,
            &FixedClock,
            binance_statement.as_bytes(),
            StatementCsvPreset::BinanceAllStatements,
        )
        .await
        .unwrap_or_else(|error| panic!("valid binance statement failed: {error:?}"));
        assert_eq!(imported.fills_inserted, 1);

        let fills = store
            .load_fills(Some(ExchangeId::Binance), None, None)
            .await
            .unwrap_or_else(|error| panic!("load_fills failed: {error:?}"));
        assert_eq!(fills.len(), 1);
        let raw_text = fills[0].raw.to_string();
        assert!(!raw_text.contains("9988776655"));
        assert!(!raw_text.contains("User_ID"));
    });
}

#[test]
fn resolution_validation_rejects_malformed_fingerprint_and_empty_or_oversized_note() {
    block_on(async {
        let store = InMemoryReconciliationStore::default();
        let valid_fp = "a".repeat(64);
        let oversized_note = "x".repeat(501);

        for bad_fp in ["", "abc", &"g".repeat(64), &"A".repeat(64)] {
            let result = resolve_reconciliation_finding(
                &store,
                &FixedClock,
                bad_fp,
                ResolutionStatus::Ignored,
                "valid note",
                None,
            )
            .await;
            assert!(
                matches!(result, Err(AppError::InvalidQuery(_))),
                "expected invalid fingerprint {bad_fp:?} rejection, got {result:?}"
            );
        }

        for bad_note in ["", "   ", oversized_note.as_str()] {
            let result = resolve_reconciliation_finding(
                &store,
                &FixedClock,
                &valid_fp,
                ResolutionStatus::Ignored,
                bad_note,
                None,
            )
            .await;
            assert!(
                matches!(result, Err(AppError::InvalidQuery(_))),
                "expected invalid note rejection, got {result:?}"
            );
        }

        let resolved = resolve_reconciliation_finding(
            &store,
            &FixedClock,
            &valid_fp,
            ResolutionStatus::Resolved,
            "fixed externally",
            None,
        )
        .await
        .unwrap_or_else(|error| panic!("valid resolution failed: {error:?}"));
        assert_eq!(resolved.finding_fingerprint, valid_fp);

        let bad_unresolve = unresolve_reconciliation_finding(&store, "invalid-fp").await;
        assert!(matches!(bad_unresolve, Err(AppError::InvalidQuery(_))));

        let removed = unresolve_reconciliation_finding(&store, &valid_fp)
            .await
            .unwrap_or_else(|error| panic!("valid unresolve failed: {error:?}"));
        assert!(removed);
    });
}

struct TempConfigDir {
    path: PathBuf,
}

impl TempConfigDir {
    fn new() -> Self {
        let path = std::env::temp_dir().join(format!("zenith-reconcile-sec-{}", Uuid::new_v4()));
        fs::create_dir_all(&path)
            .unwrap_or_else(|error| panic!("failed to create temp config dir: {error}"));
        Self { path }
    }

    fn path(&self) -> &Path {
        &self.path
    }

    fn enable_demo(&self) {
        fs::write(self.path.join("demo.json"), r#"{"enabled":true}"#)
            .unwrap_or_else(|error| panic!("failed to write demo.json: {error}"));
    }
}

impl Drop for TempConfigDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

#[derive(Default)]
struct FakeBybitStore {
    stored: Mutex<Option<BybitCredentials>>,
    writes: AtomicUsize,
    deletes: AtomicUsize,
}

impl FakeBybitStore {
    fn with_credentials() -> Self {
        let store = Self::default();
        if let Ok(mut slot) = store.stored.lock() {
            *slot = Some(BybitCredentials {
                api_key: SecretString::from("madeup-key-01".to_owned()),
                api_secret: SecretString::from("madeup-secret-01".to_owned()),
            });
        }
        store
    }

    fn write_count(&self) -> usize {
        self.writes.load(Ordering::SeqCst)
    }

    fn delete_count(&self) -> usize {
        self.deletes.load(Ordering::SeqCst)
    }
}

impl BybitCredentialsStore for FakeBybitStore {
    fn read_bybit(&self) -> Result<Option<BybitCredentials>, CommandError> {
        let guard = self
            .stored
            .lock()
            .unwrap_or_else(|poison| poison.into_inner());
        Ok(guard.clone())
    }

    fn write_bybit(&self, credentials: &BybitCredentials) -> Result<(), CommandError> {
        self.writes.fetch_add(1, Ordering::SeqCst);
        let mut guard = self
            .stored
            .lock()
            .unwrap_or_else(|poison| poison.into_inner());
        *guard = Some(credentials.clone());
        Ok(())
    }

    fn delete_bybit(&self) -> Result<(), CommandError> {
        self.deletes.fetch_add(1, Ordering::SeqCst);
        let mut guard = self
            .stored
            .lock()
            .unwrap_or_else(|poison| poison.into_inner());
        *guard = None;
        Ok(())
    }
}

struct FakeExchangeSource {
    key_info: Result<ExchangeApiKeyInfo, ExchangeErrorKind>,
    fail_fetch: bool,
    enable_demo_dir: Option<PathBuf>,
}

impl ExchangeSource for FakeExchangeSource {
    fn exchange(&self) -> ExchangeId {
        ExchangeId::Bybit
    }

    async fn verify_read_only_key(
        &self,
        _now: DateTime<Utc>,
    ) -> Result<ExchangeApiKeyInfo, AppError> {
        if let Some(dir) = &self.enable_demo_dir {
            fs::write(dir.join("demo.json"), r#"{"enabled":true}"#)
                .unwrap_or_else(|error| panic!("failed to flip demo mode: {error}"));
        }
        match &self.key_info {
            Ok(info) => Ok(info.clone()),
            Err(kind) => Err(AppError::Exchange(ExchangeClientError::new(
                *kind,
                "synthetic-detail-secret",
            ))),
        }
    }

    async fn fetch_fills(
        &self,
        _from: DateTime<Utc>,
        _to: DateTime<Utc>,
        _sleeper: &impl Sleeper,
        _progress: &impl SyncProgressSink,
    ) -> Result<ExchangeSyncBatch, AppError> {
        if self.fail_fetch {
            return Err(AppError::Exchange(ExchangeClientError::new(
                ExchangeErrorKind::Network,
                "synthetic-network-failure",
            )));
        }
        Ok(ExchangeSyncBatch {
            fills: Vec::new(),
            coverage: Vec::new(),
            failure: None,
        })
    }

    async fn fetch_wallet_balances(
        &self,
        _now: DateTime<Utc>,
        _sleeper: &impl Sleeper,
        _progress: &impl SyncProgressSink,
    ) -> Result<Vec<WalletBalanceSnapshot>, AppError> {
        Ok(Vec::new())
    }
}

struct FakeConnector {
    calls: AtomicUsize,
    key_info: Result<ExchangeApiKeyInfo, ExchangeErrorKind>,
    fail_fetch: bool,
    enable_demo_dir: Option<PathBuf>,
}

impl FakeConnector {
    fn returning(key_info: Result<ExchangeApiKeyInfo, ExchangeErrorKind>) -> Self {
        Self {
            calls: AtomicUsize::new(0),
            key_info,
            fail_fetch: false,
            enable_demo_dir: None,
        }
    }

    fn call_count(&self) -> usize {
        self.calls.load(Ordering::SeqCst)
    }
}

impl BybitConnector for FakeConnector {
    type Source = FakeExchangeSource;

    fn connect(&self, _credentials: BybitCredentials) -> Result<Self::Source, CommandError> {
        self.calls.fetch_add(1, Ordering::SeqCst);
        Ok(FakeExchangeSource {
            key_info: self.key_info.clone(),
            fail_fetch: self.fail_fetch,
            enable_demo_dir: self.enable_demo_dir.clone(),
        })
    }
}

struct InstantSleeper;

impl Sleeper for InstantSleeper {
    async fn sleep(&self, _duration: StdDuration) {}
}

fn valid_key_info() -> ExchangeApiKeyInfo {
    ExchangeApiKeyInfo {
        exchange: ExchangeId::Bybit,
        read_only: true,
        is_unified_account: true,
        expires_at: Some(parse_utc("2027-01-01T00:00:00Z")),
        expires_soon: false,
        has_ip_restriction: true,
    }
}

#[test]
fn exchange_status_hides_real_key_metadata_last_sync_and_active_sync_in_demo_mode() {
    let config = TempConfigDir::new();
    let keys = FakeBybitStore::with_credentials();
    let verified_at = parse_utc("2026-05-01T10:00:00Z");
    let last_sync_at = parse_utc("2026-05-09T15:00:00Z");
    save_file(
        config.path(),
        &ExchangeFile {
            bybit: Some(KeyMetadata::verified(&valid_key_info(), verified_at)),
            last_sync_at: Some(last_sync_at),
        },
    )
    .unwrap_or_else(|error| panic!("save exchange.json failed: {error:?}"));

    let tracker = SyncTracker::default();
    let _guard = tracker
        .begin(parse_utc("2026-05-10T11:59:00Z"))
        .unwrap_or_else(|error| panic!("begin sync failed: {error:?}"));
    tracker.record(SyncProgress {
        stream: SyncStream::SpotExecutions,
        slice_index: 2,
        slice_total: 5,
    });

    config.enable_demo();
    let status = exchange_status(
        config.path(),
        &keys,
        &tracker,
        &ExchangeData::default(),
        FixedClock.now(),
    )
    .unwrap_or_else(|error| panic!("exchange_status failed: {error:?}"));

    assert!(status.demo_blocked);
    assert!(status.bybit_configured);
    assert!(!status.sync_in_progress);
    assert_eq!(status.sync_started_at, None);
    assert_eq!(status.sync_progress, None);
    assert_eq!(status.key_info, None);
    assert_eq!(status.last_sync_at, None);
}

#[test]
fn verify_and_store_key_enforces_demo_guard_read_only_unified_expiry_and_toctou_demo_check() {
    block_on(async {
        let key = SecretString::from("madeup-key-01".to_owned());
        let secret = SecretString::from("madeup-secret-01".to_owned());

        let demo_config = TempConfigDir::new();
        demo_config.enable_demo();
        let demo_keys = FakeBybitStore::default();
        let demo_connector = FakeConnector::returning(Ok(valid_key_info()));
        let demo_error = verify_and_store_key(
            demo_config.path(),
            &demo_keys,
            &demo_connector,
            &FixedClock,
            &key,
            &secret,
        )
        .await
        .err()
        .unwrap_or_else(|| panic!("expected demo mode rejection"));
        assert_eq!(demo_error.kind, CommandErrorKind::DemoMode);
        assert_eq!(demo_connector.call_count(), 0);
        assert_eq!(demo_keys.write_count(), 0);

        let rejection_cases = [
            (
                ExchangeApiKeyInfo {
                    read_only: false,
                    ..valid_key_info()
                },
                ExchangeErrorReason::NotReadOnly,
            ),
            (
                ExchangeApiKeyInfo {
                    is_unified_account: false,
                    ..valid_key_info()
                },
                ExchangeErrorReason::NotUnified,
            ),
            (
                ExchangeApiKeyInfo {
                    expires_at: Some(FixedClock.now()),
                    ..valid_key_info()
                },
                ExchangeErrorReason::Expired,
            ),
        ];
        for (info, expected_reason) in rejection_cases {
            let config = TempConfigDir::new();
            let keys = FakeBybitStore::default();
            let connector = FakeConnector::returning(Ok(info));
            let error =
                verify_and_store_key(config.path(), &keys, &connector, &FixedClock, &key, &secret)
                    .await
                    .err()
                    .unwrap_or_else(|| panic!("expected key rejection for {expected_reason:?}"));
            assert_eq!(error.kind, CommandErrorKind::ExchangeKeyRejected);
            assert_eq!(error.exchange_reason, Some(expected_reason));
            assert_eq!(keys.write_count(), 0);
        }

        let toctou_config = TempConfigDir::new();
        let toctou_keys = FakeBybitStore::default();
        let toctou_connector = FakeConnector {
            calls: AtomicUsize::new(0),
            key_info: Ok(valid_key_info()),
            fail_fetch: false,
            enable_demo_dir: Some(toctou_config.path().to_path_buf()),
        };
        let toctou_error = verify_and_store_key(
            toctou_config.path(),
            &toctou_keys,
            &toctou_connector,
            &FixedClock,
            &key,
            &secret,
        )
        .await
        .err()
        .unwrap_or_else(|| panic!("expected TOCTOU demo mode rejection"));
        assert_eq!(toctou_error.kind, CommandErrorKind::DemoMode);
        assert_eq!(toctou_keys.write_count(), 0);
        assert!(!toctou_config.path().join("exchange.json").exists());
    });
}

#[test]
fn parse_credentials_never_echoes_secret_and_delete_key_blocks_demo_mode() {
    let bad_secret_marker = "bad secret with space 9911";
    let bad_key = SecretString::from("madeup-key-01".to_owned());
    let bad_secret = SecretString::from(bad_secret_marker.to_owned());
    let parse_error = parse_credentials(&bad_key, &bad_secret)
        .err()
        .unwrap_or_else(|| panic!("expected parse_credentials failure"));
    assert_eq!(parse_error.kind, CommandErrorKind::InvalidSettings);
    assert!(!parse_error.message.contains(bad_secret_marker));
    assert!(!parse_error.message.contains("9911"));

    let oversized = SecretString::from("a".repeat(129));
    let length_error = parse_credentials(&oversized, &bad_key)
        .err()
        .unwrap_or_else(|| panic!("expected oversized key failure"));
    assert_eq!(length_error.kind, CommandErrorKind::InvalidSettings);
    assert!(!length_error.message.contains("aaaa"));

    let config = TempConfigDir::new();
    config.enable_demo();
    let keys = FakeBybitStore::with_credentials();
    let delete_error = delete_key(config.path(), &keys)
        .err()
        .unwrap_or_else(|| panic!("expected demo delete rejection"));
    assert_eq!(delete_error.kind, CommandErrorKind::DemoMode);
    assert_eq!(keys.delete_count(), 0);
}

#[test]
fn run_bybit_sync_blocks_demo_and_sync_tracker_releases_lock_on_error() {
    block_on(async {
        let range = SyncRange {
            from: parse_utc("2026-05-01T00:00:00Z"),
            to: parse_utc("2026-05-10T00:00:00Z"),
        };
        let demo_config = TempConfigDir::new();
        demo_config.enable_demo();
        let keys = FakeBybitStore::with_credentials();
        let connector = FakeConnector::returning(Ok(valid_key_info()));
        let tracker = SyncTracker::default();
        let store = InMemoryReconciliationStore::default();
        let demo_error = run_bybit_sync(
            demo_config.path(),
            &keys,
            &connector,
            &tracker,
            &store,
            &FixedClock,
            &InstantSleeper,
            SyncRange {
                from: range.from,
                to: range.to,
            },
            |_| {},
        )
        .await
        .err()
        .unwrap_or_else(|| panic!("expected demo sync rejection"));
        assert_eq!(demo_error.kind, CommandErrorKind::DemoMode);
        assert_eq!(connector.call_count(), 0);
        assert!(tracker.current().is_none());

        let active_guard = tracker
            .begin(FixedClock.now())
            .unwrap_or_else(|error| panic!("first begin failed: {error:?}"));
        let second_error = tracker
            .begin(FixedClock.now())
            .err()
            .unwrap_or_else(|| panic!("expected single-flight SyncInProgress"));
        assert_eq!(second_error.kind, CommandErrorKind::SyncInProgress);
        drop(active_guard);
        assert!(tracker.current().is_none());

        let live_config = TempConfigDir::new();
        let failing_connector = FakeConnector {
            calls: AtomicUsize::new(0),
            key_info: Ok(valid_key_info()),
            fail_fetch: true,
            enable_demo_dir: None,
        };
        let fetch_error = run_bybit_sync(
            live_config.path(),
            &keys,
            &failing_connector,
            &tracker,
            &store,
            &FixedClock,
            &InstantSleeper,
            range,
            |_| {},
        )
        .await
        .err()
        .unwrap_or_else(|| panic!("expected network error"));
        assert_eq!(fetch_error.kind, CommandErrorKind::ExchangeUnavailable);
        assert!(tracker.current().is_none());
    });
}

#[test]
fn ipc_boundary_seams_enforce_fingerprints_limit_unknown_fields_and_restore_rules() {
    block_on(async {
        let empty = proposal_fingerprints(Vec::new())
            .err()
            .unwrap_or_else(|| panic!("expected empty fingerprints failure"));
        assert_eq!(empty.kind, CommandErrorKind::InvalidQuery);

        let blank = proposal_fingerprints(vec!["   ".to_owned()])
            .err()
            .unwrap_or_else(|| panic!("expected blank fingerprint failure"));
        assert_eq!(blank.kind, CommandErrorKind::InvalidQuery);

        let duplicate = proposal_fingerprints(vec!["abc".to_owned(), " abc ".to_owned()])
            .err()
            .unwrap_or_else(|| panic!("expected duplicate fingerprint failure"));
        assert_eq!(duplicate.kind, CommandErrorKind::InvalidQuery);

        let fifty_one: Vec<String> = (0..=MAX_RECONCILIATION_PROPOSAL_FINDINGS)
            .map(|index| format!("{index:064x}"))
            .collect();
        let too_many = proposal_fingerprints(fifty_one)
            .err()
            .unwrap_or_else(|| panic!("expected >50 fingerprints failure"));
        assert_eq!(too_many.kind, CommandErrorKind::InvalidQuery);

        let unknown_field =
            serde_json::from_str::<ReconciliationQueryInput>(r#"{"limit":10,"rogue":"x"}"#);
        assert!(unknown_field.is_err());

        for bad_limit in [0_u32, 31_u32, 100_u32] {
            let error = reconciliation_query(ReconciliationQueryInput {
                limit: Some(bad_limit),
                ..ReconciliationQueryInput::default()
            })
            .err()
            .unwrap_or_else(|| panic!("expected invalid limit {bad_limit}"));
            assert_eq!(error.kind, CommandErrorKind::InvalidQuery);
        }

        let services = ReconcileServices::new();
        let statement_dir = std::env::temp_dir().join("madeup-dir");
        let first_path = statement_dir.join("first-statement.csv");
        let second_path = statement_dir.join("second-statement.csv");
        let shown = services.remember(Some(first_path.clone())).await;
        assert_eq!(shown.as_deref(), Some("first-statement.csv"));
        let taken = services
            .take()
            .await
            .unwrap_or_else(|error| panic!("take failed: {error:?}"));
        assert_eq!(taken, first_path);
        assert!(services.take().await.is_err());

        services.restore(first_path.clone()).await;
        let retaken = services
            .take()
            .await
            .unwrap_or_else(|error| panic!("retake after restore failed: {error:?}"));
        assert_eq!(retaken, first_path);

        let _ = services.remember(Some(second_path.clone())).await;
        services.restore(first_path).await;
        let preserved = services
            .take()
            .await
            .unwrap_or_else(|error| panic!("preserved take failed: {error:?}"));
        assert_eq!(preserved, second_path);
    });
}

#[test]
fn command_error_maps_exchange_failures_without_leaking_raw_detail() {
    let secret_detail = "https://api.bybit.com/v5?sign=leak-secret-9988";
    let cases = [
        (
            ExchangeErrorKind::KeyNotReadOnly,
            CommandErrorKind::ExchangeKeyRejected,
            Some(ExchangeErrorReason::NotReadOnly),
        ),
        (
            ExchangeErrorKind::KeyWithdrawPermission,
            CommandErrorKind::ExchangeKeyRejected,
            Some(ExchangeErrorReason::WithdrawPermission),
        ),
        (
            ExchangeErrorKind::KeyExpired,
            CommandErrorKind::ExchangeKeyRejected,
            Some(ExchangeErrorReason::Expired),
        ),
        (
            ExchangeErrorKind::AccountNotUnified,
            CommandErrorKind::ExchangeKeyRejected,
            Some(ExchangeErrorReason::NotUnified),
        ),
        (
            ExchangeErrorKind::ClockSkew,
            CommandErrorKind::ExchangeAuth,
            Some(ExchangeErrorReason::ClockSkew),
        ),
        (
            ExchangeErrorKind::Auth,
            CommandErrorKind::ExchangeAuth,
            Some(ExchangeErrorReason::Rejected),
        ),
        (
            ExchangeErrorKind::RateLimited,
            CommandErrorKind::ExchangeRateLimited,
            None,
        ),
        (
            ExchangeErrorKind::Network,
            CommandErrorKind::ExchangeUnavailable,
            None,
        ),
        (
            ExchangeErrorKind::ResponseTooLarge,
            CommandErrorKind::ExchangeUnavailable,
            None,
        ),
    ];

    for (exchange_kind, expected_kind, expected_reason) in cases {
        let mapped = CommandError::from(AppError::Exchange(ExchangeClientError::new(
            exchange_kind,
            secret_detail,
        )));
        assert_eq!(mapped.kind, expected_kind);
        assert_eq!(mapped.exchange_reason, expected_reason);
        assert!(!mapped.message.contains("bybit.com"));
        assert!(!mapped.message.contains("leak-secret-9988"));
    }
}
