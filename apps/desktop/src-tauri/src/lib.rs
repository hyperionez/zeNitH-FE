use std::error::Error;

use tauri::{AppHandle, Manager, Runtime, Wry};
use tauri_specta::{Builder, collect_commands};

mod ai;
#[doc(hidden)]
pub mod anchor;
mod backups;
mod commands;
#[doc(hidden)]
pub mod demo;
mod dto;
#[doc(hidden)]
pub mod error;
mod live;
mod market;
mod news;
mod proposals;
#[doc(hidden)]
pub mod reconcile;
mod settings;

#[cfg(debug_assertions)]
const BINDINGS_PATH: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../src/bindings.ts");

#[tauri::command]
#[specta::specta]
fn app_version() -> String {
    env!("CARGO_PKG_VERSION").to_owned()
}

fn specta_builder() -> Builder<Wry> {
    Builder::<Wry>::new().commands(collect_commands![
        app_version,
        commands::get_connection_settings,
        commands::save_connection_settings,
        commands::health_check,
        commands::get_summary,
        commands::list_events,
        commands::get_event,
        commands::verify_ledger,
        commands::trade_amount,
        commands::preview_event,
        commands::record_event,
        commands::preview_reversal,
        commands::reverse_event,
        market::get_valuation,
        market::refresh_market,
        market::set_coin_id,
        market::preview_source_closes,
        market::accept_price_jump,
        market::get_market_settings,
        market::set_target_allocation,
        market::allocation_backtest,
        market::overview::get_performance_overview,
        market::overview::get_asset_market_stats,
        market::overview::get_rebalance_plan,
        market::overview::get_price_coverage,
        market::set_risk_free_rate,
        market::risk::get_risk_report,
        market::forecast::get_forecast_risk,
        market::forecast::get_forecast_risk_attribution,
        market::forecast::get_market_regime,
        market::anomalies::get_anomaly_report,
        market::anomalies::confirm_transaction_anomaly,
        market::anomalies::unconfirm_transaction_anomaly,
        market::anomalies::list_transaction_anomaly_confirmations,
        market::risk::get_stress_test,
        market::risk::get_asset_correlations,
        market::risk::get_performance_history,
        market::risk::get_return_attribution,
        market::asset::get_asset_chart,
        news::get_news,
        news::open_news_article,
        backups::ensure_scheduled_backup,
        backups::run_backup_now,
        backups::set_backup_passphrase,
        backups::choose_backup_folder,
        backups::choose_backup_file,
        backups::verify_backup_file,
        demo::get_demo_status,
        demo::set_demo_mode,
        demo::reset_demo_data,
        ai::get_ai_settings,
        ai::save_ai_settings,
        ai::delete_ai_api_key,
        ai::ask_assistant,
        ai::classify_other_categories,
        ai::get_llm_telemetry,
        ai::clear_llm_cache,
        ai::get_mcp_launch_info,
        proposals::count_pending_proposal_batches,
        proposals::list_proposals,
        proposals::get_proposal_batch,
        proposals::preview_proposal_batch,
        proposals::update_proposal_draft,
        proposals::approve_proposal_batch,
        proposals::reject_proposal_batch,
        proposals::choose_import_file,
        proposals::import_csv_file,
        proposals::import_screenshot_file,
        reconcile::get_exchange_status,
        reconcile::save_bybit_credentials,
        reconcile::delete_bybit_credentials,
        reconcile::sync_bybit,
        reconcile::choose_statement_csv,
        reconcile::import_statement_csv,
        reconcile::get_reconciliation_diff,
        reconcile::count_open_reconciliation_findings,
        reconcile::resolve_reconciliation_finding,
        reconcile::unresolve_reconciliation_finding,
        reconcile::create_reconciliation_proposals,
        anchor::ensure_scheduled_anchor,
        anchor::run_anchor_now,
        anchor::list_anchor_batches,
        anchor::save_anchor_settings,
        anchor::choose_anchor_env_file,
        anchor::read_anchor_deployment,
        anchor::get_signer_balance,
        anchor::verify_event_anchor,
        anchor::export_event_proof,
        anchor::open_anchor_explorer,
    ])
}

fn focus_main_window<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn run() -> Result<(), Box<dyn Error>> {
    let builder = specta_builder();

    #[cfg(debug_assertions)]
    builder.export(specta_typescript::Typescript::default(), BINDINGS_PATH)?;

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            focus_main_window(app);
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(builder.invoke_handler())
        .setup(|app| {
            let config_dir = app.path().app_config_dir()?;
            app.manage(commands::AppState::new(config_dir));
            Ok(())
        })
        .run(tauri::generate_context!())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn typescript_bindings_export() -> Result<(), Box<dyn Error>> {
        specta_builder().export(specta_typescript::Typescript::default(), BINDINGS_PATH)?;
        Ok(())
    }

    #[test]
    fn a_second_launch_is_stopped_before_any_other_plugin_starts() {
        let source = include_str!("lib.rs");
        let start = source
            .find("pub fn run()")
            .unwrap_or_else(|| panic!("run not found"));
        let run_lines: Vec<&str> = source[start..]
            .lines()
            .take_while(|line| line.trim_end() != "}")
            .map(str::trim)
            .collect();
        let plugin_lines: Vec<usize> = run_lines
            .iter()
            .enumerate()
            .filter(|(_, line)| line.starts_with(".plugin("))
            .map(|(index, _)| index)
            .collect();

        assert!(plugin_lines.len() > 1, "{run_lines:?}");
        let first = plugin_lines[0];
        assert_eq!(
            run_lines.get(first..first + 3),
            Some(
                &[
                    ".plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {",
                    "focus_main_window(app);",
                    "}))",
                ][..]
            )
        );
    }
}
