use std::{
    fs::{self, File, OpenOptions},
    io::{self, ErrorKind, Write},
    net::IpAddr,
    path::Path,
    process,
    sync::atomic::{AtomicU64, Ordering},
};

use adapter_secrets::{ExposeSecret, SecretString};
use serde::{Deserialize, Serialize};
use sqlx::postgres::{PgConnectOptions, PgSslMode};

use crate::error::{CommandError, CommandErrorKind};

const CONFIG_FILE: &str = "config.json";
const MAX_HOST_LEN: usize = 253;
const MAX_NAME_LEN: usize = 63;

static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct ConnectionSettingsInput {
    pub host: String,
    pub port: u32,
    pub database: String,
    pub user: String,
    #[serde(default)]
    pub allow_remote: bool,
}

impl Default for ConnectionSettingsInput {
    fn default() -> Self {
        Self {
            host: "127.0.0.1".into(),
            port: 5432,
            database: "ledger".into(),
            user: "ledger_runtime".into(),
            allow_remote: false,
        }
    }
}

fn invalid_settings(message: impl Into<String>) -> CommandError {
    CommandError::new(CommandErrorKind::InvalidSettings, message)
}

fn internal(message: &str) -> CommandError {
    CommandError::new(CommandErrorKind::Internal, message)
}

fn is_loopback(host: &str) -> bool {
    host.eq_ignore_ascii_case("localhost")
        || host
            .trim_start_matches('[')
            .trim_end_matches(']')
            .parse::<IpAddr>()
            .is_ok_and(|ip| ip.is_loopback())
}

pub fn validated_port(settings: &ConnectionSettingsInput) -> Result<u16, CommandError> {
    for (field, value, max_len) in [
        ("host", &settings.host, MAX_HOST_LEN),
        ("database", &settings.database, MAX_NAME_LEN),
        ("user", &settings.user, MAX_NAME_LEN),
    ] {
        if value.is_empty() {
            return Err(invalid_settings(format!("{field} must not be empty")));
        }
        if value.chars().any(|c| c.is_control() || c.is_whitespace()) {
            return Err(invalid_settings(format!(
                "{field} must not contain whitespace or control characters"
            )));
        }
        if value.len() > max_len {
            return Err(invalid_settings(format!(
                "{field} must be at most {max_len} characters"
            )));
        }
    }
    if !settings.allow_remote && !is_loopback(&settings.host) {
        return Err(invalid_settings("remote host requires allow_remote"));
    }
    u16::try_from(settings.port)
        .ok()
        .filter(|port| *port != 0)
        .ok_or_else(|| invalid_settings("port must be between 1 and 65535"))
}

pub fn load(config_dir: &Path) -> Result<ConnectionSettingsInput, CommandError> {
    match fs::read(config_dir.join(CONFIG_FILE)) {
        Ok(bytes) => {
            serde_json::from_slice(&bytes).map_err(|_| invalid_settings("config file is not valid"))
        }
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(ConnectionSettingsInput::default()),
        Err(_) => Err(internal("config file cannot be read")),
    }
}

pub fn saved(config_dir: &Path) -> Option<ConnectionSettingsInput> {
    let bytes = fs::read(config_dir.join(CONFIG_FILE)).ok()?;
    serde_json::from_slice(&bytes).ok()
}

fn write_synced(mut file: File, bytes: &[u8]) -> io::Result<()> {
    file.write_all(bytes)?;
    file.sync_all()
}

pub fn save(config_dir: &Path, settings: &ConnectionSettingsInput) -> Result<(), CommandError> {
    let bytes =
        serde_json::to_vec_pretty(settings).map_err(|_| internal("config cannot be encoded"))?;
    write_config_file(config_dir, CONFIG_FILE, &bytes)
}

pub fn write_config_file(
    config_dir: &Path,
    file_name: &str,
    bytes: &[u8],
) -> Result<(), CommandError> {
    let write_failed = |_| internal("config file cannot be written");
    fs::create_dir_all(config_dir).map_err(write_failed)?;
    let temp_path = config_dir.join(format!(
        "{file_name}.{}.{}.tmp",
        process::id(),
        TEMP_COUNTER.fetch_add(1, Ordering::Relaxed)
    ));
    let file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temp_path)
        .map_err(write_failed)?;
    let result =
        write_synced(file, bytes).and_then(|()| fs::rename(&temp_path, config_dir.join(file_name)));
    if result.is_err() {
        let _ = fs::remove_file(&temp_path);
    }
    result.map_err(write_failed)
}

