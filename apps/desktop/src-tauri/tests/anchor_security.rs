use std::{
    fs,
    io::ErrorKind,
    path::{Path, PathBuf},
    str::FromStr,
    sync::{
        Arc,
        atomic::{AtomicU64, AtomicUsize, Ordering},
    },
};

use adapter_hyperevm::{HyperEvmAnchor, signer_address};
use adapter_secrets::SecretString;
use chrono::{TimeZone, Utc};
use ledger_app::{
    AnchorConfig, AnchorCycleOutcome, AnchorFailure, AnchorFailureKind, AnchorKey, AnchorOverview,
    AnchorRecord, AnchorStatus, AnchorStore, AppError, ChainErrorKind, ContractAddress,
    InMemoryAnchorStore, InMemoryLedgerStore, LEDGER_STREAM, verify_record,
};
use serde_json::Value;
use tauri::async_runtime::block_on;
use zenith_desktop_lib::{
    anchor::{
        AnchorServices, RunFailure, config_from_input,
        dto::{
            AnchorBatchDto, AnchorBatchFailure, AnchorSettingsInput, SignerKeyState,
            explorer_tx_url, is_explorer_tx_url,
        },
        files::{
            MAX_LOCAL_FILE_BYTES, load_env_file, parse_deployment, read_deployment, read_limited,
            read_signer_key, save_env_file, signer_key_error,
        },
        signer_status, status_from_overview,
    },
    error::{CommandError, CommandErrorKind, anchor_failure},
};

const SENTINEL_PRIVATE_KEY: &str =
    "0x0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const SENTINEL_KEY_RAW: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const SENTINEL_SECRET: &str = "SUPER_SECRET_ANCHOR_TOKEN_987654";
const SENTINEL_CRED_URL: &str =
    "https://rpc_user:hunter2_secret@rpc.testnet.example/evm?key=SECRET_KEY_12345";

static TEMP_SEQ: AtomicU64 = AtomicU64::new(0);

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

