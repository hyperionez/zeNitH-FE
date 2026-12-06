use std::{fs, io::ErrorKind, path::Path};

use adapter_gemini::{DEFAULT_GEMINI_FAST_MODEL, DEFAULT_GEMINI_MODEL, MAX_MODEL_NAME_BYTES};
use adapter_secrets::{CredentialStore, ExposeSecret, SecretString};
use ledger_app::LlmBillingTier;
use serde::{Deserialize, Serialize};

use super::dto::{LlmBillingTierDto, SaveAiSettingsInput};
use crate::{
    commands::has_text,
    error::{CommandError, CommandErrorKind},
    settings::write_config_file,
};

pub const AI_FILE: &str = "ai.json";
pub const API_KEY_ACCOUNT: &str = "gemini-api-key";
pub const DEFAULT_MODEL: &str = DEFAULT_GEMINI_MODEL;
pub const DEFAULT_FAST_MODEL: &str = DEFAULT_GEMINI_FAST_MODEL;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct AiSettingsFile {
    pub model: String,
    pub fast_model: String,
    pub billing_tier: LlmBillingTier,
    pub rpm_saver: bool,
}

impl Default for AiSettingsFile {
    fn default() -> Self {
        Self {
            model: DEFAULT_MODEL.to_owned(),
            fast_model: DEFAULT_FAST_MODEL.to_owned(),
            billing_tier: LlmBillingTier::Free,
            rpm_saver: false,
        }
    }
}

pub trait ApiKeyStore {
    fn read_api_key(&self) -> Result<Option<SecretString>, CommandError>;
    fn write_api_key(&self, key: &SecretString) -> Result<(), CommandError>;
    fn delete_api_key(&self) -> Result<(), CommandError>;
}

impl ApiKeyStore for CredentialStore {
    fn read_api_key(&self) -> Result<Option<SecretString>, CommandError> {
        Ok(self.read(API_KEY_ACCOUNT)?.filter(has_text))
    }

    fn write_api_key(&self, key: &SecretString) -> Result<(), CommandError> {
        Ok(self.write(API_KEY_ACCOUNT, key)?)
    }

    fn delete_api_key(&self) -> Result<(), CommandError> {
        Ok(self.delete(API_KEY_ACCOUNT)?)
    }
}

fn invalid_settings(message: &str) -> CommandError {
    CommandError::new(CommandErrorKind::InvalidSettings, message)
}

pub fn load(config_dir: &Path) -> Result<AiSettingsFile, CommandError> {
    match fs::read(config_dir.join(AI_FILE)) {
        Ok(bytes) => serde_json::from_slice(&bytes)
            .map_err(|_| invalid_settings("ai settings file is not valid")),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(AiSettingsFile::default()),
        Err(_) => Err(CommandError::new(
            CommandErrorKind::Internal,
            "ai settings file cannot be read",
        )),
    }
}

fn save(config_dir: &Path, settings: &AiSettingsFile) -> Result<(), CommandError> {
    let bytes = serde_json::to_vec_pretty(settings).map_err(|_| {
        CommandError::new(CommandErrorKind::Internal, "ai settings cannot be encoded")
    })?;
    write_config_file(config_dir, AI_FILE, &bytes)
}

fn model_name(value: String) -> Result<String, CommandError> {
    let valid = value
        .bytes()
        .next()
        .is_some_and(|first| first.is_ascii_alphanumeric())
        && value.len() <= MAX_MODEL_NAME_BYTES
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b'-'));
    if valid {
        Ok(value)
    } else {
        Err(invalid_settings("model name is not valid"))
    }
}

fn billing_tier(
    current: LlmBillingTier,
    wanted: LlmBillingTierDto,
    paid_tier_confirmed: Option<bool>,
) -> Result<LlmBillingTier, CommandError> {
    let wanted = LlmBillingTier::from(wanted);
    if wanted == LlmBillingTier::Paid
        && current != LlmBillingTier::Paid
        && paid_tier_confirmed != Some(true)
    {
        return Err(invalid_settings(
            "paid tier requires confirming that billing is active",
        ));
    }
    Ok(wanted)
}

fn updated(
    current: AiSettingsFile,
    input: &SaveAiSettingsInput,
) -> Result<AiSettingsFile, CommandError> {
    Ok(AiSettingsFile {
        model: input
            .model
            .clone()
            .map(model_name)
            .transpose()?
            .unwrap_or(current.model),
        fast_model: input
            .fast_model
            .clone()
            .map(model_name)
            .transpose()?
            .unwrap_or(current.fast_model),
        billing_tier: input
            .billing_tier
            .map(|wanted| billing_tier(current.billing_tier, wanted, input.paid_tier_confirmed))
            .transpose()?
            .unwrap_or(current.billing_tier),
        rpm_saver: input.rpm_saver.unwrap_or(current.rpm_saver),
    })
}

pub fn apply_ai_settings(
    config_dir: &Path,
    keys: &impl ApiKeyStore,
    input: SaveAiSettingsInput,
) -> Result<AiSettingsFile, CommandError> {
    let current = load(config_dir).unwrap_or_default();
    let next = updated(current, &input)?;
    let key = input
        .api_key
        .map(|key| SecretString::from(key.trim().to_owned()))
        .filter(has_text);
    let Some(key) = key else {
        save(config_dir, &next)?;
        return Ok(next);
    };
    let previous = keys.read_api_key()?;
    keys.write_api_key(&key)?;
    if let Err(error) = save(config_dir, &next) {
        match previous {
            Some(previous) => keys.write_api_key(&previous)?,
            None => keys.delete_api_key()?,
        }
        return Err(error);
    }
    Ok(next)
}

pub fn delete_api_key(keys: &impl ApiKeyStore) -> Result<(), CommandError> {
    keys.delete_api_key()
}

pub fn has_api_key(keys: &impl ApiKeyStore) -> Result<bool, CommandError> {
    Ok(keys
        .read_api_key()?
        .is_some_and(|key| !key.expose_secret().trim().is_empty()))
}
