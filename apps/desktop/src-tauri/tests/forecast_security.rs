use std::{fs, path::PathBuf, str::FromStr};

use chrono::{DateTime, Duration, TimeZone, Utc};
use ledger_app::{
    AnchorConfig, AnchorDueReason, AnchorFailure, AnchorFailureKind, AnchorKey, AnchorOverview,
    AnchorRecord, AnchorStatus, AppError, Clock, ContractAddress, FORECAST_STREAM, ForecastStore,
    InMemoryForecastStore, InMemoryLedgerStore, InMemoryPriceStore, LEDGER_STREAM, LedgerTamper,
    StoredForecast, forecast_risk_report,
};
use ledger_hash::{
    FORECAST_HASH_VERSION_V1, ForecastRecord, ForecastValue, GENESIS_HASH,
    canonical_forecast_payload, chain_hash, leaf_hash,
};
use rust_decimal::Decimal;
use tauri::async_runtime::block_on;
use uuid::Uuid;
use zenith_desktop_lib::{
    anchor::{
        AnchorServices, RunFailure, forecasts_due, should_start_automatically, with_forecast_due,
    },
    error::{CommandError, CommandErrorKind},
};

const SENTINEL_DB_SECRET: &str = "SUPER_SECRET_DB_PASSWORD_991122";
const SENTINEL_SQL_DETAIL: &str = "SELECT amount_usd FROM events WHERE secret_balance = 987654";
const TEST_CONTRACT: &str = "0x1111111111111111111111111111111111111111";

struct FixedClock(DateTime<Utc>);

impl Clock for FixedClock {
    fn now(&self) -> DateTime<Utc> {
        self.0
    }
}

struct FailingForecastStore {
    error_message: String,
    fail_on_replace: bool,
}

impl ForecastStore for FailingForecastStore {
    async fn load_forecasts(&self) -> Result<Vec<StoredForecast>, AppError> {
        Err(AppError::Store(self.error_message.clone()))
    }

    async fn forecast_assets(&self) -> Result<Vec<String>, AppError> {
        Ok(vec!["AAA".to_string()])
    }

    async fn replace_forecast_assets(&self, _assets: &[String]) -> Result<(), AppError> {
        if self.fail_on_replace {
            return Err(AppError::InvalidQuery(self.error_message.clone()));
        }
        Ok(())
    }
}

fn manifest_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
}

fn utc_time(year: i32, month: u32, day: u32, hour: u32, minute: u32, second: u32) -> DateTime<Utc> {
    Utc.with_ymd_and_hms(year, month, day, hour, minute, second)
        .single()
        .unwrap_or_else(|| panic!("invalid utc timestamp"))
}

fn contract() -> ContractAddress {
    ContractAddress::from_str(TEST_CONTRACT)
        .unwrap_or_else(|error| panic!("invalid test contract: {error}"))
}

fn anchor_record(stream: u8, batch_id: u64, to_seq: u64, status: AnchorStatus) -> AnchorRecord {
    let now = utc_time(2026, 12, 16, 1, 0, 0);
    AnchorRecord {
        key: AnchorKey {
            chain_id: 998,
            contract: contract(),
            stream,
            batch_id,
        },
        from_seq: 1,
        to_seq,
        merkle_root: [1; 32],
        head_hash: [2; 32],
        tx_hash: Some([3; 32]),
        block_number: Some(100),
        block_time: Some(now),
        status,
        error: None,
        created_at: now,
    }
}

fn sample_overview(due: Option<AnchorDueReason>, tamper: Option<LedgerTamper>) -> AnchorOverview {
    AnchorOverview {
        config: Some(AnchorConfig {
            rpc_url: "https://rpc.hyperliquid-testnet.example/evm".to_string(),
            chain_id: 998,
            contract: contract(),
            perp_indices: vec![],
        }),
        ledger_head_seq: 5,
        anchored_to_seq: 5,
        unanchored_events: 0,
        oldest_unanchored_at: None,
        next_due_at: None,
        due,
        batches: vec![],
        tamper,
    }
}

