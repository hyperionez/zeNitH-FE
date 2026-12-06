use std::{
    cell::RefCell,
    path::PathBuf,
    sync::atomic::{AtomicU64, Ordering},
};

use adapter_secrets::ExposeSecret;

use super::*;

static DIR_COUNTER: AtomicU64 = AtomicU64::new(0);

const BACKUP_SOURCE: &str = include_str!("../backups/mod.rs");
const DEMO_SOURCE: &str = include_str!("mod.rs");
const OTHER_SOURCES: [&str; 16] = [
    include_str!("../commands/mod.rs"),
    include_str!("../ai/mod.rs"),
    include_str!("../ai/settings.rs"),
    include_str!("../proposals/mod.rs"),
    include_str!("../proposals/dto.rs"),
    include_str!("../backups/mod.rs"),
    include_str!("../market/mod.rs"),
    include_str!("../market/overview.rs"),
    include_str!("../market/risk.rs"),
    include_str!("../market/asset.rs"),
    include_str!("../news/mod.rs"),
    include_str!("../live/mod.rs"),
    include_str!("../dto/mod.rs"),
    include_str!("../settings.rs"),
    include_str!("../error.rs"),
    include_str!("../lib.rs"),
];

fn temp_config_dir() -> PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "zenith-demo-test-{}-{}",
        std::process::id(),
        DIR_COUNTER.fetch_add(1, Ordering::Relaxed)
    ));
    let _ = fs::remove_dir_all(&dir);
    dir
}

#[derive(Default)]
struct FakeCredentials {
    password: RefCell<Option<String>>,
}

impl FakeCredentials {
    fn with(password: &str) -> Self {
        Self {
            password: RefCell::new(Some(password.to_owned())),
        }
    }

    fn stored(&self) -> Option<String> {
        self.password.borrow().clone()
    }
}

impl DemoCredentials for FakeCredentials {
    fn read_demo_password(&self) -> Result<Option<SecretString>, CommandError> {
        Ok(self.password.borrow().clone().map(SecretString::from))
    }

    fn write_demo_password(&self, password: &SecretString) -> Result<(), CommandError> {
        *self.password.borrow_mut() = Some(password.expose_secret().to_owned());
        Ok(())
    }

    fn delete_demo_password(&self) -> Result<(), CommandError> {
        *self.password.borrow_mut() = None;
        Ok(())
    }
}

fn secret(value: &str) -> Option<SecretString> {
    Some(SecretString::from(value.to_owned()))
}

#[test]
fn demo_settings_target_the_demo_database_and_role_on_the_same_server() {
    let connection = ConnectionSettingsInput {
        host: "localhost".into(),
        port: 5433,
        database: "ledger".into(),
        user: "ledger_runtime".into(),
        allow_remote: false,
    };
    let demo = demo_settings(&connection);
    assert_eq!(demo.database, DEMO_DATABASE);
    assert_eq!(demo.user, DEMO_ROLE);
    assert_eq!(demo.host, connection.host);
    assert_eq!(demo.port, connection.port);
    assert_eq!(demo.allow_remote, connection.allow_remote);
}

#[test]
fn demo_mode_is_off_until_switched_on() -> Result<(), CommandError> {
    let dir = temp_config_dir();
    assert!(!enabled(&dir)?);
    switch_demo(&dir, &FakeCredentials::with("demo-pass"), true, None)?;
    assert!(enabled(&dir)?);
    switch_demo(&dir, &FakeCredentials::default(), false, None)?;
    assert!(!enabled(&dir)?);
    let _ = fs::remove_dir_all(&dir);
    Ok(())
}

