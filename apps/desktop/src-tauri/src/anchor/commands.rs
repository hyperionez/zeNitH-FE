use std::path::PathBuf;

use adapter_hyperevm::{HyperEvmAnchor, signer_address};
use adapter_postgres::PostgresLedgerStore;
use ledger_app::{
    AnchorFailureKind, AnchorStore, AppError, Clock, LEDGER_STREAM, SystemClock,
    sync_forecast_assets, verify_record,
};
use tauri::{AppHandle, State, async_runtime::spawn_blocking};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

use super::{
    batches, config_from_input,
    dto::{
        AnchorBatchDto, AnchorDeploymentDto, AnchorSettingsInput, AnchorStatusDto, EventProofDto,
        SignerKeyState, is_explorer_tx_url,
    },
    files, forecasts_due_now, overview_now, should_start_automatically, signer_status, start_cycle,
    status_from_overview, verify_event, with_forecast_due,
};
use crate::{
    commands::AppState,
    demo,
    error::{CommandError, CommandErrorKind, anchor_failure},
};

const PROOF_EXTENSION: &str = "json";

fn internal() -> CommandError {
    CommandError::new(CommandErrorKind::Internal, "background task failed")
}

fn dialog_path_error() -> CommandError {
    CommandError::new(CommandErrorKind::Anchor, files::KEY_FILE_UNREADABLE)
}

fn checked_seq(seq: u32) -> Result<u64, CommandError> {
    if seq == 0 {
        return Err(CommandError::new(
            CommandErrorKind::InvalidQuery,
            "query is not valid",
        ));
    }
    Ok(u64::from(seq))
}

async fn ledger_store(state: &AppState) -> Result<PostgresLedgerStore, CommandError> {
    Ok(state.store().await?.inner().clone())
}

async fn status_now(state: &AppState) -> Result<AnchorStatusDto, CommandError> {
    let store = ledger_store(state).await?;
    let env_file = files::load_env_file(state.config_dir())?;
    let overview = overview_now(&store).await?;
    Ok(status_from_overview(
        &overview,
        signer_status(env_file.as_deref()),
        demo::enabled(state.config_dir())?,
        &state.anchor,
        SystemClock.now(),
    )
    .await)
}

