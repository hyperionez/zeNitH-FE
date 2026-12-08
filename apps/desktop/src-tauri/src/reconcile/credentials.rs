use std::{fs, io::ErrorKind, path::Path};

use adapter_exchanges::BybitCredentials;
use adapter_secrets::{CredentialStore, ExposeSecret, SecretString};
use chrono::{DateTime, Duration, Utc};
use ledger_app::{ExchangeApiKeyInfo, KEY_EXPIRES_SOON_DAYS};
use serde::{Deserialize, Serialize};

use super::dto::ExchangeKeyInfoDto;
use crate::{
    dto::timestamp_text,
    error::{CommandError, CommandErrorKind},
    settings::write_config_file,
};

pub const EXCHANGE_FILE: &str = "exchange.json";
pub const BYBIT_KEY_ACCOUNT: &str = "bybit-api-key";
pub const BYBIT_SECRET_ACCOUNT: &str = "bybit-api-secret";
pub const MAX_BYBIT_CREDENTIAL_CHARS: usize = 128;

pub trait BybitCredentialsStore: Send + Sync {
    fn read_bybit(&self) -> Result<Option<BybitCredentials>, CommandError>;
    fn write_bybit(&self, credentials: &BybitCredentials) -> Result<(), CommandError>;
    fn delete_bybit(&self) -> Result<(), CommandError>;
}

fn filled(secret: Option<SecretString>) -> Option<SecretString> {
    secret.filter(|value| !value.expose_secret().trim().is_empty())
}

impl BybitCredentialsStore for CredentialStore {
    fn read_bybit(&self) -> Result<Option<BybitCredentials>, CommandError> {
        let api_key = filled(self.read(BYBIT_KEY_ACCOUNT)?);
        let api_secret = filled(self.read(BYBIT_SECRET_ACCOUNT)?);
        Ok(api_key
            .zip(api_secret)
            .map(|(api_key, api_secret)| BybitCredentials {
                api_key,
                api_secret,
            }))
    }

    fn write_bybit(&self, credentials: &BybitCredentials) -> Result<(), CommandError> {
        let previous_key = self.read(BYBIT_KEY_ACCOUNT)?;
        self.write(BYBIT_KEY_ACCOUNT, &credentials.api_key)?;
        if let Err(error) = self.write(BYBIT_SECRET_ACCOUNT, &credentials.api_secret) {
            match previous_key {
                Some(previous) => self.write(BYBIT_KEY_ACCOUNT, &previous)?,
                None => self.delete(BYBIT_KEY_ACCOUNT)?,
            }
            return Err(error.into());
        }
        Ok(())
    }

    fn delete_bybit(&self) -> Result<(), CommandError> {
        self.delete(BYBIT_SECRET_ACCOUNT)?;
        self.delete(BYBIT_KEY_ACCOUNT)?;
        Ok(())
    }
}

fn invalid_settings(message: &str) -> CommandError {
    CommandError::new(CommandErrorKind::InvalidSettings, message)
}

fn credential_part(value: &str, message: &str) -> Result<SecretString, CommandError> {
    let trimmed = value.trim();
    let valid = !trimmed.is_empty()
        && trimmed.chars().count() <= MAX_BYBIT_CREDENTIAL_CHARS
        && trimmed
            .chars()
            .all(|character| character.is_ascii_graphic());
    if valid {
        Ok(SecretString::from(trimmed.to_owned()))
    } else {
        Err(invalid_settings(message))
    }
}

pub fn parse_credentials(
    api_key: &SecretString,
    api_secret: &SecretString,
) -> Result<BybitCredentials, CommandError> {
    Ok(BybitCredentials {
        api_key: credential_part(api_key.expose_secret(), "API key format is not valid")?,
        api_secret: credential_part(api_secret.expose_secret(), "API secret format is not valid")?,
    })
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct KeyMetadata {
    pub read_only: bool,
    pub is_unified_account: bool,
    pub expires_at: Option<DateTime<Utc>>,
    pub has_ip_restriction: bool,
    pub verified_at: DateTime<Utc>,
}

impl KeyMetadata {
    pub fn verified(info: &ExchangeApiKeyInfo, verified_at: DateTime<Utc>) -> Self {
        Self {
            read_only: info.read_only,
            is_unified_account: info.is_unified_account,
            expires_at: info.expires_at,
            has_ip_restriction: info.has_ip_restriction,
            verified_at,
        }
    }

    pub fn expires_soon(&self, now: DateTime<Utc>) -> bool {
        self.expires_at.is_some_and(|expires_at| {
            now.checked_add_signed(Duration::days(KEY_EXPIRES_SOON_DAYS))
                .is_none_or(|limit| expires_at <= limit)
        })
    }

    pub fn dto(&self, now: DateTime<Utc>) -> ExchangeKeyInfoDto {
        ExchangeKeyInfoDto {
            read_only: self.read_only,
            is_unified_account: self.is_unified_account,
            expires_at: self.expires_at.map(timestamp_text),
            expires_soon: self.expires_soon(now),
            has_ip_restriction: self.has_ip_restriction,
            verified_at: timestamp_text(self.verified_at),
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct ExchangeFile {
    pub bybit: Option<KeyMetadata>,
    pub last_sync_at: Option<DateTime<Utc>>,
}

pub fn load(config_dir: &Path) -> Result<ExchangeFile, CommandError> {
    match fs::read(config_dir.join(EXCHANGE_FILE)) {
        Ok(bytes) => serde_json::from_slice(&bytes)
            .map_err(|_| invalid_settings("exchange settings file is not valid")),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(ExchangeFile::default()),
        Err(_) => Err(CommandError::new(
            CommandErrorKind::Internal,
            "exchange settings file cannot be read",
        )),
    }
}

pub fn save(config_dir: &Path, file: &ExchangeFile) -> Result<(), CommandError> {
    let bytes = serde_json::to_vec_pretty(file).map_err(|_| {
        CommandError::new(
            CommandErrorKind::Internal,
            "exchange settings cannot be encoded",
        )
    })?;
    write_config_file(config_dir, EXCHANGE_FILE, &bytes)
}

pub fn store_verified_key(
    config_dir: &Path,
    keys: &impl BybitCredentialsStore,
    credentials: &BybitCredentials,
    metadata: KeyMetadata,
) -> Result<(), CommandError> {
    let current = load(config_dir).unwrap_or_default();
    let previous = keys.read_bybit()?;
    keys.write_bybit(credentials)?;
    let next = ExchangeFile {
        bybit: Some(metadata),
        ..current
    };
    if let Err(error) = save(config_dir, &next) {
        match previous {
            Some(previous) => keys.write_bybit(&previous)?,
            None => keys.delete_bybit()?,
        }
        return Err(error);
    }
    Ok(())
}

pub fn forget_key(
    config_dir: &Path,
    keys: &impl BybitCredentialsStore,
) -> Result<(), CommandError> {
    keys.delete_bybit()?;
    let current = load(config_dir).unwrap_or_default();
    save(
        config_dir,
        &ExchangeFile {
            bybit: None,
            ..current
        },
    )
}

pub fn record_sync(config_dir: &Path, synced_at: DateTime<Utc>) -> Result<(), CommandError> {
    let current = load(config_dir).unwrap_or_default();
    save(
        config_dir,
        &ExchangeFile {
            last_sync_at: Some(synced_at),
            ..current
        },
    )
}
