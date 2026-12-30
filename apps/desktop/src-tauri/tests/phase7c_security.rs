use std::{fs, path::PathBuf};

use ledger_app::AppError;
use zenith_desktop_lib::error::{CommandError, CommandErrorKind};

const SENTINEL_SECRET: &str = "DB_SECRET_PHASE7C_994411";
const SENTINEL_SQL: &str = "SELECT note, amount_usd FROM transaction_anomaly_confirmations";

fn manifest_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
}

#[test]
fn phase7c_bindings_never_expose_private_usd_amounts_balances_salts_or_secrets() {
    let bindings_path = manifest_dir().join("..").join("src").join("bindings.ts");
    let bindings = fs::read_to_string(&bindings_path)
        .unwrap_or_else(|error| panic!("failed to read bindings.ts: {error}"));

    for type_name in [
        "export type ForecastRiskAttributionDto_Serialize = {",
        "export type PortfolioRiskAttributionDto_Serialize = {",
        "export type AssetRiskAttributionDto_Serialize = {",
        "export type MarketRegimeDto_Serialize = {",
        "export type RegimeSnapshotDto_Serialize = {",
        "export type AnomalyReportDto_Serialize = {",
        "export type MarketAnomalyDto_Serialize = {",
        "export type TransactionAnomalyDto_Serialize = {",
        "export type TransactionAnomalyConfirmationDto_Serialize = {",
        "export type CoverageDto_Serialize = {",
    ] {
        let start = bindings
            .find(type_name)
            .unwrap_or_else(|| panic!("{type_name} missing from bindings.ts"));
        let end = bindings[start..]
            .find('}')
            .unwrap_or_else(|| panic!("closing brace missing for {type_name}"));
        let block = &bindings[start..=start + end];
        for forbidden_field in [
            "amount_usd",
            "value_usd",
            "balance_usd",
            "cost_basis",
            "quantity",
            "salt",
            "private_key",
            "password",
        ] {
            assert!(
                !block.contains(forbidden_field),
                "{type_name} must never expose {forbidden_field}"
            );
        }
    }
}

#[test]
fn phase7c_commands_are_registered_and_wrap_ledger_reads_with_tamper_forgetting() {
    let lib_rs = fs::read_to_string(manifest_dir().join("src").join("lib.rs"))
        .unwrap_or_else(|error| panic!("failed to read lib.rs: {error}"));
    for command_name in [
        "get_forecast_risk_attribution",
        "get_market_regime",
        "get_anomaly_report",
        "confirm_transaction_anomaly",
        "unconfirm_transaction_anomaly",
        "list_transaction_anomaly_confirmations",
    ] {
        assert!(
            lib_rs.contains(command_name),
            "command {command_name} missing from src-tauri/src/lib.rs"
        );
    }

    let anomalies_rs = fs::read_to_string(
        manifest_dir()
            .join("src")
            .join("market")
            .join("anomalies.rs"),
    )
    .unwrap_or_else(|error| panic!("failed to read market/anomalies.rs: {error}"));
    assert_eq!(
        anomalies_rs.matches("forget_after_tampering").count(),
        2,
        "get_anomaly_report and confirm_transaction_anomaly must both wrap results in forget_after_tampering"
    );
}

#[test]
fn phase7c_command_errors_never_leak_database_secrets_or_sql_details() {
    let store_err = CommandError::from(AppError::Store(format!(
        "pg failure {SENTINEL_SECRET} {SENTINEL_SQL}"
    )));
    assert_eq!(store_err.kind, CommandErrorKind::DbUnavailable);
    assert!(!store_err.message.contains(SENTINEL_SECRET));
    assert!(!store_err.message.contains(SENTINEL_SQL));

    let query_err = CommandError::from(AppError::InvalidQuery(format!(
        "bad query {SENTINEL_SECRET} {SENTINEL_SQL}"
    )));
    assert_eq!(query_err.kind, CommandErrorKind::InvalidQuery);
    assert!(!query_err.message.contains(SENTINEL_SECRET));
    assert!(!query_err.message.contains(SENTINEL_SQL));

    let not_found = CommandError::from(AppError::NotFound { seq: 42 });
    assert_eq!(not_found.kind, CommandErrorKind::NotFound);
    assert_eq!(not_found.message, "event #42 not found");

    let tampered = CommandError::from(AppError::Tampered {
        seq: 7,
        reason: format!("hash mismatch {SENTINEL_SECRET}"),
    });
    assert_eq!(tampered.kind, CommandErrorKind::Tampered);
    assert!(!tampered.message.contains(SENTINEL_SECRET));
}