#[test]
fn a_corrupt_demo_file_is_an_error_not_a_silent_switch() {
    let dir = temp_config_dir();
    let _ = fs::create_dir_all(&dir);
    let _ = fs::write(dir.join(DEMO_FILE), b"{not json");
    let result = enabled(&dir);
    assert_eq!(
        result.map_err(|error| error.kind),
        Err(CommandErrorKind::InvalidSettings)
    );
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn enabling_without_any_demo_password_changes_nothing() -> Result<(), CommandError> {
    let dir = temp_config_dir();
    let credentials = FakeCredentials::default();
    let result = switch_demo(&dir, &credentials, true, secret(""));
    assert_eq!(
        result.err().map(|error| error.kind),
        Some(CommandErrorKind::NotConfigured)
    );
    assert!(!enabled(&dir)?);
    assert_eq!(credentials.stored(), None);
    Ok(())
}

#[test]
fn undo_restores_the_previous_password_and_flag() -> Result<(), CommandError> {
    let dir = temp_config_dir();
    let credentials = FakeCredentials::with("old-pass");
    let switch = switch_demo(&dir, &credentials, true, secret("new-pass"))?;
    assert!(enabled(&dir)?);
    assert_eq!(credentials.stored().as_deref(), Some("new-pass"));
    undo_switch(&dir, &credentials, switch)?;
    assert!(!enabled(&dir)?);
    assert_eq!(credentials.stored().as_deref(), Some("old-pass"));
    let _ = fs::remove_dir_all(&dir);
    Ok(())
}

#[test]
fn undo_removes_a_first_time_password() -> Result<(), CommandError> {
    let dir = temp_config_dir();
    let credentials = FakeCredentials::default();
    let switch = switch_demo(&dir, &credentials, true, secret("first-pass"))?;
    undo_switch(&dir, &credentials, switch)?;
    assert_eq!(credentials.stored(), None);
    assert!(!enabled(&dir)?);
    let _ = fs::remove_dir_all(&dir);
    Ok(())
}

#[test]
fn disabling_keeps_the_stored_demo_password() -> Result<(), CommandError> {
    let dir = temp_config_dir();
    let credentials = FakeCredentials::with("demo-pass");
    switch_demo(&dir, &credentials, true, None)?;
    switch_demo(&dir, &credentials, false, None)?;
    assert_eq!(credentials.stored().as_deref(), Some("demo-pass"));
    let _ = fs::remove_dir_all(&dir);
    Ok(())
}

#[test]
fn backups_are_refused_in_demo_mode() -> Result<(), CommandError> {
    let dir = temp_config_dir();
    assert_eq!(ensure_not_demo(&dir), Ok(()));
    switch_demo(&dir, &FakeCredentials::with("demo-pass"), true, None)?;
    assert_eq!(
        ensure_not_demo(&dir).map_err(|error| error.kind),
        Err(CommandErrorKind::DemoMode)
    );
    let _ = fs::remove_dir_all(&dir);
    Ok(())
}

#[test]
fn every_backup_command_refuses_demo_before_touching_a_store_or_dialog() {
    assert!(!BACKUP_SOURCE.contains("state.store()"));
    let commands: Vec<&str> = BACKUP_SOURCE.split("#[tauri::command]").skip(1).collect();
    assert!(!commands.is_empty());
    for command in commands {
        let guard = command.find("demo::ensure_not_demo(state.config_dir())?;");
        assert!(guard.is_some(), "backup command without a demo guard");
        for later in ["state.real_store()", "app.dialog()"] {
            if let Some(position) = command.find(later) {
                assert!(
                    guard < Some(position),
                    "demo guard must come before {later}"
                );
            }
        }
    }
}

#[test]
fn demo_seed_and_reset_only_target_the_demo_database_constant() {
    for call in ["seed_demo(", "reset_demo("] {
        let calls: Vec<String> = DEMO_SOURCE
            .split(call)
            .skip(1)
            .map(|rest| rest.split_whitespace().collect())
            .collect();
        assert!(!calls.is_empty(), "{call} not found");
        for arguments in calls {
            let second = arguments.split(',').nth(1);
            assert_eq!(
                second,
                Some("DEMO_DATABASE"),
                "{call} must use DEMO_DATABASE"
            );
        }
    }
    assert!(!DEMO_SOURCE.contains("drop_owned_objects"));
    for source in OTHER_SOURCES {
        assert!(!source.contains("ledger_import"));
        assert!(!source.contains("drop_owned_objects"));
    }
}

#[test]
fn a_corrupt_demo_file_can_still_be_switched_off() -> Result<(), CommandError> {
    let dir = temp_config_dir();
    let _ = fs::create_dir_all(&dir);
    let _ = fs::write(dir.join(DEMO_FILE), b"{not json");
    switch_demo(&dir, &FakeCredentials::default(), false, None)?;
    assert!(!enabled(&dir)?);
    let _ = fs::remove_dir_all(&dir);
    Ok(())
}

#[test]
fn switching_off_ignores_a_password() -> Result<(), CommandError> {
    let dir = temp_config_dir();
    let credentials = FakeCredentials::with("demo-pass");
    switch_demo(&dir, &credentials, false, secret("other-pass"))?;
    assert_eq!(credentials.stored().as_deref(), Some("demo-pass"));
    let _ = fs::remove_dir_all(&dir);
    Ok(())
}

fn health(status: HealthStatus) -> Result<HealthDto, CommandError> {
    Ok(HealthDto {
        status,
        detail: None,
    })
}

#[test]
fn an_unreachable_demo_database_rolls_the_switch_back() -> Result<(), CommandError> {
    let dir = temp_config_dir();
    let credentials = FakeCredentials::with("old-pass");
    let switch = switch_demo(&dir, &credentials, true, secret("wrong-pass"))?;
    let finished = finish_switch(
        &dir,
        &credentials,
        switch,
        true,
        health(HealthStatus::Unreachable),
    );
    assert_eq!(
        finished.map_err(|error| error.kind),
        Err(CommandErrorKind::DbUnavailable)
    );
    assert!(!enabled(&dir)?);
    assert_eq!(credentials.stored().as_deref(), Some("old-pass"));
    let _ = fs::remove_dir_all(&dir);
    Ok(())
}

#[test]
fn a_connected_demo_database_keeps_the_switch() -> Result<(), CommandError> {
    let dir = temp_config_dir();
    let credentials = FakeCredentials::default();
    let switch = switch_demo(&dir, &credentials, true, secret("demo-pass"))?;
    let finished = finish_switch(
        &dir,
        &credentials,
        switch,
        true,
        health(HealthStatus::Connected),
    );
    assert!(finished.is_ok());
    assert!(enabled(&dir)?);
    assert_eq!(credentials.stored().as_deref(), Some("demo-pass"));
    let _ = fs::remove_dir_all(&dir);
    Ok(())
}
