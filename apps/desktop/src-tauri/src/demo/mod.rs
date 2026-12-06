use std::{fs, io::ErrorKind, path::Path};

use adapter_postgres::PostgresLedgerStore;
use adapter_secrets::{CredentialStore, SecretString};
use ledger_app::{OsSaltSource, SystemClock};
use ledger_import::{DEMO_DATABASE, ImportError, reset_demo, seed_demo};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::{
    commands::{AppState, has_text, open_pool},
    dto::{HealthDto, HealthStatus},
    error::{CommandError, CommandErrorKind},
    settings::{self, ConnectionSettingsInput},
};

#[cfg(test)]
mod tests;

const DEMO_FILE: &str = "demo.json";
const DEMO_ROLE: &str = "ledger_demo_owner";
const DEMO_PASSWORD_ACCOUNT: &str = "demo-database-password";

#[derive(Debug, Default, Serialize, Deserialize)]
struct DemoFile {
    enabled: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct DemoStatusDto {
    pub enabled: bool,
    pub has_password: bool,
}

pub trait DemoCredentials {
    fn read_demo_password(&self) -> Result<Option<SecretString>, CommandError>;
    fn write_demo_password(&self, password: &SecretString) -> Result<(), CommandError>;
    fn delete_demo_password(&self) -> Result<(), CommandError>;
}

impl DemoCredentials for CredentialStore {
    fn read_demo_password(&self) -> Result<Option<SecretString>, CommandError> {
        Ok(self.read(DEMO_PASSWORD_ACCOUNT)?.filter(has_text))
    }

    fn write_demo_password(&self, password: &SecretString) -> Result<(), CommandError> {
        Ok(self.write(DEMO_PASSWORD_ACCOUNT, password)?)
    }

