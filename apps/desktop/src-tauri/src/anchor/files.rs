use std::{
    fs::{self, File},
    io::{ErrorKind, Read},
    path::{Path, PathBuf},
};

use adapter_secrets::{ExposeSecret, SecretString};
use serde::{Deserialize, Serialize};

use super::dto::SignerKeyState;
use crate::{
    error::{CommandError, CommandErrorKind},
    settings::write_config_file,
};

pub const LOCAL_SETTINGS_FILE: &str = "anchor.json";
pub const SIGNER_KEY_NAME: &str = "DEPLOYER_PRIVATE_KEY";
pub const MAX_LOCAL_FILE_BYTES: u64 = 64 * 1024;

pub const KEY_FILE_NOT_SET: &str = "signer key file is not set";
pub const KEY_FILE_UNREADABLE: &str = "signer key file cannot be read";
pub const KEY_MISSING: &str = "DEPLOYER_PRIVATE_KEY is missing in the key file";
pub const DEPLOYMENT_INVALID: &str = "deployment file is not valid";

const EXPORT_PREFIX: &str = "export ";

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
struct LocalAnchorSettings {
    env_file: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Deployment {
    pub chain_id: u64,
    pub address: String,
}

#[derive(Deserialize)]
struct DeploymentFile {
    chain_id: u64,
    address: String,
}

fn anchor_error(message: &str) -> CommandError {
    CommandError::new(CommandErrorKind::Anchor, message)
}

pub fn load_env_file(config_dir: &Path) -> Result<Option<PathBuf>, CommandError> {
    let path = config_dir.join(LOCAL_SETTINGS_FILE);
    let bytes = match read_limited(&path) {
        Ok(text) => text,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
        Err(_) => {
            return Err(CommandError::new(
                CommandErrorKind::Internal,
                "config file cannot be read",
            ));
        }
    };
    let settings: LocalAnchorSettings = serde_json::from_str(&bytes).map_err(|_| {
        CommandError::new(
            CommandErrorKind::InvalidSettings,
            "config file is not valid",
        )
    })?;
    Ok(settings.env_file.map(PathBuf::from))
}

pub fn save_env_file(config_dir: &Path, env_file: &Path) -> Result<(), CommandError> {
    let text = env_file
        .to_str()
        .filter(|_| env_file.is_absolute() && is_regular_file(env_file))
        .ok_or_else(|| anchor_error(KEY_FILE_UNREADABLE))?;
    let settings = LocalAnchorSettings {
        env_file: Some(text.to_owned()),
    };
    let bytes = serde_json::to_vec_pretty(&settings)
        .map_err(|_| CommandError::new(CommandErrorKind::Internal, "config cannot be encoded"))?;
    write_config_file(config_dir, LOCAL_SETTINGS_FILE, &bytes)
}

fn is_regular_file(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|metadata| {
        let file_type = metadata.file_type();
        !file_type.is_symlink() && file_type.is_file()
    })
}

fn invalid_file(message: &'static str) -> std::io::Error {
    std::io::Error::new(ErrorKind::InvalidData, message)
}

pub fn read_limited(path: &Path) -> std::io::Result<String> {
    fs::symlink_metadata(path)?;
    if !is_regular_file(path) {
        return Err(invalid_file("not a regular file"));
    }
    let file = File::open(path)?;
    let metadata = file.metadata()?;
    if !metadata.is_file() || metadata.len() > MAX_LOCAL_FILE_BYTES {
        return Err(invalid_file("file is too large or not regular"));
    }
    let mut bytes = Vec::new();
    file.take(MAX_LOCAL_FILE_BYTES + 1)
        .read_to_end(&mut bytes)?;
    if u64::try_from(bytes.len()).map_or(true, |length| length > MAX_LOCAL_FILE_BYTES) {
        return Err(invalid_file("file is too large"));
    }
    String::from_utf8(bytes).map_err(|_| invalid_file("file is not text"))
}

pub fn signer_key_from_env(text: &SecretString) -> Option<SecretString> {
    text.expose_secret().lines().find_map(|line| {
        let line = line.trim();
        let line = line
            .strip_prefix(EXPORT_PREFIX)
            .unwrap_or(line)
            .trim_start();
        let (name, value) = line.split_once('=')?;
        if name.trim() != SIGNER_KEY_NAME {
            return None;
        }
        let value = unquoted(value.trim());
        (!value.is_empty()).then(|| SecretString::from(value.to_owned()))
    })
}

fn unquoted(value: &str) -> &str {
    for quote in ['"', '\''] {
        if let Some(inner) = value
            .strip_prefix(quote)
            .and_then(|rest| rest.split_once(quote).map(|(inner, _)| inner))
        {
            return inner.trim();
        }
    }
    value
        .split('#')
        .next()
        .unwrap_or_default()
        .split_whitespace()
        .next()
        .unwrap_or_default()
}

pub fn read_signer_key(env_file: Option<&Path>) -> Result<SecretString, SignerKeyState> {
    let env_file = env_file.ok_or(SignerKeyState::NotSet)?;
    let text = SecretString::from(read_limited(env_file).map_err(|_| SignerKeyState::Unreadable)?);
    signer_key_from_env(&text).ok_or(SignerKeyState::Missing)
}

pub fn signer_key_error(state: SignerKeyState) -> CommandError {
    match state {
        SignerKeyState::NotSet => anchor_error(KEY_FILE_NOT_SET),
        SignerKeyState::Unreadable => anchor_error(KEY_FILE_UNREADABLE),
        SignerKeyState::Missing => anchor_error(KEY_MISSING),
        SignerKeyState::Invalid | SignerKeyState::Found => crate::error::anchor_failure(
            ledger_app::AnchorFailureKind::Chain(ledger_app::ChainErrorKind::MissingSigner),
        ),
    }
}

pub fn parse_deployment(text: &str) -> Result<Deployment, CommandError> {
    let file: DeploymentFile =
        serde_json::from_str(text).map_err(|_| anchor_error(DEPLOYMENT_INVALID))?;
    let address: ledger_app::ContractAddress = file
        .address
        .parse()
        .map_err(|_| anchor_error(DEPLOYMENT_INVALID))?;
    if file.chain_id == 0 || i64::try_from(file.chain_id).is_err() {
        return Err(anchor_error(DEPLOYMENT_INVALID));
    }
    Ok(Deployment {
        chain_id: file.chain_id,
        address: address.to_string(),
    })
}

pub fn read_deployment(path: &Path) -> Result<Deployment, CommandError> {
    let text = read_limited(path).map_err(|_| anchor_error(DEPLOYMENT_INVALID))?;
    parse_deployment(&text)
}