fn temp_dir(label: &str) -> PathBuf {
    let id = TEMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let dir = std::env::temp_dir().join(format!(
        "zenith-anchor-sec-{}-{label}-{id}",
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap_or_else(|error| panic!("create temp dir failed: {error}"));
    dir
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

fn create_file_symlink(target: &Path, link: &Path) -> std::io::Result<()> {
    #[cfg(windows)]
    {
        std::os::windows::fs::symlink_file(target, link)
    }
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(target, link)
    }
}

#[test]
fn every_anchor_failure_kind_maps_without_leaking_keys_urls_or_credentials() {
    let secret_detail = format!(
        "failed key={SENTINEL_PRIVATE_KEY} url={SENTINEL_CRED_URL} token={SENTINEL_SECRET}"
    );
    let cases = [
        (AnchorFailureKind::NotConfigured, CommandErrorKind::Anchor),
        (AnchorFailureKind::InvalidConfig, CommandErrorKind::Anchor),
        (AnchorFailureKind::Busy, CommandErrorKind::Anchor),
        (AnchorFailureKind::Alarm, CommandErrorKind::AnchorAlarm),
        (AnchorFailureKind::NotAnchored, CommandErrorKind::Anchor),
        (AnchorFailureKind::InvalidProof, CommandErrorKind::Anchor),
        (
            AnchorFailureKind::Chain(ChainErrorKind::Network),
            CommandErrorKind::Anchor,
        ),
        (
            AnchorFailureKind::Chain(ChainErrorKind::RateLimited),
            CommandErrorKind::Anchor,
        ),
        (
            AnchorFailureKind::Chain(ChainErrorKind::Reverted),
            CommandErrorKind::Anchor,
        ),
        (
            AnchorFailureKind::Chain(ChainErrorKind::WrongChain),
            CommandErrorKind::Anchor,
        ),
        (
            AnchorFailureKind::Chain(ChainErrorKind::MissingSigner),
            CommandErrorKind::Anchor,
        ),
        (
            AnchorFailureKind::Chain(ChainErrorKind::Malformed),
            CommandErrorKind::Anchor,
        ),
    ];

    for (failure_kind, expected_kind) in cases {
        let mapped = CommandError::from(AppError::Anchor(AnchorFailure::new(
            failure_kind,
            secret_detail.clone(),
        )));
        assert_eq!(mapped.kind, expected_kind);
        assert_eq!(mapped, anchor_failure(failure_kind));
        let json = serde_json::to_string(&mapped).unwrap_or_else(|error| panic!("{error}"));
        let debug_text = format!("{mapped:?}");
        for forbidden in [
            SENTINEL_PRIVATE_KEY,
            SENTINEL_KEY_RAW,
            SENTINEL_SECRET,
            "hunter2_secret",
            "rpc_user",
            "SECRET_KEY_12345",
            "rpc.testnet.example",
        ] {
            assert!(!json.contains(forbidden), "JSON leaked {forbidden}: {json}");
            assert!(
                !debug_text.contains(forbidden),
                "Debug leaked {forbidden}: {debug_text}"
            );
        }
    }

    assert_eq!(
        serde_json::to_value(CommandErrorKind::Anchor).unwrap_or(Value::Null),
        "anchor"
    );
    assert_eq!(
        serde_json::to_value(CommandErrorKind::AnchorAlarm).unwrap_or(Value::Null),
        "anchor_alarm"
    );
}

#[test]
fn signer_parse_and_credential_url_errors_never_leak_through_command_error_pipeline() {
    let bad_key = format!("BAD_KEY_{SENTINEL_SECRET}");
    let key_error = signer_address(&SecretString::from(bad_key))
        .err()
        .unwrap_or_else(|| panic!("invalid signer key must fail"));
    let mapped_key_error = CommandError::from(AppError::from(key_error));
    assert_eq!(mapped_key_error.kind, CommandErrorKind::Anchor);
    assert!(!mapped_key_error.message.contains(SENTINEL_SECRET));
    assert!(!format!("{mapped_key_error:?}").contains(SENTINEL_SECRET));

    let contract = ContractAddress::from_str("0x1111111111111111111111111111111111111111")
        .unwrap_or_else(|error| panic!("{error}"));
    let bad_config = AnchorConfig {
        rpc_url: SENTINEL_CRED_URL.to_string(),
        chain_id: 998,
        contract,
        perp_indices: vec![],
    };
    let url_error = HyperEvmAnchor::with_signer(
        &bad_config,
        &SecretString::from(SENTINEL_PRIVATE_KEY.to_string()),
    )
    .err()
    .unwrap_or_else(|| panic!("credential RPC URL must fail"));
    let mapped_url_error = CommandError::from(AppError::from(url_error));
    assert_eq!(mapped_url_error.kind, CommandErrorKind::Anchor);
    let rendered = format!("{mapped_url_error:?}");
    for forbidden in [
        "hunter2_secret",
        "rpc_user",
        "SECRET_KEY_12345",
        SENTINEL_KEY_RAW,
    ] {
        assert!(
            !rendered.contains(forbidden),
            "leaked {forbidden}: {rendered}"
        );
    }
}

#[test]
fn verify_record_rejects_seq_zero_when_configured() {
    let ledger = InMemoryLedgerStore::default();
    let anchor_store = InMemoryAnchorStore::default();
    let contract = ContractAddress::from_str("0x1111111111111111111111111111111111111111")
        .unwrap_or_else(|error| panic!("{error}"));
    let config = AnchorConfig {
        rpc_url: "https://rpc.testnet.example/evm".to_string(),
        chain_id: 998,
        contract,
        perp_indices: vec![],
    };
    block_on(async {
        anchor_store
            .save_anchor_config(&config)
            .await
            .unwrap_or_else(|error| panic!("{error}"));
        let result = verify_record(&ledger, &anchor_store, LEDGER_STREAM, 0).await;
        assert!(
            matches!(result, Err(AppError::NotFound { seq: 0 })),
            "seq 0 must be rejected, got: {result:?}"
        );
    });
}

#[test]
fn generated_anchor_dtos_never_expose_private_key_or_raw_error_fields() {
    let bindings = read_text(manifest_dir().join("..").join("src").join("bindings.ts"));
    let dto_declarations = [
        "export type AnchorAlarmDto_Serialize = {",
        "export type AnchorBatchDto_Serialize = {",
        "export type AnchorDeploymentDto = {",
        "export type AnchorRunDto_Serialize = {",
        "export type AnchorSettingsDto = {",
        "export type AnchorStatusDto_Serialize = {",
        "export type EventProofDto_Serialize = {",
        "export type SignerDto_Serialize = {",
    ];
    let forbidden_fields = [
        "private_key",
        "signer_key",
        "key",
        "secret",
        "password",
        "DEPLOYER_PRIVATE_KEY",
        "mnemonic",
    ];
    for declaration in dto_declarations {
        let block = extract_ts_block(&bindings, declaration);
        for field in forbidden_fields {
            assert!(
                !ts_block_has_field(block, field),
                "{declaration} must never expose secret field {field}"
            );
        }
    }
    let batch_block = extract_ts_block(&bindings, "export type AnchorBatchDto_Serialize = {");
    assert!(
        !ts_block_has_field(batch_block, "error"),
        "AnchorBatchDto must not expose raw error text"
    );
    assert!(
        ts_block_has_field(batch_block, "failure"),
        "AnchorBatchDto must expose classified failure enum"
    );
}

#[test]
fn tauri_csp_and_capabilities_remain_strict_after_phase_6_2() {
    let config = read_json(manifest_dir().join("tauri.conf.json"));
    let csp = config
        .pointer("/app/security/csp")
        .and_then(Value::as_object)
        .unwrap_or_else(|| panic!("csp object missing"));
    assert_eq!(
        csp.get("connect-src").and_then(Value::as_str),
        Some("ipc: http://ipc.localhost")
    );

    let capability = read_json(manifest_dir().join("capabilities").join("default.json"));
    let permissions = capability
        .get("permissions")
        .and_then(Value::as_array)
        .unwrap_or_else(|| panic!("permissions missing"));
    let rendered = serde_json::to_string(permissions).unwrap_or_else(|error| panic!("{error}"));
    for forbidden in ["fs:", "dialog:", "shell:", "http:", "opener:allow-open-url"] {
        assert!(
            !rendered.contains(forbidden),
            "capabilities must not expose {forbidden} to webview JS: {rendered}"
        );
    }
}

#[test]
fn env_and_deployment_files_reject_oversized_binary_directories_relative_paths_and_symlinks() {
    let dir = temp_dir("files");
    let config_dir = dir.join("config");
    fs::create_dir_all(&config_dir).unwrap_or_else(|error| panic!("{error}"));

    let exact_limit_path = dir.join("exact.env");
    let prefix = format!("DEPLOYER_PRIVATE_KEY={SENTINEL_PRIVATE_KEY}\n");
    let max_len = usize::try_from(MAX_LOCAL_FILE_BYTES).unwrap_or(65536);
    let exact_content = format!("{prefix}{}", "a".repeat(max_len - prefix.len()));
    fs::write(&exact_limit_path, &exact_content).unwrap_or_else(|error| panic!("{error}"));
    assert!(read_limited(&exact_limit_path).is_ok());
    assert!(read_signer_key(Some(&exact_limit_path)).is_ok());

    let oversized_path = dir.join("oversized.env");
    fs::write(&oversized_path, format!("{exact_content}x"))
        .unwrap_or_else(|error| panic!("{error}"));
    assert_eq!(
        read_limited(&oversized_path).unwrap_err().kind(),
        ErrorKind::InvalidData
    );
    assert_eq!(
        read_signer_key(Some(&oversized_path)).unwrap_err(),
        SignerKeyState::Unreadable
    );
    assert_eq!(
        read_deployment(&oversized_path).unwrap_err().kind,
        CommandErrorKind::Anchor
    );

    let binary_path = dir.join("binary.env");
    fs::write(
        &binary_path,
        [0xff, 0xfe, 0x00, 0x80, b'S', b'E', b'C', b'R', b'E', b'T'],
    )
    .unwrap_or_else(|error| panic!("{error}"));
    assert_eq!(
        read_limited(&binary_path).unwrap_err().kind(),
        ErrorKind::InvalidData
    );
    assert_eq!(
        read_signer_key(Some(&binary_path)).unwrap_err(),
        SignerKeyState::Unreadable
    );
    let unreadable_err = signer_key_error(SignerKeyState::Unreadable);
    assert!(!format!("{unreadable_err:?}").contains("SECRET"));

    let sub_dir = dir.join("folder.env");
    fs::create_dir_all(&sub_dir).unwrap_or_else(|error| panic!("{error}"));
    assert_eq!(
        save_env_file(&config_dir, &sub_dir).unwrap_err().kind,
        CommandErrorKind::Anchor
    );
    assert_eq!(
        read_limited(&sub_dir).unwrap_err().kind(),
        ErrorKind::InvalidData
    );
    assert_eq!(
        read_signer_key(Some(&sub_dir)).unwrap_err(),
        SignerKeyState::Unreadable
    );

    let relative_path = Path::new("relative.env");
    assert_eq!(
        save_env_file(&config_dir, relative_path).unwrap_err().kind,
        CommandErrorKind::Anchor
    );

    let valid_env = dir.join("valid.env");
    fs::write(
        &valid_env,
        format!("export DEPLOYER_PRIVATE_KEY='{SENTINEL_PRIVATE_KEY}' # note\n"),
    )
    .unwrap_or_else(|error| panic!("{error}"));
    save_env_file(&config_dir, &valid_env).unwrap_or_else(|error| panic!("{error:?}"));
    assert_eq!(
        load_env_file(&config_dir).unwrap_or_else(|error| panic!("{error:?}")),
        Some(valid_env.clone())
    );
    let anchor_json_text = read_text(config_dir.join("anchor.json"));
    assert!(!anchor_json_text.contains(SENTINEL_KEY_RAW));

    let symlink_path = dir.join("link.env");
    if create_file_symlink(&valid_env, &symlink_path).is_ok() {
        assert_eq!(
            save_env_file(&config_dir, &symlink_path).unwrap_err().kind,
            CommandErrorKind::Anchor,
            "save_env_file must reject symlink"
        );
        assert_eq!(
            read_limited(&symlink_path).unwrap_err().kind(),
            ErrorKind::InvalidData,
            "read_limited must reject symlink"
        );
        assert_eq!(
            read_signer_key(Some(&symlink_path)).unwrap_err(),
            SignerKeyState::Unreadable,
            "read_signer_key must reject symlink"
        );
        assert_eq!(
            read_deployment(&symlink_path).unwrap_err().kind,
            CommandErrorKind::Anchor,
            "read_deployment must reject symlink"
        );
    }

    for bad_deployment in [
        r#"{"chain_id":0,"address":"0x1111111111111111111111111111111111111111"}"#,
        r#"{"chain_id":998,"address":"0x0000000000000000000000000000000000000000"}"#,
        r#"{"chain_id":9223372036854775808,"address":"0x1111111111111111111111111111111111111111"}"#,
        r#"{"chain_id":998,"address":"not-an-address"}"#,
    ] {
        assert_eq!(
            parse_deployment(bad_deployment).unwrap_err().kind,
            CommandErrorKind::Anchor
        );
    }

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn signer_status_never_leaks_private_key_in_dto_or_debug_for_valid_or_invalid_files() {
    let dir = temp_dir("signer-status");
    let valid_env = dir.join("valid.env");
    fs::write(
        &valid_env,
        format!("DEPLOYER_PRIVATE_KEY={SENTINEL_PRIVATE_KEY}\n"),
    )
    .unwrap_or_else(|error| panic!("{error}"));
    let invalid_env = dir.join("invalid.env");
    fs::write(
        &invalid_env,
        format!("DEPLOYER_PRIVATE_KEY=BAD_{SENTINEL_SECRET}\n"),
    )
    .unwrap_or_else(|error| panic!("{error}"));
    let missing_env = dir.join("missing.env");
    fs::write(&missing_env, format!("OTHER_SECRET={SENTINEL_SECRET}\n"))
        .unwrap_or_else(|error| panic!("{error}"));

    let found = signer_status(Some(&valid_env));
    assert_eq!(found.state, SignerKeyState::Found);
    assert!(found.address.is_some());

    let invalid = signer_status(Some(&invalid_env));
    assert_eq!(invalid.state, SignerKeyState::Invalid);
    assert!(invalid.address.is_none());

    let missing = signer_status(Some(&missing_env));
    assert_eq!(missing.state, SignerKeyState::Missing);
    assert!(missing.address.is_none());

    let not_set = signer_status(None);
    assert_eq!(not_set.state, SignerKeyState::NotSet);

    for dto in [&found, &invalid, &missing, &not_set] {
        let json = serde_json::to_string(dto).unwrap_or_else(|error| panic!("{error}"));
        let debug_text = format!("{dto:?}");
        for forbidden in [SENTINEL_PRIVATE_KEY, SENTINEL_KEY_RAW, SENTINEL_SECRET] {
            assert!(
                !json.contains(forbidden),
                "SignerDto JSON leaked {forbidden}: {json}"
            );
            assert!(
                !debug_text.contains(forbidden),
                "SignerDto Debug leaked {forbidden}: {debug_text}"
            );
        }
    }

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn explorer_url_validator_accepts_only_exact_testnet_tx_hash_and_blocks_prefix_and_scheme_tricks() {
    let hash_bytes = [0xab; 32];
    let valid_url = explorer_tx_url(998, &hash_bytes)
        .unwrap_or_else(|| panic!("chain 998 must build explorer url"));
    assert!(is_explorer_tx_url(&valid_url));
    assert!(is_explorer_tx_url(&format!(
        "https://testnet.purrsec.com/tx/0x{}",
        "AB".repeat(32)
    )));
    assert!(explorer_tx_url(1, &hash_bytes).is_none());
    assert!(explorer_tx_url(0, &hash_bytes).is_none());
    assert!(explorer_tx_url(999, &hash_bytes).is_none());

    let hex64 = "ab".repeat(32);
    let malicious_urls = [
        String::new(),
        format!("http://testnet.purrsec.com/tx/0x{hex64}"),
        format!("https://testnet.purrsec.com.evil.example/tx/0x{hex64}"),
        format!("https://testnet.purrsec.com@evil.example/tx/0x{hex64}"),
        format!("https://evil.example/https://testnet.purrsec.com/tx/0x{hex64}"),
        format!("https://testnet.purrsec.com/tx/0x{hex64}?redirect=https://evil.example"),
        format!("https://testnet.purrsec.com/tx/0x{hex64}#evil"),
        format!("https://testnet.purrsec.com/tx/0x{hex64}/../evil"),
        format!("https://testnet.purrsec.com/tx/0x{hex64} "),
        format!("https://testnet.purrsec.com/tx/0x{hex64}\r\n"),
        format!("https://testnet.purrsec.com/tx/{hex64}"),
        format!("https://testnet.purrsec.com/tx/0x{}", "ab".repeat(31)),
        format!("https://testnet.purrsec.com/tx/0x{}", "ab".repeat(33)),
        format!("https://testnet.purrsec.com/tx/0x{}", "zz".repeat(32)),
        "javascript:alert(1)".to_string(),
        "file:///C:/Windows/win.ini".to_string(),
    ];
    for candidate in malicious_urls {
        assert!(
            !is_explorer_tx_url(&candidate),
            "explorer validator must reject {candidate:?}"
        );
    }
}

#[test]
fn anchor_batch_dto_classifies_failures_without_leaking_raw_rpc_errors_or_credentials() {
    let created_at = Utc
        .with_ymd_and_hms(2026, 6, 1, 10, 0, 0)
        .single()
        .unwrap_or_else(|| panic!("invalid utc"));
    let contract = ContractAddress::from_str("0x1111111111111111111111111111111111111111")
        .unwrap_or_else(|error| panic!("{error}"));
    let secret_raw_error =
        format!("network: RPC error -32000: failed {SENTINEL_CRED_URL} key={SENTINEL_PRIVATE_KEY}");
    let failed_record = AnchorRecord {
        key: AnchorKey {
            chain_id: 998,
            contract,
            stream: LEDGER_STREAM,
            batch_id: 1,
        },
        from_seq: 1,
        to_seq: 5,
        merkle_root: [0x11; 32],
        head_hash: [0x22; 32],
        tx_hash: None,
        block_number: None,
        block_time: None,
        status: AnchorStatus::Failed,
        error: Some(secret_raw_error.clone()),
        created_at,
    };

    let dto = AnchorBatchDto::from(&failed_record);
    assert_eq!(dto.failure, Some(AnchorBatchFailure::Network));
    let json = serde_json::to_string(&dto).unwrap_or_else(|error| panic!("{error}"));
    let debug_text = format!("{dto:?}");
    for forbidden in [
        "hunter2_secret",
        "rpc_user",
        "SECRET_KEY_12345",
        SENTINEL_KEY_RAW,
        "-32000",
    ] {
        assert!(
            !json.contains(forbidden),
            "batch JSON leaked {forbidden}: {json}"
        );
        assert!(
            !debug_text.contains(forbidden),
            "batch Debug leaked {forbidden}: {debug_text}"
        );
    }

    let confirmed_record = AnchorRecord {
        status: AnchorStatus::Confirmed,
        error: Some(secret_raw_error),
        ..failed_record
    };
    assert_eq!(AnchorBatchDto::from(&confirmed_record).failure, None);
}

#[test]
fn anchor_services_enforces_single_flight_and_isolates_generation_across_demo_switch() {
    let services = Arc::new(AnchorServices::new());
    let winners = Arc::new(AtomicUsize::new(0));
    let start_barrier = Arc::new(std::sync::Barrier::new(8));
    let release_barrier = Arc::new(std::sync::Barrier::new(8));
    std::thread::scope(|scope| {
        for _ in 0..8 {
            let services_clone = Arc::clone(&services);
            let winners_clone = Arc::clone(&winners);
            let start = Arc::clone(&start_barrier);
            let release = Arc::clone(&release_barrier);
            scope.spawn(move || {
                start.wait();
                let guard = services_clone.try_begin();
                if guard.is_some() {
                    winners_clone.fetch_add(1, Ordering::SeqCst);
                }
                release.wait();
                drop(guard);
            });
        }
    });
    assert_eq!(
        winners.load(Ordering::SeqCst),
        1,
        "exactly one concurrent caller must win try_begin"
    );
    assert!(!services.is_running());

    block_on(async {
        let guard = services
            .try_begin()
            .unwrap_or_else(|| panic!("first try_begin must succeed"));
        assert!(services.is_running());
        assert!(
            services.try_begin().is_none(),
            "second parallel try_begin must be rejected"
        );
        drop(guard);
        assert!(!services.is_running());
        assert!(services.try_begin().is_some());

        let now = Utc
            .with_ymd_and_hms(2026, 6, 1, 12, 0, 0)
            .single()
            .unwrap_or_else(|| panic!("invalid utc"));
        let old_generation = services.generation().await;
        services.forget().await;
        let new_generation = services.generation().await;
        assert_ne!(old_generation, new_generation);

        let stale_alarm = RunFailure::from(AppError::Anchor(AnchorFailure::new(
            AnchorFailureKind::Alarm,
            "stale demo mismatch",
        )));
        services.record(old_generation, now, Err(stale_alarm)).await;
        services.note_auto_attempt(old_generation, now).await;

        assert!(!services.has_alarm().await);
        assert_eq!(services.last_auto_attempt().await, None);
        let empty_overview = AnchorOverview {
            config: None,
            batches: vec![],
            ledger_head_seq: 0,
            anchored_to_seq: 0,
            unanchored_events: 0,
            oldest_unanchored_at: None,
            next_due_at: None,
            due: None,
            tamper: None,
        };
        let status =
            status_from_overview(&empty_overview, signer_status(None), false, &services, now).await;
        assert!(status.alarm.is_none());
        assert!(status.last_run.is_none());

        let active_alarm = RunFailure::from(AppError::Anchor(AnchorFailure::new(
            AnchorFailureKind::Alarm,
            "current db mismatch",
        )));
        services
            .record(new_generation, now, Err(active_alarm))
            .await;
        assert!(services.has_alarm().await);
        services
            .record(
                new_generation,
                now,
                Ok(AnchorCycleOutcome::NothingToAnchor {
                    synced_batches: 0,
                    last_batch_id: 0,
                    last_to_seq: 0,
                }),
            )
            .await;
        assert!(!services.has_alarm().await);
    });
}

#[test]
fn config_from_input_rejects_credentials_zero_contract_and_bad_perps_without_leaking_url() {
    let bad_inputs = [
        AnchorSettingsInput {
            rpc_url: SENTINEL_CRED_URL.to_string(),
            chain_id: 998,
            contract: "0x1111111111111111111111111111111111111111".to_string(),
            perp_indices: vec![0],
        },
        AnchorSettingsInput {
            rpc_url: "https://rpc.testnet.example/evm".to_string(),
            chain_id: 998,
            contract: "0x0000000000000000000000000000000000000000".to_string(),
            perp_indices: vec![],
        },
        AnchorSettingsInput {
            rpc_url: "https://rpc.testnet.example/evm".to_string(),
            chain_id: 0,
            contract: "0x1111111111111111111111111111111111111111".to_string(),
            perp_indices: vec![],
        },
        AnchorSettingsInput {
            rpc_url: "https://rpc.testnet.example/evm".to_string(),
            chain_id: 998,
            contract: "0x1111111111111111111111111111111111111111".to_string(),
            perp_indices: vec![1, 1],
        },
    ];
    for input in bad_inputs {
        let error = config_from_input(&input)
            .err()
            .unwrap_or_else(|| panic!("invalid settings input must be rejected: {input:?}"));
        assert_eq!(error.kind, CommandErrorKind::Anchor);
        let debug_text = format!("{error:?}");
        assert!(!debug_text.contains("hunter2_secret"));
        assert!(!debug_text.contains("SECRET_KEY_12345"));
    }
}

#[test]
fn anchor_module_files_reject_symlinks_non_regular_files_and_oversized_reads_without_truncation() {
    let files_source = read_text(manifest_dir().join("src").join("anchor").join("files.rs"));
    assert!(files_source.contains("symlink_metadata"));
    assert!(files_source.contains("is_symlink"));
    assert!(
        files_source.contains("MAX_LOCAL_FILE_BYTES + 1")
            || files_source.contains("MAX_LOCAL_FILE_BYTES.saturating_add(1)")
    );
}

#[test]
fn anchor_services_and_commands_avoid_generation_toctou_race_on_demo_switch() {
    let mod_source = read_text(manifest_dir().join("src").join("anchor").join("mod.rs"));
    let commands_source = read_text(
        manifest_dir()
            .join("src")
            .join("anchor")
            .join("commands.rs"),
    );
    assert!(!mod_source.contains("generation: AtomicU64,"));
    let ensure_fn = commands_source
        .find("pub async fn ensure_scheduled_anchor")
        .unwrap_or_else(|| panic!("ensure_scheduled_anchor missing"));
    let run_fn = commands_source
        .find("pub async fn run_anchor_now")
        .unwrap_or_else(|| panic!("run_anchor_now missing"));
    let ensure_body = &commands_source[ensure_fn..run_fn];
    let store_pos = ensure_body
        .find("ledger_store")
        .unwrap_or_else(|| panic!("ledger_store missing"));
    let gen_pos = ensure_body
        .find("generation()")
        .unwrap_or_else(|| panic!("generation() missing"));
    assert!(gen_pos < store_pos);
}

#[test]
fn anchor_module_is_exported_for_runtime_integration_security_tests() {
    let lib_source = read_text(manifest_dir().join("src").join("lib.rs"));
    assert!(lib_source.contains("pub mod anchor;"));
}