pub fn connect_options(
    settings: &ConnectionSettingsInput,
    password: &SecretString,
) -> Result<PgConnectOptions, CommandError> {
    let ssl_mode = if is_loopback(&settings.host) {
        PgSslMode::Disable
    } else {
        PgSslMode::VerifyFull
    };
    Ok(PgConnectOptions::new_without_pgpass()
        .host(&settings.host)
        .port(validated_port(settings)?)
        .database(&settings.database)
        .username(&settings.user)
        .password(password.expose_secret())
        .ssl_mode(ssl_mode))
}

pub fn connection_failure(error: &sqlx::Error) -> CommandError {
    let detail = match error {
        sqlx::Error::Database(database_error) => match database_error.code() {
            Some(code) => format!("server rejected the connection (SQLSTATE {code})"),
            None => "server rejected the connection".to_owned(),
        },
        sqlx::Error::PoolTimedOut => "connection timed out".to_owned(),
        sqlx::Error::Io(_) => "server is unreachable".to_owned(),
        sqlx::Error::Tls(_) => "TLS handshake failed".to_owned(),
        _ => "connection failed".to_owned(),
    };
    CommandError::new(CommandErrorKind::DbUnavailable, detail)
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;

    fn temp_config_dir(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("zenith-desktop-test-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    fn settings(host: &str, port: u32, database: &str, user: &str) -> ConnectionSettingsInput {
        ConnectionSettingsInput {
            host: host.into(),
            port,
            database: database.into(),
            user: user.into(),
            allow_remote: true,
        }
    }

    #[test]
    fn validation_accepts_defaults_and_port_bounds() {
        assert_eq!(
            validated_port(&ConnectionSettingsInput::default()).unwrap(),
            5432
        );
        assert_eq!(validated_port(&settings("db", 1, "l", "u")).unwrap(), 1);
        assert_eq!(
            validated_port(&settings("db", 65535, "l", "u")).unwrap(),
            65535
        );
    }

    #[test]
    fn validation_rejects_blank_fields_and_bad_ports() {
        for invalid in [
            settings("", 5432, "l", "u"),
            settings("db", 5432, " ", "u"),
            settings("db", 5432, "l", ""),
            settings("db", 0, "l", "u"),
            settings("db", 65536, "l", "u"),
        ] {
            assert_eq!(
                validated_port(&invalid).unwrap_err().kind,
                CommandErrorKind::InvalidSettings
            );
        }
    }

    #[test]
    fn validation_rejects_whitespace_and_control_characters() {
        for invalid in [
            settings("db host", 5432, "l", "u"),
            settings("db\nhost", 5432, "l", "u"),
            settings("db", 5432, "led\tger", "u"),
            settings("db", 5432, "l", "us er"),
            settings("db", 5432, "l", "u\u{7f}"),
            settings("db", 5432, "l", "u\u{0}"),
            settings(" db", 5432, "l", "u"),
        ] {
            assert_eq!(
                validated_port(&invalid).unwrap_err().kind,
                CommandErrorKind::InvalidSettings
            );
        }
    }

    #[test]
    fn validation_limits_lengths() {
        let host = "h".repeat(253);
        let name = "n".repeat(63);
        assert!(validated_port(&settings(&host, 5432, &name, &name)).is_ok());
        for invalid in [
            settings(&"h".repeat(254), 5432, "l", "u"),
            settings("db", 5432, &"n".repeat(64), "u"),
            settings("db", 5432, "l", &"n".repeat(64)),
        ] {
            assert_eq!(
                validated_port(&invalid).unwrap_err().kind,
                CommandErrorKind::InvalidSettings
            );
        }
    }

    fn entries(dir: &Path) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(dir)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }

    #[test]
    fn save_ignores_a_stale_temp_file_from_an_old_run() {
        let dir = temp_config_dir("stale-temp");
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("config.json.tmp"), b"stale").unwrap();
        let saved = settings("10.0.0.5", 6543, "made_up", "reader");
        save(&dir, &saved).unwrap();
        assert_eq!(load(&dir).unwrap(), saved);
        assert_eq!(entries(&dir), vec!["config.json", "config.json.tmp"]);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn failed_save_leaves_no_temp_file() {
        let dir = temp_config_dir("failed-save");
        fs::create_dir_all(dir.join(CONFIG_FILE)).unwrap();
        let error = save(&dir, &ConnectionSettingsInput::default()).unwrap_err();
        assert_eq!(error.kind, CommandErrorKind::Internal);
        assert_eq!(entries(&dir), vec!["config.json"]);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn saved_is_none_when_missing_or_unreadable() {
        let dir = temp_config_dir("saved");
        assert_eq!(saved(&dir), None);
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join(CONFIG_FILE), b"{\"host\":").unwrap();
        assert_eq!(saved(&dir), None);
        let stored = settings("10.0.0.5", 6543, "made_up", "reader");
        save(&dir, &stored).unwrap();
        assert_eq!(saved(&dir), Some(stored));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn load_returns_defaults_when_file_is_missing() {
        let dir = temp_config_dir("missing");
        assert_eq!(load(&dir).unwrap(), ConnectionSettingsInput::default());
    }

    #[test]
    fn save_then_load_round_trips_without_leaving_temp_file() {
        let dir = temp_config_dir("round-trip");
        let saved = settings("10.0.0.5", 6543, "made_up", "reader");
        save(&dir, &saved).unwrap();
        save(&dir, &saved).unwrap();
        assert_eq!(load(&dir).unwrap(), saved);
        assert_eq!(entries(&dir), vec!["config.json"]);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn load_rejects_malformed_file() {
        let dir = temp_config_dir("malformed");
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join(CONFIG_FILE), b"{\"host\":").unwrap();
        assert_eq!(
            load(&dir).unwrap_err().kind,
            CommandErrorKind::InvalidSettings
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn connect_options_keep_special_characters_without_url_encoding() {
        let options = connect_options(
            &settings("db.local", 5433, "led%20ger", "us@er"),
            &SecretString::from("p@ss:/word"),
        )
        .unwrap();
        assert_eq!(options.get_host(), "db.local");
        assert_eq!(options.get_port(), 5433);
        assert_eq!(options.get_database(), Some("led%20ger"));
        assert_eq!(options.get_username(), "us@er");
    }

    fn made_up() -> SecretString {
        SecretString::from("made-up")
    }

    fn local(host: &str) -> ConnectionSettingsInput {
        ConnectionSettingsInput {
            host: host.into(),
            ..ConnectionSettingsInput::default()
        }
    }

    #[test]
    fn remote_host_without_opt_in_is_rejected() {
        for host in [
            "db.example.test",
            "10.0.0.5",
            "[::2]",
            "localhost.example.test",
            "127.0.0.1.example.test",
        ] {
            let error = validated_port(&local(host)).unwrap_err();
            assert_eq!(error.kind, CommandErrorKind::InvalidSettings);
            assert_eq!(error.message, "remote host requires allow_remote");
            assert!(connect_options(&local(host), &made_up()).is_err());
        }
    }

    #[test]
    fn loopback_hosts_are_accepted_without_opt_in_and_without_tls() {
        for host in [
            "127.0.0.1",
            "::1",
            "[::1]",
            "localhost",
            "LOCALHOST",
            "127.0.0.2",
        ] {
            let options = connect_options(&local(host), &made_up()).unwrap();
            assert!(matches!(options.get_ssl_mode(), PgSslMode::Disable));
        }
    }

    #[test]
    fn remote_host_with_opt_in_requires_verified_tls() {
        let options =
            connect_options(&settings("db.example.test", 5432, "l", "u"), &made_up()).unwrap();
        assert!(matches!(options.get_ssl_mode(), PgSslMode::VerifyFull));
    }

    #[test]
    fn config_without_allow_remote_loads_as_local_only() {
        let dir = temp_config_dir("legacy");
        fs::create_dir_all(&dir).unwrap();
        fs::write(
            dir.join(CONFIG_FILE),
            br#"{"host":"127.0.0.1","port":5432,"database":"ledger","user":"ledger_runtime"}"#,
        )
        .unwrap();
        assert_eq!(load(&dir).unwrap(), ConnectionSettingsInput::default());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn connection_failure_detail_is_fixed_text() {
        let failure = connection_failure(&sqlx::Error::PoolTimedOut);
        assert_eq!(failure.kind, CommandErrorKind::DbUnavailable);
        assert_eq!(failure.message, "connection timed out");
    }

    #[test]
    fn default_connection_uses_the_runtime_role_on_loopback() {
        let defaults = ConnectionSettingsInput::default();
        assert_eq!(
            (
                defaults.host.as_str(),
                defaults.port,
                defaults.database.as_str(),
                defaults.user.as_str()
            ),
            ("127.0.0.1", 5432, "ledger", "ledger_runtime")
        );
        assert!(!defaults.allow_remote);
    }
}