#[tauri::command]
#[specta::specta]
pub async fn ensure_scheduled_anchor(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<AnchorStatusDto, CommandError> {
    let services = &state.anchor;
    let generation = services.generation().await;
    let store = ledger_store(&state).await?;
    let env_file = files::load_env_file(state.config_dir())?;
    let overview = overview_now(&store).await?;
    let signer = signer_status(env_file.as_deref());
    let now = SystemClock.now();
    let _ = sync_forecast_assets(&store, &store).await;
    let forecast_due = forecasts_due_now(&store).await.unwrap_or(false);
    if should_start_automatically(
        &with_forecast_due(&overview, forecast_due),
        signer.state == SignerKeyState::Found,
        services.has_alarm().await,
        services.is_running(),
        services.last_auto_attempt().await,
        now,
    ) && let Some(guard) = services.try_begin()
    {
        services.note_auto_attempt(generation, now).await;
        start_cycle(&app, guard, store, env_file, generation);
    }
    Ok(status_from_overview(
        &overview,
        signer,
        demo::enabled(state.config_dir())?,
        services,
        now,
    )
    .await)
}

#[tauri::command]
#[specta::specta]
pub async fn run_anchor_now(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<AnchorStatusDto, CommandError> {
    let generation = state.anchor.generation().await;
    let store = ledger_store(&state).await?;
    let env_file = files::load_env_file(state.config_dir())?;
    let overview = overview_now(&store).await?;
    if overview.tamper.is_some() {
        return Err(anchor_failure(AnchorFailureKind::Alarm));
    }
    if overview.config.is_none() {
        return Err(anchor_failure(AnchorFailureKind::NotConfigured));
    }
    let signer = signer_status(env_file.as_deref());
    if signer.state != SignerKeyState::Found {
        return Err(files::signer_key_error(signer.state));
    }
    let guard = state
        .anchor
        .try_begin()
        .ok_or_else(|| anchor_failure(AnchorFailureKind::Busy))?;
    start_cycle(&app, guard, store, env_file, generation);
    Ok(status_from_overview(
        &overview,
        signer,
        demo::enabled(state.config_dir())?,
        &state.anchor,
        SystemClock.now(),
    )
    .await)
}

#[tauri::command]
#[specta::specta]
pub async fn list_anchor_batches(
    state: State<'_, AppState>,
) -> Result<Vec<AnchorBatchDto>, CommandError> {
    batches(&ledger_store(&state).await?).await
}

#[tauri::command]
#[specta::specta]
pub async fn save_anchor_settings(
    state: State<'_, AppState>,
    settings: AnchorSettingsInput,
) -> Result<AnchorStatusDto, CommandError> {
    let config = config_from_input(&settings)?;
    let store = ledger_store(&state).await?;
    store.save_anchor_config(&config).await?;
    status_now(&state).await
}

#[tauri::command]
#[specta::specta]
pub async fn choose_anchor_env_file(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<AnchorStatusDto, CommandError> {
    let dialog = app.dialog().file();
    let picked = spawn_blocking(move || dialog.blocking_pick_file())
        .await
        .map_err(|_| internal())?;
    if let Some(picked) = picked {
        let path: PathBuf = picked.into_path().map_err(|_| dialog_path_error())?;
        files::save_env_file(state.config_dir(), &path)?;
    }
    status_now(&state).await
}

#[tauri::command]
#[specta::specta]
pub async fn read_anchor_deployment(
    app: AppHandle,
) -> Result<Option<AnchorDeploymentDto>, CommandError> {
    let dialog = app
        .dialog()
        .file()
        .add_filter("Deployment", &[PROOF_EXTENSION]);
    let picked = spawn_blocking(move || dialog.blocking_pick_file())
        .await
        .map_err(|_| internal())?;
    let Some(picked) = picked else {
        return Ok(None);
    };
    let path = picked
        .into_path()
        .map_err(|_| CommandError::new(CommandErrorKind::Anchor, files::DEPLOYMENT_INVALID))?;
    let deployment = spawn_blocking(move || files::read_deployment(&path))
        .await
        .map_err(|_| internal())??;
    Ok(Some(AnchorDeploymentDto {
        chain_id: deployment.chain_id,
        contract: deployment.address,
    }))
}

#[tauri::command]
#[specta::specta]
pub async fn get_signer_balance(
    state: State<'_, AppState>,
) -> Result<Option<String>, CommandError> {
    let store = ledger_store(&state).await?;
    let Some(config) = store.load_anchor_config().await? else {
        return Ok(None);
    };
    let env_file = files::load_env_file(state.config_dir())?;
    let Ok(key) = files::read_signer_key(env_file.as_deref()) else {
        return Ok(None);
    };
    let address = signer_address(&key).map_err(AppError::from)?;
    drop(key);
    let chain = HyperEvmAnchor::read_only(&config).map_err(AppError::from)?;
    Ok(Some(chain.balance(address).await.map_err(AppError::from)?))
}

#[tauri::command]
#[specta::specta]
pub async fn verify_event_anchor(
    state: State<'_, AppState>,
    seq: u32,
) -> Result<EventProofDto, CommandError> {
    let seq = checked_seq(seq)?;
    verify_event(&ledger_store(&state).await?, seq).await
}

#[tauri::command]
#[specta::specta]
pub async fn export_event_proof(
    app: AppHandle,
    state: State<'_, AppState>,
    seq: u32,
) -> Result<Option<String>, CommandError> {
    let seq = checked_seq(seq)?;
    let store = ledger_store(&state).await?;
    let package = verify_record(&store, &store, LEDGER_STREAM, seq).await?;
    let bytes = serde_json::to_vec_pretty(&package).map_err(|_| internal())?;
    let dialog = app
        .dialog()
        .file()
        .set_file_name(format!("zenith-proof-{seq}.{PROOF_EXTENSION}"))
        .add_filter("Proof package", &[PROOF_EXTENSION]);
    let picked = spawn_blocking(move || dialog.blocking_save_file())
        .await
        .map_err(|_| internal())?;
    let Some(picked) = picked else {
        return Ok(None);
    };
    let path = picked.into_path().map_err(|_| internal())?;
    let name = path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned());
    spawn_blocking(move || std::fs::write(&path, bytes))
        .await
        .map_err(|_| internal())?
        .map_err(|_| {
            CommandError::new(CommandErrorKind::Internal, "proof file cannot be written")
        })?;
    Ok(name)
}

#[tauri::command]
#[specta::specta]
pub async fn open_anchor_explorer(app: AppHandle, url: String) -> Result<(), CommandError> {
    if !is_explorer_tx_url(&url) {
        return Err(CommandError::new(
            CommandErrorKind::InvalidQuery,
            "query is not valid",
        ));
    }
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|_| CommandError::new(CommandErrorKind::Internal, "the link could not be opened"))
}