#[test]
fn forecast_errors_map_to_command_error_without_leaking_db_contents_or_secrets() {
    block_on(async {
        let day_start = utc_time(2026, 12, 16, 0, 0, 0);
        let initial_value = Decimal::from_str("0.025000000000")
            .unwrap_or_else(|error| panic!("invalid decimal: {error}"));
        let tampered_value = Decimal::from_str("0.990000000000")
            .unwrap_or_else(|error| panic!("invalid decimal: {error}"));
        let record = ForecastRecord {
            seq: 1,
            forecast_id: Uuid::new_v4(),
            created_at: day_start + Duration::minutes(10),
            model_run_id: Uuid::new_v4(),
            asset: "AAA".to_string(),
            target: "vol_1d".to_string(),
            value: ForecastValue::Decimal(initial_value),
            valid_from: day_start,
            valid_to: day_start + Duration::days(1),
        };
        let payload = canonical_forecast_payload(&record, FORECAST_HASH_VERSION_V1)
            .unwrap_or_else(|error| panic!("payload encoding failed: {error}"));
        let salt = [7; 32];
        let leaf = leaf_hash(&salt, &payload);
        let chain = chain_hash(&GENESIS_HASH, &leaf);
        let mut tampered = StoredForecast {
            record,
            hash_version: FORECAST_HASH_VERSION_V1,
            salt,
            leaf_hash: leaf,
            chain_hash: chain,
            model: "ewma".to_string(),
        };
        tampered.record.value = ForecastValue::Decimal(tampered_value);

        let ledger = InMemoryLedgerStore::default();
        let prices = InMemoryPriceStore::default();
        let forecasts = InMemoryForecastStore::with_forecasts(vec![tampered]);
        let clock = FixedClock(day_start + Duration::hours(2));

        let app_error = forecast_risk_report(&ledger, &prices, &forecasts, &[], &clock)
            .await
            .err()
            .unwrap_or_else(|| panic!("tampered forecast must fail"));
        let mapped = CommandError::from(app_error);
        assert_eq!(mapped.kind, CommandErrorKind::Tampered);
        assert!(!mapped.message.contains("0.99"));
        assert!(!mapped.message.contains("ewma"));

        let db_failing = FailingForecastStore {
            error_message: format!("error {SENTINEL_DB_SECRET} {SENTINEL_SQL_DETAIL}"),
            fail_on_replace: false,
        };
        let db_error = forecast_risk_report(&ledger, &prices, &db_failing, &[], &clock)
            .await
            .err()
            .unwrap_or_else(|| panic!("store error must fail"));
        let mapped_db = CommandError::from(db_error);
        assert_eq!(mapped_db.kind, CommandErrorKind::DbUnavailable);
        assert!(!mapped_db.message.contains(SENTINEL_DB_SECRET));
        assert!(!mapped_db.message.contains(SENTINEL_SQL_DETAIL));

        let replace_failing = FailingForecastStore {
            error_message: format!("bad asset {SENTINEL_DB_SECRET} {SENTINEL_SQL_DETAIL}"),
            fail_on_replace: true,
        };
        let query_error = replace_failing
            .replace_forecast_assets(&["AAA".to_string()])
            .await
            .err()
            .unwrap_or_else(|| panic!("invalid query error must fail"));
        let mapped_query = CommandError::from(query_error);
        assert_eq!(mapped_query.kind, CommandErrorKind::InvalidQuery);
        assert!(!mapped_query.message.contains(SENTINEL_DB_SECRET));
        assert!(!mapped_query.message.contains(SENTINEL_SQL_DETAIL));
    });
}

#[test]
fn forecast_anchor_alarm_records_alarm_state_in_anchor_services() {
    block_on(async {
        let services = AnchorServices::new();
        let generation = services.generation().await;
        let now = utc_time(2026, 12, 16, 4, 0, 0);
        let failure = RunFailure::from(AppError::Anchor(AnchorFailure::new(
            AnchorFailureKind::Alarm,
            "forecast #1: leaf hash ramalan tidak cocok dengan isinya",
        )));
        assert_eq!(failure.error.kind, CommandErrorKind::AnchorAlarm);
        assert!(failure.alarm.is_some());

        services.record(generation, now, Err(failure)).await;
        assert!(services.has_alarm().await);
    });
}

#[test]
fn forecasts_due_and_with_forecast_due_respect_stream_isolation_and_tamper_blocking() {
    let stream0_confirmed = anchor_record(LEDGER_STREAM, 1, 100, AnchorStatus::Confirmed);
    let stream1_pending = anchor_record(FORECAST_STREAM, 1, 100, AnchorStatus::Pending);
    let stream1_submitted = anchor_record(FORECAST_STREAM, 2, 100, AnchorStatus::Submitted);
    let stream1_failed = anchor_record(FORECAST_STREAM, 3, 100, AnchorStatus::Failed);
    assert!(forecasts_due(
        1,
        &[
            stream0_confirmed,
            stream1_pending,
            stream1_submitted,
            stream1_failed,
        ]
    ));

    let stream1_confirmed = anchor_record(FORECAST_STREAM, 4, 6, AnchorStatus::Confirmed);
    assert!(!forecasts_due(6, std::slice::from_ref(&stream1_confirmed)));
    assert!(forecasts_due(7, &[stream1_confirmed]));

    let event_count_due = sample_overview(Some(AnchorDueReason::EventCount), None);
    assert_eq!(
        with_forecast_due(&event_count_due, true).due,
        Some(AnchorDueReason::EventCount)
    );

    let tampered = sample_overview(
        None,
        Some(LedgerTamper {
            seq: Some(2),
            reason: "tampered".to_string(),
        }),
    );
    let tampered_with_forecast = with_forecast_due(&tampered, true);
    let now = utc_time(2026, 12, 16, 4, 0, 0);
    assert!(!should_start_automatically(
        &tampered_with_forecast,
        true,
        false,
        false,
        None,
        now
    ));
}

#[test]
fn generated_forecast_bindings_never_expose_private_amounts_salts_or_keys() {
    let bindings_path = manifest_dir().join("..").join("src").join("bindings.ts");
    let bindings = fs::read_to_string(&bindings_path)
        .unwrap_or_else(|error| panic!("failed to read bindings.ts: {error}"));
    for type_name in [
        "export type ForecastRiskDto_Serialize = {",
        "export type AssetForecastDto_Serialize = {",
        "export type PortfolioForecastDto_Serialize = {",
        "export type AssetTrackRecordDto_Serialize = {",
    ] {
        let start = bindings
            .find(type_name)
            .unwrap_or_else(|| panic!("{type_name} missing from bindings.ts"));
        let end = bindings[start..]
            .find('}')
            .unwrap_or_else(|| panic!("closing brace missing for {type_name}"));
        let block = &bindings[start..=start + end];
        for forbidden_field in [
            "salt",
            "private_key",
            "password",
            "amount_usd",
            "cost_basis",
            "balance_usd",
            "value_usd",
        ] {
            assert!(
                !block.contains(forbidden_field),
                "{type_name} must not expose {forbidden_field}"
            );
        }
    }
}
