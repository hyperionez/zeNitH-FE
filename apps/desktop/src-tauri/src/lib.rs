use std::error::Error;

use tauri::{Manager, Wry};
use tauri_specta::{Builder, collect_commands};

mod backups;
mod commands;
mod demo;
mod dto;
mod error;
mod live;
mod market;
mod news;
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
    ])
}

pub fn run() -> Result<(), Box<dyn Error>> {
    let builder = specta_builder();

    #[cfg(debug_assertions)]
    builder.export(specta_typescript::Typescript::default(), BINDINGS_PATH)?;

    tauri::Builder::default()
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
}
