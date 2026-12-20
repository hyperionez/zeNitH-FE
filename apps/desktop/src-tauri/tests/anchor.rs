use std::{
    fs,
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
};

use adapter_secrets::{ExposeSecret, SecretString};
use chrono::{DateTime, TimeDelta, TimeZone, Utc};
use ledger_app::{
    AnchorConfig, AnchorCycleOutcome, AnchorDueReason, AnchorFailure, AnchorFailureKind, AnchorKey,
    AnchorOverview, AnchorRecord, AnchorStatus, AppError, ChainErrorKind, ContractAddress,
    FORECAST_STREAM, LEDGER_STREAM, LedgerTamper,
};
use zenith_desktop_lib::{
    anchor::{
        AUTO_RETRY_AFTER_MINUTES, AnchorServices, RunFailure, config_from_input,
        dto::{
            AnchorBatchDto, AnchorBatchFailure, AnchorBatchStatus, AnchorDue, AnchorRunResult,
            AnchorSettingsInput, SignerDto, SignerKeyState, TESTNET_CHAIN_ID, TESTNET_EXPLORER,
            explorer_tx_url, is_explorer_tx_url,
        },
        files::{
            DEPLOYMENT_INVALID, KEY_FILE_NOT_SET, KEY_FILE_UNREADABLE, KEY_MISSING, load_env_file,
            parse_deployment, read_deployment, read_signer_key, save_env_file, signer_key_error,
            signer_key_from_env,
        },
        forecasts_due, run_dto, should_start_automatically, signer_status, status_from_overview,
        with_forecast_due,
    },
    error::{CommandError, CommandErrorKind, anchor_failure},
};

const TEST_CONTRACT: &str = "0x1111111111111111111111111111111111111111";
const TEST_RPC: &str = "https://rpc.example.test/evm";
const ANVIL_KEY_ZERO: &str = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const ANVIL_ADDR_ZERO: &str = "0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266";

static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

struct TempDir {
    path: PathBuf,
}

impl TempDir {
    fn new(prefix: &str) -> Self {
        let unique = TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
        let path =
            std::env::temp_dir().join(format!("zenith-{prefix}-{}-{unique}", std::process::id()));
        fs::create_dir_all(&path).unwrap_or_else(|error| panic!("create temp dir failed: {error}"));
        Self { path }
    }

    fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

fn utc(year: i32, month: u32, day: u32, hour: u32, minute: u32, second: u32) -> DateTime<Utc> {
    Utc.with_ymd_and_hms(year, month, day, hour, minute, second)
        .single()
        .unwrap_or_else(|| panic!("invalid timestamp"))
}

fn test_config() -> AnchorConfig {
    AnchorConfig {
        rpc_url: TEST_RPC.to_owned(),
        chain_id: TESTNET_CHAIN_ID,
        contract: TEST_CONTRACT
            .parse::<ContractAddress>()
            .unwrap_or_else(|error| panic!("invalid contract: {error}")),
        perp_indices: vec![0, 3],
    }
}

fn base_overview() -> AnchorOverview {
    AnchorOverview {
        config: Some(test_config()),
        batches: vec![],
        ledger_head_seq: 5,
        anchored_to_seq: 2,
        unanchored_events: 3,
        oldest_unanchored_at: Some(utc(2026, 6, 10, 8, 0, 0)),
        next_due_at: Some(utc(2026, 6, 11, 8, 0, 0)),
        due: Some(AnchorDueReason::Age),
        tamper: None,
    }
}

fn sample_record(
    chain_id: u64,
    batch_id: u64,
    status: AnchorStatus,
    error: Option<&str>,
) -> AnchorRecord {
    AnchorRecord {
        key: AnchorKey {
            chain_id,
            contract: TEST_CONTRACT
                .parse::<ContractAddress>()
                .unwrap_or_else(|error| panic!("invalid contract: {error}")),
            stream: LEDGER_STREAM,
            batch_id,
        },
        from_seq: 1,
        to_seq: 5,
        merkle_root: [0x11; 32],
        head_hash: [0x22; 32],
        tx_hash: Some([0xaa; 32]),
        block_number: Some(1234),
        block_time: Some(utc(2026, 6, 10, 9, 0, 0)),
        status,
        error: error.map(str::to_owned),
        created_at: utc(2026, 6, 10, 8, 59, 0),
    }
}

#[test]
fn every_anchor_failure_kind_maps_to_expected_command_error_without_leaking_detail() {
    let secret = ANVIL_KEY_ZERO;
    let cases = [
        (
            AnchorFailureKind::NotConfigured,
            CommandErrorKind::Anchor,
            "anchoring is not configured",
        ),
        (
            AnchorFailureKind::InvalidConfig,
            CommandErrorKind::Anchor,
            "anchoring settings are not valid",
        ),
        (
            AnchorFailureKind::Busy,
            CommandErrorKind::Anchor,
            "another anchor cycle is running",
        ),
        (
            AnchorFailureKind::Alarm,
            CommandErrorKind::AnchorAlarm,
            "pre-anchor check failed",
        ),
        (
            AnchorFailureKind::NotAnchored,
            CommandErrorKind::Anchor,
            "event is not anchored yet",
        ),
        (
            AnchorFailureKind::InvalidProof,
            CommandErrorKind::Anchor,
            "proof package is not valid",
        ),
        (
            AnchorFailureKind::Chain(ChainErrorKind::Network),
            CommandErrorKind::Anchor,
            "blockchain RPC is unreachable",
        ),
        (
            AnchorFailureKind::Chain(ChainErrorKind::RateLimited),
            CommandErrorKind::Anchor,
            "blockchain RPC is rate limiting requests",
        ),
        (
            AnchorFailureKind::Chain(ChainErrorKind::Reverted),
            CommandErrorKind::Anchor,
            "anchor transaction was reverted",
        ),
        (
            AnchorFailureKind::Chain(ChainErrorKind::WrongChain),
            CommandErrorKind::Anchor,
            "RPC is on a different chain",
        ),
        (
            AnchorFailureKind::Chain(ChainErrorKind::MissingSigner),
            CommandErrorKind::Anchor,
            "signer key is missing or invalid",
        ),
        (
            AnchorFailureKind::Chain(ChainErrorKind::Malformed),
            CommandErrorKind::Anchor,
            "blockchain RPC returned unexpected data",
        ),
    ];

    for (failure_kind, expected_kind, expected_message) in cases {
        let direct = anchor_failure(failure_kind);
        assert_eq!(direct.kind, expected_kind);
        assert_eq!(direct.message, expected_message);

        let from_app = CommandError::from(AppError::Anchor(AnchorFailure::new(
            failure_kind,
            format!("internal detail with secret {secret}"),
        )));
        assert_eq!(from_app, direct);
        assert!(!from_app.message.contains(secret));
        assert_eq!(from_app.reason, None);
        assert_eq!(from_app.seq, None);
        assert_eq!(from_app.retry_after_seconds, None);
        assert_eq!(from_app.exchange_reason, None);
    }
}

#[test]
fn anchor_error_kinds_serialize_as_snake_case() {
    assert_eq!(
        serde_json::to_value(CommandErrorKind::Anchor)
            .unwrap_or_else(|error| panic!("serialize Anchor failed: {error}")),
        "anchor"
    );
    assert_eq!(
        serde_json::to_value(CommandErrorKind::AnchorAlarm)
            .unwrap_or_else(|error| panic!("serialize AnchorAlarm failed: {error}")),
        "anchor_alarm"
    );
}

#[test]
fn should_start_automatically_enforces_every_precondition_and_retry_window() {
    let now = utc(2026, 6, 10, 12, 0, 0);
    let ready = base_overview();
    assert!(should_start_automatically(
        &ready, true, false, false, None, now
    ));

    let no_config = AnchorOverview {
        config: None,
        ..base_overview()
    };
    assert!(!should_start_automatically(
        &no_config, true, false, false, None, now
    ));

    let tampered = AnchorOverview {
        tamper: Some(LedgerTamper {
            seq: Some(2),
            reason: "chain hash mismatch".to_owned(),
        }),
        ..base_overview()
    };
    assert!(!should_start_automatically(
        &tampered, true, false, false, None, now
    ));

    assert!(!should_start_automatically(
        &ready, false, false, false, None, now
    ));
    assert!(!should_start_automatically(
        &ready, true, false, true, None, now
    ));

    let not_due = AnchorOverview {
        due: None,
        ..base_overview()
    };
    assert!(!should_start_automatically(
        &not_due, true, false, false, None, now
    ));
    assert!(should_start_automatically(
        &not_due, true, true, false, None, now
    ));

    let by_count = AnchorOverview {
        due: Some(AnchorDueReason::EventCount),
        ..base_overview()
    };
    assert!(should_start_automatically(
        &by_count, true, false, false, None, now
    ));

    let too_recent = now - TimeDelta::minutes(AUTO_RETRY_AFTER_MINUTES) + TimeDelta::seconds(1);
    let exact_retry = now - TimeDelta::minutes(AUTO_RETRY_AFTER_MINUTES);
    let clock_skew_future = now + TimeDelta::minutes(5);
    assert!(!should_start_automatically(
        &ready,
        true,
        false,
        false,
        Some(too_recent),
        now
    ));
    assert!(should_start_automatically(
        &ready,
        true,
        false,
        false,
        Some(exact_retry),
        now
    ));
    assert!(!should_start_automatically(
        &ready,
        true,
        false,
        false,
        Some(clock_skew_future),
        now
    ));
}

#[test]
fn run_failure_extracts_alarm_only_for_anchor_alarm_errors() {
    let alarm_failure = RunFailure::from(AppError::Anchor(AnchorFailure::new(
        AnchorFailureKind::Alarm,
        "merkle root mismatch on chain",
    )));
    assert_eq!(alarm_failure.error.kind, CommandErrorKind::AnchorAlarm);
    assert_eq!(
        alarm_failure.alarm.as_deref(),
        Some("merkle root mismatch on chain")
    );

    let network_failure = RunFailure::from(AppError::Anchor(AnchorFailure::new(
        AnchorFailureKind::Chain(ChainErrorKind::Network),
        "connection refused",
    )));
    assert_eq!(network_failure.error.kind, CommandErrorKind::Anchor);
    assert_eq!(network_failure.alarm, None);

    let from_command = RunFailure::from(CommandError::new(
        CommandErrorKind::Anchor,
        KEY_FILE_NOT_SET,
    ));
    assert_eq!(from_command.error.message, KEY_FILE_NOT_SET);
    assert_eq!(from_command.alarm, None);
}

#[test]
fn run_dto_maps_all_cycle_outcomes_and_failures() {
    let at = utc(2026, 6, 10, 14, 30, 0);

    let nothing = run_dto(
        at,
        &Ok(AnchorCycleOutcome::NothingToAnchor {
            synced_batches: 0,
            last_batch_id: 2,
            last_to_seq: 10,
        }),
    );
    assert_eq!(nothing.result, AnchorRunResult::NothingToAnchor);
    assert_eq!(nothing.batch_id, None);
    assert_eq!(nothing.error, None);

    let submitted = run_dto(
        at,
        &Ok(AnchorCycleOutcome::Submitted {
            batch_id: 3,
            tx_hash: [0xab; 32],
            synced_batches: 0,
        }),
    );
    assert_eq!(submitted.result, AnchorRunResult::Submitted);
    assert_eq!(submitted.batch_id, Some(3));
    assert_eq!(submitted.error, None);

    let confirmed = run_dto(
        at,
        &Ok(AnchorCycleOutcome::Confirmed {
            batch_id: 4,
            from_seq: 16,
            to_seq: 20,
            block_number: 555,
            synced_batches: 1,
        }),
    );
    assert_eq!(confirmed.result, AnchorRunResult::Confirmed);
    assert_eq!(confirmed.batch_id, Some(4));
    assert_eq!(confirmed.error, None);

    let failure = RunFailure::from(AppError::Anchor(AnchorFailure::new(
        AnchorFailureKind::Chain(ChainErrorKind::Reverted),
        "BadBatchId",
    )));
    let failed = run_dto(at, &Err(failure.clone()));
    assert_eq!(failed.result, AnchorRunResult::Failed);
    assert_eq!(failed.batch_id, None);
    assert_eq!(failed.error, Some(failure.error));
}

#[test]
fn anchor_services_tracks_running_guard_alarm_lifecycle_and_ignores_stale_generations() {
    tauri::async_runtime::block_on(async {
        let services = AnchorServices::new();
        let now = utc(2026, 6, 10, 12, 0, 0);

        assert!(!services.is_running());
        let guard = services
            .try_begin()
            .unwrap_or_else(|| panic!("first try_begin should succeed"));
        assert!(services.is_running());
        assert!(services.try_begin().is_none());
        drop(guard);
        assert!(!services.is_running());

        let gen0 = services.generation().await;
        services.note_auto_attempt(gen0, now).await;
        assert_eq!(services.last_auto_attempt().await, Some(now));

        let alarm_err = RunFailure::from(AppError::Anchor(AnchorFailure::new(
            AnchorFailureKind::Alarm,
            "db differs from chain",
        )));
        services.record(gen0, now, Err(alarm_err)).await;
        assert!(services.has_alarm().await);

        let net_err = RunFailure::from(AppError::Anchor(AnchorFailure::new(
            AnchorFailureKind::Chain(ChainErrorKind::Network),
            "timeout",
        )));
        services
            .record(gen0, now + TimeDelta::minutes(5), Err(net_err))
            .await;
        assert!(services.has_alarm().await);

        let signer = SignerDto {
            env_file: None,
            state: SignerKeyState::NotSet,
            address: None,
        };
        let overview = base_overview();
        let status_with_cycle_alarm =
            status_from_overview(&overview, signer.clone(), false, &services, now).await;
        assert_eq!(
            status_with_cycle_alarm
                .alarm
                .as_ref()
                .map(|alarm| (alarm.seq, alarm.detail.as_str())),
            Some((None, "db differs from chain"))
        );
        assert_eq!(
            status_with_cycle_alarm
                .last_run
                .as_ref()
                .map(|run| run.result),
            Some(AnchorRunResult::Failed)
        );
        assert_eq!(status_with_cycle_alarm.due, Some(AnchorDue::Age));

        let tampered_overview = AnchorOverview {
            tamper: Some(LedgerTamper {
                seq: Some(3),
                reason: "local hash mismatch".to_owned(),
            }),
            ..base_overview()
        };
        let status_tamper_precedence =
            status_from_overview(&tampered_overview, signer.clone(), true, &services, now).await;
        assert!(status_tamper_precedence.demo);
        assert_eq!(
            status_tamper_precedence
                .alarm
                .as_ref()
                .map(|alarm| (alarm.seq, alarm.detail.as_str())),
            Some((Some(3), "local hash mismatch"))
        );

        services
            .record(
                gen0,
                now + TimeDelta::minutes(10),
                Ok(AnchorCycleOutcome::NothingToAnchor {
                    synced_batches: 0,
                    last_batch_id: 1,
                    last_to_seq: 5,
                }),
            )
            .await;
        assert!(!services.has_alarm().await);

        services.forget().await;
        let gen1 = services.generation().await;
        assert_eq!(gen1, gen0 + 1);
        assert_eq!(services.last_auto_attempt().await, None);
        assert!(!services.has_alarm().await);

        services
            .note_auto_attempt(gen0, now + TimeDelta::minutes(20))
            .await;
        assert_eq!(services.last_auto_attempt().await, None);

        services
            .record(
                gen0,
                now + TimeDelta::minutes(20),
                Err(RunFailure::from(AppError::Anchor(AnchorFailure::new(
                    AnchorFailureKind::Alarm,
                    "stale generation alarm",
                )))),
            )
            .await;
        assert!(!services.has_alarm().await);
        let after_stale = status_from_overview(&overview, signer, false, &services, now).await;
        assert_eq!(after_stale.alarm, None);
        assert_eq!(after_stale.last_run, None);
    });
}

#[test]
fn signer_key_from_env_parses_export_quotes_comments_and_empty_values() {
    let extract = |content: &str| {
        signer_key_from_env(&SecretString::from(content.to_owned()))
            .map(|secret| secret.expose_secret().to_owned())
    };

    assert_eq!(
        extract(&format!("DEPLOYER_PRIVATE_KEY={ANVIL_KEY_ZERO}")).as_deref(),
        Some(ANVIL_KEY_ZERO)
    );
    assert_eq!(
        extract(&format!(
            "export DEPLOYER_PRIVATE_KEY = \"{ANVIL_KEY_ZERO}\" # comment"
        ))
        .as_deref(),
        Some(ANVIL_KEY_ZERO)
    );
    assert_eq!(
        extract(&format!(
            "  export   DEPLOYER_PRIVATE_KEY=' {ANVIL_KEY_ZERO} '  "
        ))
        .as_deref(),
        Some(ANVIL_KEY_ZERO)
    );
    assert_eq!(
        extract(&format!(
            "DEPLOYER_PRIVATE_KEY={ANVIL_KEY_ZERO}#inline-no-space"
        ))
        .as_deref(),
        Some(ANVIL_KEY_ZERO)
    );
    assert_eq!(
        extract(&format!(
            "# DEPLOYER_PRIVATE_KEY=0xdead\nOTHER_KEY=123\nDEPLOYER_PRIVATE_KEY=# placeholder\nDEPLOYER_PRIVATE_KEY=   \nDEPLOYER_PRIVATE_KEY={ANVIL_KEY_ZERO}\n"
        ))
        .as_deref(),
        Some(ANVIL_KEY_ZERO)
    );
    assert_eq!(extract("DEPLOYER_PRIVATE_KEY="), None);
    assert_eq!(extract("DEPLOYER_PRIVATE_KEY=\"   \""), None);
    assert_eq!(extract("DEPLOYER_PRIVATE_KEY=# only comment"), None);
    assert_eq!(extract("# DEPLOYER_PRIVATE_KEY=0x1234"), None);
}

#[test]
fn env_file_storage_and_signer_status_cover_every_state() {
    let dir = TempDir::new("anchor-env");
    assert_eq!(
        load_env_file(dir.path()).unwrap_or_else(|error| panic!("{error:?}")),
        None
    );

    assert_eq!(signer_status(None).state, SignerKeyState::NotSet);
    assert_eq!(
        signer_key_error(SignerKeyState::NotSet).message,
        KEY_FILE_NOT_SET
    );
    assert_eq!(
        signer_key_error(SignerKeyState::Unreadable).message,
        KEY_FILE_UNREADABLE
    );
    assert_eq!(
        signer_key_error(SignerKeyState::Missing).message,
        KEY_MISSING
    );
    assert_eq!(
        signer_key_error(SignerKeyState::Invalid).message,
        "signer key is missing or invalid"
    );

    let missing_path = dir.path().join("does-not-exist.env");
    assert_eq!(
        read_signer_key(Some(&missing_path)).err(),
        Some(SignerKeyState::Unreadable)
    );
    assert_eq!(
        signer_status(Some(&missing_path)).state,
        SignerKeyState::Unreadable
    );

    let empty_env = dir.path().join("empty.env");
    fs::write(&empty_env, "OTHER=1\n").unwrap_or_else(|error| panic!("{error}"));
    assert_eq!(
        signer_status(Some(&empty_env)).state,
        SignerKeyState::Missing
    );

    let bad_key_env = dir.path().join("invalid.env");
    fs::write(&bad_key_env, "DEPLOYER_PRIVATE_KEY=not-a-hex-key\n")
        .unwrap_or_else(|error| panic!("{error}"));
    let invalid_status = signer_status(Some(&bad_key_env));
    assert_eq!(invalid_status.state, SignerKeyState::Invalid);
    assert_eq!(invalid_status.address, None);

    let valid_env = dir.path().join("valid.env");
    fs::write(
        &valid_env,
        format!("export DEPLOYER_PRIVATE_KEY={ANVIL_KEY_ZERO}\n"),
    )
    .unwrap_or_else(|error| panic!("{error}"));
    save_env_file(dir.path(), &valid_env).unwrap_or_else(|error| panic!("{error:?}"));
    assert_eq!(
        load_env_file(dir.path()).unwrap_or_else(|error| panic!("{error:?}")),
        Some(valid_env.clone())
    );
    let found = signer_status(Some(&valid_env));
    assert_eq!(found.state, SignerKeyState::Found);
    assert_eq!(found.address.as_deref(), Some(ANVIL_ADDR_ZERO));
}

#[test]
fn parse_deployment_and_read_deployment_validate_fields() {
    let checksummed = "0xAbCdEf0123456789aBcDeF0123456789AbCdEf01";
    let valid_json =
        format!(r#"{{"chain_id":998,"address":"{checksummed}","tx_hash":"0x1234","extra":true}}"#);
    let parsed = parse_deployment(&valid_json).unwrap_or_else(|error| panic!("{error:?}"));
    assert_eq!(parsed.chain_id, 998);
    assert_eq!(parsed.address, checksummed.to_ascii_lowercase());

    let dir = TempDir::new("anchor-deploy");
    let deploy_path = dir.path().join("998.json");
    fs::write(&deploy_path, &valid_json).unwrap_or_else(|error| panic!("{error}"));
    let from_disk = read_deployment(&deploy_path).unwrap_or_else(|error| panic!("{error:?}"));
    assert_eq!(from_disk, parsed);

    for bad in [
        "not json",
        r#"{"chain_id":0,"address":"0x1111111111111111111111111111111111111111"}"#,
        r#"{"chain_id":9223372036854775808,"address":"0x1111111111111111111111111111111111111111"}"#,
        r#"{"chain_id":998,"address":"0x0000000000000000000000000000000000000000"}"#,
        r#"{"chain_id":998,"address":"0x1234"}"#,
    ] {
        let error = parse_deployment(bad)
            .err()
            .unwrap_or_else(|| panic!("invalid deployment `{bad}` should fail"));
        assert_eq!(error.kind, CommandErrorKind::Anchor);
        assert_eq!(error.message, DEPLOYMENT_INVALID);
    }
}

#[test]
fn config_from_input_trims_and_validates_anchor_settings() {
    let valid = config_from_input(&AnchorSettingsInput {
        rpc_url: format!("  {TEST_RPC}  "),
        chain_id: 998,
        contract: format!(" {TEST_CONTRACT} "),
        perp_indices: vec![0, 3],
    })
    .unwrap_or_else(|error| panic!("{error:?}"));
    assert_eq!(valid.rpc_url, TEST_RPC);
    assert_eq!(valid.chain_id, 998);
    assert_eq!(valid.contract.to_string(), TEST_CONTRACT);
    assert_eq!(valid.perp_indices, vec![0, 3]);

    let invalid_inputs = [
        AnchorSettingsInput {
            rpc_url: "https://user:pass@rpc.example.test/evm".to_owned(),
            chain_id: 998,
            contract: TEST_CONTRACT.to_owned(),
            perp_indices: vec![],
        },
        AnchorSettingsInput {
            rpc_url: TEST_RPC.to_owned(),
            chain_id: 0,
            contract: TEST_CONTRACT.to_owned(),
            perp_indices: vec![],
        },
        AnchorSettingsInput {
            rpc_url: TEST_RPC.to_owned(),
            chain_id: 998,
            contract: "0x0000000000000000000000000000000000000000".to_owned(),
            perp_indices: vec![],
        },
        AnchorSettingsInput {
            rpc_url: TEST_RPC.to_owned(),
            chain_id: 998,
            contract: TEST_CONTRACT.to_owned(),
            perp_indices: vec![1, 1],
        },
    ];
    for input in invalid_inputs {
        let error = config_from_input(&input)
            .err()
            .unwrap_or_else(|| panic!("invalid config should fail: {input:?}"));
        assert_eq!(error.kind, CommandErrorKind::Anchor);
        assert_eq!(error.message, "anchoring settings are not valid");
    }
}

#[test]
fn explorer_url_and_batch_dto_failure_classification_work_correctly() {
    let tx_hash = [0xaa; 32];
    let expected_url = format!("{TESTNET_EXPLORER}/tx/0x{}", "aa".repeat(32));
    assert_eq!(
        explorer_tx_url(TESTNET_CHAIN_ID, &tx_hash).as_deref(),
        Some(expected_url.as_str())
    );
    assert_eq!(explorer_tx_url(1, &tx_hash), None);

    assert!(is_explorer_tx_url(&expected_url));
    assert!(!is_explorer_tx_url(&format!("{expected_url}?x=1")));
    assert!(!is_explorer_tx_url(&format!(
        "https://evil.example/tx/0x{}",
        "aa".repeat(32)
    )));
    assert!(!is_explorer_tx_url(&format!(
        "{TESTNET_EXPLORER}/tx/0x1234"
    )));

    let classifications = [
        ("network: connection reset", AnchorBatchFailure::Network),
        ("rate_limited: 429", AnchorBatchFailure::RateLimited),
        ("reverted: BadBatchId", AnchorBatchFailure::Reverted),
        ("tx revert saat konfirmasi", AnchorBatchFailure::Reverted),
        ("wrong_chain: expected 998", AnchorBatchFailure::WrongChain),
        ("missing_signer: empty", AnchorBatchFailure::MissingSigner),
        ("malformed: bad json", AnchorBatchFailure::Malformed),
        (
            "tx ini bukan yang meng-anchor batch",
            AnchorBatchFailure::Superseded,
        ),
        ("receipt tidak ditemukan", AnchorBatchFailure::TimedOut),
        (
            "proses berhenti sebelum tx terkirim",
            AnchorBatchFailure::Interrupted,
        ),
        ("unexpected unknown text", AnchorBatchFailure::Other),
    ];
    for (stored_error, expected) in classifications {
        assert_eq!(AnchorBatchFailure::classify(stored_error), expected);
    }

    let failed_dto = AnchorBatchDto::from(&sample_record(
        TESTNET_CHAIN_ID,
        2,
        AnchorStatus::Failed,
        Some("receipt tidak ditemukan"),
    ));
    assert_eq!(failed_dto.status, AnchorBatchStatus::Failed);
    assert_eq!(failed_dto.failure, Some(AnchorBatchFailure::TimedOut));
    assert_eq!(
        failed_dto.explorer_url.as_deref(),
        Some(expected_url.as_str())
    );

    let confirmed_dto = AnchorBatchDto::from(&sample_record(
        1,
        1,
        AnchorStatus::Confirmed,
        Some("network: old error should not show on confirmed"),
    ));
    assert_eq!(confirmed_dto.status, AnchorBatchStatus::Confirmed);
    assert_eq!(confirmed_dto.failure, None);
    assert_eq!(confirmed_dto.explorer_url, None);
}

#[test]
fn forecasts_due_and_with_forecast_due_trigger_auto_anchoring_when_unanchored_forecasts_exist() {
    let make_stream_record = |stream: u8, batch_id: u64, to_seq: u64, status: AnchorStatus| {
        let mut record = sample_record(TESTNET_CHAIN_ID, batch_id, status, None);
        record.key.stream = stream;
        record.from_seq = 1;
        record.to_seq = to_seq;
        record
    };

    assert!(!forecasts_due(0, &[]));
    assert!(forecasts_due(6, &[]));

    let wrong_stream_and_unconfirmed = vec![
        make_stream_record(LEDGER_STREAM, 1, 10, AnchorStatus::Confirmed),
        make_stream_record(FORECAST_STREAM, 1, 6, AnchorStatus::Pending),
        make_stream_record(FORECAST_STREAM, 2, 6, AnchorStatus::Submitted),
        make_stream_record(FORECAST_STREAM, 3, 6, AnchorStatus::Failed),
    ];
    assert!(forecasts_due(6, &wrong_stream_and_unconfirmed));

    let partial = vec![make_stream_record(
        FORECAST_STREAM,
        1,
        5,
        AnchorStatus::Confirmed,
    )];
    assert!(forecasts_due(6, &partial));
    assert!(!forecasts_due(5, &partial));
    assert!(!forecasts_due(4, &partial));

    let now = Utc.with_ymd_and_hms(2026, 12, 16, 12, 0, 0).unwrap();
    let idle = AnchorOverview {
        config: Some(AnchorConfig {
            rpc_url: TEST_RPC.to_owned(),
            chain_id: TESTNET_CHAIN_ID,
            contract: TEST_CONTRACT.parse().unwrap(),
            perp_indices: vec![],
        }),
        ledger_head_seq: 10,
        anchored_to_seq: 10,
        unanchored_events: 0,
        oldest_unanchored_at: None,
        next_due_at: None,
        due: None,
        batches: vec![],
        tamper: None,
    };

    assert_eq!(with_forecast_due(&idle, false).due, None);
    let with_due = with_forecast_due(&idle, true);
    assert_eq!(with_due.due, Some(AnchorDueReason::Age));
    assert!(!should_start_automatically(
        &idle, true, false, false, None, now
    ));
    assert!(should_start_automatically(
        &with_due, true, false, false, None, now
    ));

    let already_due = AnchorOverview {
        due: Some(AnchorDueReason::EventCount),
        ..idle
    };
    assert_eq!(
        with_forecast_due(&already_due, true).due,
        Some(AnchorDueReason::EventCount)
    );
    assert_eq!(
        with_forecast_due(&already_due, false).due,
        Some(AnchorDueReason::EventCount)
    );
}