    fn delete_demo_password(&self) -> Result<(), CommandError> {
        Ok(self.delete(DEMO_PASSWORD_ACCOUNT)?)
    }
}

pub fn enabled(config_dir: &Path) -> Result<bool, CommandError> {
    match fs::read(config_dir.join(DEMO_FILE)) {
        Ok(bytes) => serde_json::from_slice::<DemoFile>(&bytes)
            .map(|file| file.enabled)
            .map_err(|_| {
                CommandError::new(CommandErrorKind::InvalidSettings, "demo file is not valid")
            }),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(false),
        Err(_) => Err(CommandError::new(
            CommandErrorKind::Internal,
            "demo file cannot be read",
        )),
    }
}

fn save_enabled(config_dir: &Path, enabled: bool) -> Result<(), CommandError> {
    let bytes = serde_json::to_vec_pretty(&DemoFile { enabled }).map_err(|_| {
        CommandError::new(CommandErrorKind::Internal, "demo file cannot be encoded")
    })?;
    settings::write_config_file(config_dir, DEMO_FILE, &bytes)
}

pub fn demo_mode_error() -> CommandError {
    CommandError::new(CommandErrorKind::DemoMode, "not available in demo mode")
}

pub fn ensure_not_demo(config_dir: &Path) -> Result<(), CommandError> {
    if enabled(config_dir)? {
        return Err(demo_mode_error());
    }
    Ok(())
}

pub fn demo_settings(connection: &ConnectionSettingsInput) -> ConnectionSettingsInput {
    ConnectionSettingsInput {
        database: DEMO_DATABASE.to_owned(),
        user: DEMO_ROLE.to_owned(),
        ..connection.clone()
    }
}

fn seed_failure(error: ImportError) -> CommandError {
    match error {
        ImportError::Store(error) => error.into(),
        _ => CommandError::new(
            CommandErrorKind::Internal,
            "demo ledger could not be seeded",
        ),
    }
}

pub async fn connect(
    connection: &ConnectionSettingsInput,
    credentials: &impl DemoCredentials,
) -> Result<PostgresLedgerStore, CommandError> {
    let password = credentials.read_demo_password()?.ok_or_else(|| {
        CommandError::new(
            CommandErrorKind::NotConfigured,
            "demo database password is not set",
        )
    })?;
    let options = settings::connect_options(&demo_settings(connection), &password)?;
    let store = PostgresLedgerStore::from_pool(open_pool(options).await?);
    seed_demo(&store, DEMO_DATABASE, &SystemClock, &OsSaltSource)
        .await
        .map_err(seed_failure)?;
    store.ensure_schema_current().await?;
    Ok(store)
}

pub async fn is_demo_database(store: &PostgresLedgerStore) -> bool {
    store.ensure_demo_target(DEMO_DATABASE).await.is_ok()
}

pub struct DemoSwitch {
    was_enabled: bool,
    previous_password: Option<Option<SecretString>>,
}

pub fn switch_demo(
    config_dir: &Path,
    credentials: &impl DemoCredentials,
    enable: bool,
    password: Option<SecretString>,
) -> Result<DemoSwitch, CommandError> {
    let was_enabled = match enabled(config_dir) {
        Ok(was_enabled) => was_enabled,
        Err(_) if !enable => true,
        Err(error) => return Err(error),
    };
    let password = password.filter(|_| enable).filter(has_text);
    if enable && password.is_none() && credentials.read_demo_password()?.is_none() {
        return Err(CommandError::new(
            CommandErrorKind::NotConfigured,
            "demo database password is not set",
        ));
    }
    let mut previous_password = None;
    if let Some(password) = password {
        previous_password = Some(credentials.read_demo_password()?);
        credentials.write_demo_password(&password)?;
    }
    let switch = DemoSwitch {
        was_enabled,
        previous_password,
    };
    if let Err(error) = save_enabled(config_dir, enable) {
        undo_switch(config_dir, credentials, switch)?;
        return Err(error);
    }
    Ok(switch)
}

pub fn undo_switch(
    config_dir: &Path,
    credentials: &impl DemoCredentials,
    switch: DemoSwitch,
) -> Result<(), CommandError> {
    match switch.previous_password {
        Some(Some(previous)) => credentials.write_demo_password(&previous)?,
        Some(None) => credentials.delete_demo_password()?,
        None => {}
    }
    save_enabled(config_dir, switch.was_enabled)
}

fn connection_failed(health: &HealthDto) -> CommandError {
    CommandError::new(
        CommandErrorKind::DbUnavailable,
        health
            .detail
            .clone()
            .unwrap_or_else(|| "demo database is not reachable".to_owned()),
    )
}

pub fn finish_switch(
    config_dir: &Path,
    credentials: &impl DemoCredentials,
    switch: DemoSwitch,
    enabled: bool,
    health: Result<HealthDto, CommandError>,
) -> Result<HealthDto, CommandError> {
    let connected = matches!(&health, Ok(health) if health.status == HealthStatus::Connected);
    if enabled && !connected {
        undo_switch(config_dir, credentials, switch)?;
        return Err(match health {
            Ok(health) => connection_failed(&health),
            Err(error) => error,
        });
    }
    health
}

#[tauri::command]
#[specta::specta]
pub async fn get_demo_status(state: State<'_, AppState>) -> Result<DemoStatusDto, CommandError> {
    Ok(DemoStatusDto {
        enabled: enabled(state.config_dir())?,
        has_password: state.credentials.read_demo_password()?.is_some(),
    })
}

#[tauri::command]
#[specta::specta]
pub async fn set_demo_mode(
    state: State<'_, AppState>,
    enabled: bool,
    password: Option<String>,
) -> Result<HealthDto, CommandError> {
    let switch = switch_demo(
        state.config_dir(),
        &state.credentials,
        enabled,
        password.map(SecretString::from),
    )?;
    state.reset_connection().await;
    let health = state.probe().await;
    let finished = finish_switch(
        state.config_dir(),
        &state.credentials,
        switch,
        enabled,
        health,
    );
    if finished.is_err() {
        state.reset_connection().await;
    }
    finished
}

#[tauri::command]
#[specta::specta]
pub async fn reset_demo_data(state: State<'_, AppState>) -> Result<HealthDto, CommandError> {
    let store = state.demo_store().await?;
    reset_demo(&store, DEMO_DATABASE, &SystemClock, &OsSaltSource)
        .await
        .map_err(seed_failure)?;
    state.reset_connection().await;
    state.probe().await
}
