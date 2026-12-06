use std::{
    cell::RefCell,
    fs,
    path::{Path, PathBuf},
};

use adapter_secrets::{ExposeSecret, SecretString};
use ledger_app::{DatabaseClass, LlmBillingTier};

use super::{
    dto::{
        AiSettingsDto, DatabaseClassDto, LlmBillingTierDto, PrivacyBlockReasonDto,
        SaveAiSettingsInput,
    },
    settings::{
        AiSettingsFile, ApiKeyStore, DEFAULT_FAST_MODEL, DEFAULT_MODEL, apply_ai_settings,
        delete_api_key, load,
    },
    *,
};
use crate::error::{CommandError, CommandErrorKind};

const MADE_UP_KEY: &str = "made-up-key-7f3a";

fn temp_config_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("zenith-ai-{name}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
}

#[derive(Default)]
struct FakeKeys {
    key: RefCell<Option<String>>,
    fail_write: bool,
}

impl ApiKeyStore for FakeKeys {
    fn read_api_key(&self) -> Result<Option<SecretString>, CommandError> {
        Ok(self.key.borrow().clone().map(SecretString::from))
    }

    fn write_api_key(&self, key: &SecretString) -> Result<(), CommandError> {
        if self.fail_write {
            return Err(CommandError::new(
                CommandErrorKind::Credential,
                "credential store failed",
            ));
        }
        *self.key.borrow_mut() = Some(key.expose_secret().to_owned());
        Ok(())
    }

    fn delete_api_key(&self) -> Result<(), CommandError> {
        *self.key.borrow_mut() = None;
        Ok(())
    }
}

fn input() -> SaveAiSettingsInput {
    SaveAiSettingsInput::default()
}

fn assert_no_key(text: &str) {
    assert!(!text.contains(MADE_UP_KEY), "{text}");
}

#[test]
fn the_database_class_is_demo_only_when_demo_is_on_and_the_database_is_verified() {
    assert_eq!(database_class(false, true), DatabaseClass::Real);
    assert_eq!(database_class(false, false), DatabaseClass::Real);
    assert_eq!(database_class(true, false), DatabaseClass::Real);
    assert_eq!(database_class(true, true), DatabaseClass::Demo);
}

#[test]
fn missing_settings_load_the_free_tier_and_default_models() {
    let dir = temp_config_dir("defaults");
    let settings = load(&dir).unwrap();
    assert_eq!(settings.model, DEFAULT_MODEL);
    assert_eq!(settings.fast_model, DEFAULT_FAST_MODEL);
    assert_eq!(DEFAULT_MODEL, "gemini-4-hydrogen");
    assert_eq!(DEFAULT_FAST_MODEL, "gemini-3.5-flash-lite");
    assert_eq!(settings.billing_tier, LlmBillingTier::Free);
    assert!(!settings.rpm_saver);
}

#[test]
fn a_damaged_settings_file_is_rejected() {
    let dir = temp_config_dir("damaged");
    fs::write(dir.join("ai.json"), b"{not json").unwrap();
    assert_eq!(
        load(&dir).unwrap_err().kind,
        CommandErrorKind::InvalidSettings
    );
}

#[test]
fn the_real_database_on_the_free_tier_is_blocked_with_a_reason() {
    let free = AiSettingsFile::default();
    let blocked = AiSettingsDto::new(&free, true, DatabaseClass::Real);
    assert!(!blocked.allowed_on_active_db);
    assert_eq!(
        blocked.privacy_block_reason,
        Some(PrivacyBlockReasonDto::FreeTierOnRealDatabase)
    );
    assert_eq!(blocked.database_class, DatabaseClassDto::Real);
    assert_eq!(blocked.billing_tier, LlmBillingTierDto::Free);

    let demo = AiSettingsDto::new(&free, true, DatabaseClass::Demo);
    assert!(demo.allowed_on_active_db);
    assert_eq!(demo.privacy_block_reason, None);

    let paid = AiSettingsFile {
        billing_tier: LlmBillingTier::Paid,
        ..AiSettingsFile::default()
    };
    let real_paid = AiSettingsDto::new(&paid, true, DatabaseClass::Real);
    assert!(real_paid.allowed_on_active_db);
    assert_eq!(real_paid.privacy_block_reason, None);
    assert_eq!(real_paid.provider, "gemini");
}

#[test]
fn the_settings_dto_names_the_default_models_for_a_reset() {
    let custom = AiSettingsFile {
        model: "made-up-model".to_owned(),
        fast_model: "made-up-fast-model".to_owned(),
        ..AiSettingsFile::default()
    };
    let dto = AiSettingsDto::new(&custom, false, DatabaseClass::Demo);
    assert_eq!(dto.model, "made-up-model");
    assert_eq!(dto.default_model, DEFAULT_MODEL);
    assert_eq!(dto.default_fast_model, DEFAULT_FAST_MODEL);
}

#[test]
fn moving_to_paid_without_confirmation_is_rejected_and_nothing_changes() {
    let dir = temp_config_dir("paid-unconfirmed");
    let keys = FakeKeys::default();
    for confirmed in [None, Some(false)] {
        let error = apply_ai_settings(
            &dir,
            &keys,
            SaveAiSettingsInput {
                billing_tier: Some(LlmBillingTierDto::Paid),
                paid_tier_confirmed: confirmed,
                ..input()
            },
        )
        .unwrap_err();
        assert_eq!(error.kind, CommandErrorKind::InvalidSettings);
        assert_eq!(load(&dir).unwrap().billing_tier, LlmBillingTier::Free);
        assert!(!dir.join("ai.json").exists());
    }
}

#[test]
fn moving_to_paid_with_confirmation_and_back_to_free_is_saved() {
    let dir = temp_config_dir("paid-confirmed");
    let keys = FakeKeys::default();
    let paid = apply_ai_settings(
        &dir,
        &keys,
        SaveAiSettingsInput {
            billing_tier: Some(LlmBillingTierDto::Paid),
            paid_tier_confirmed: Some(true),
            ..input()
        },
    )
    .unwrap();
    assert_eq!(paid.billing_tier, LlmBillingTier::Paid);
    assert_eq!(load(&dir).unwrap().billing_tier, LlmBillingTier::Paid);

    let still_paid = apply_ai_settings(
        &dir,
        &keys,
        SaveAiSettingsInput {
            billing_tier: Some(LlmBillingTierDto::Paid),
            ..input()
        },
    )
    .unwrap();
    assert_eq!(still_paid.billing_tier, LlmBillingTier::Paid);

    let free = apply_ai_settings(
        &dir,
        &keys,
        SaveAiSettingsInput {
            billing_tier: Some(LlmBillingTierDto::Free),
            ..input()
        },
    )
    .unwrap();
    assert_eq!(free.billing_tier, LlmBillingTier::Free);
}

#[test]
fn a_partial_update_keeps_the_other_settings() {
    let dir = temp_config_dir("partial");
    let keys = FakeKeys::default();
    apply_ai_settings(
        &dir,
        &keys,
        SaveAiSettingsInput {
            rpm_saver: Some(true),
            ..input()
        },
    )
    .unwrap();
    let saved = apply_ai_settings(
        &dir,
        &keys,
        SaveAiSettingsInput {
            model: Some("gemini-x.y_z-1".into()),
            ..input()
        },
    )
    .unwrap();
    assert!(saved.rpm_saver);
    assert_eq!(saved.model, "gemini-x.y_z-1");
    assert_eq!(saved.fast_model, DEFAULT_FAST_MODEL);
    assert_eq!(load(&dir).unwrap(), saved);
}

#[test]
fn model_names_outside_the_safe_alphabet_are_rejected() {
    let dir = temp_config_dir("models");
    let keys = FakeKeys::default();
    let too_long = "a".repeat(129);
    for bad in [
        "",
        " ",
        "../models",
        "a b",
        "a/b",
        "a?key=1",
        too_long.as_str(),
    ] {
        for field in [0, 1] {
            let mut change = input();
            if field == 0 {
                change.model = Some(bad.to_owned());
            } else {
                change.fast_model = Some(bad.to_owned());
            }
            let error = apply_ai_settings(&dir, &keys, change).unwrap_err();
            assert_eq!(error.kind, CommandErrorKind::InvalidSettings, "{bad}");
        }
    }
    let longest = "a".repeat(128);
    let saved = apply_ai_settings(
        &dir,
        &keys,
        SaveAiSettingsInput {
            model: Some(longest.clone()),
            ..input()
        },
    )
    .unwrap();
    assert_eq!(saved.model, longest);
}

#[test]
fn model_names_must_start_with_an_alphanumeric_character() {
    let dir = temp_config_dir("model-prefix");
    let keys = FakeKeys::default();
    for bad in [".", "..", "_bad", "-bad"] {
        for field in [0, 1] {
            let mut change = input();
            if field == 0 {
                change.model = Some(bad.to_owned());
            } else {
                change.fast_model = Some(bad.to_owned());
            }
            let error = apply_ai_settings(&dir, &keys, change).unwrap_err();
            assert_eq!(error.kind, CommandErrorKind::InvalidSettings, "{bad}");
        }
    }
}

#[test]
fn the_api_key_is_written_to_the_credential_store_only() {
    let dir = temp_config_dir("key");
    let keys = FakeKeys::default();
    let saved = apply_ai_settings(
        &dir,
        &keys,
        SaveAiSettingsInput {
            api_key: Some(MADE_UP_KEY.into()),
            ..input()
        },
    )
    .unwrap();
    assert_eq!(keys.key.borrow().as_deref(), Some(MADE_UP_KEY));
    let file = fs::read_to_string(dir.join("ai.json")).unwrap();
    assert_no_key(&file);
    let dto = AiSettingsDto::new(&saved, true, DatabaseClass::Demo);
    assert!(dto.has_api_key);
    assert_no_key(&serde_json::to_string(&dto).unwrap());
}

#[test]
fn a_blank_api_key_keeps_the_saved_key() {
    let dir = temp_config_dir("blank-key");
    let keys = FakeKeys::default();
    *keys.key.borrow_mut() = Some(MADE_UP_KEY.into());
    for blank in ["", "   "] {
        apply_ai_settings(
            &dir,
            &keys,
            SaveAiSettingsInput {
                api_key: Some(blank.into()),
                ..input()
            },
        )
        .unwrap();
        assert_eq!(keys.key.borrow().as_deref(), Some(MADE_UP_KEY));
    }
}

#[test]
fn a_failed_key_write_leaves_the_settings_file_untouched() {
    let dir = temp_config_dir("key-fails");
    let keys = FakeKeys {
        fail_write: true,
        ..FakeKeys::default()
    };
    let error = apply_ai_settings(
        &dir,
        &keys,
        SaveAiSettingsInput {
            api_key: Some(MADE_UP_KEY.into()),
            rpm_saver: Some(true),
            ..input()
        },
    )
    .unwrap_err();
    assert_eq!(error.kind, CommandErrorKind::Credential);
    assert_no_key(&error.message);
    assert!(!dir.join("ai.json").exists());
}

#[test]
fn a_failed_settings_write_restores_the_previous_key() {
    let dir = temp_config_dir("file-fails");
    let blocker = dir.join("not-a-dir");
    fs::write(&blocker, b"x").unwrap();
    let keys = FakeKeys::default();
    *keys.key.borrow_mut() = Some("previous-made-up".into());
    let error = apply_ai_settings(
        &blocker,
        &keys,
        SaveAiSettingsInput {
            api_key: Some(MADE_UP_KEY.into()),
            ..input()
        },
    )
    .unwrap_err();
    assert_no_key(&error.message);
    assert_eq!(keys.key.borrow().as_deref(), Some("previous-made-up"));
}

#[test]
fn deleting_the_api_key_clears_it() {
    let keys = FakeKeys::default();
    *keys.key.borrow_mut() = Some(MADE_UP_KEY.into());
    delete_api_key(&keys).unwrap();
    assert!(keys.read_api_key().unwrap().is_none());
}

#[test]
fn the_free_tier_needs_an_explicit_personal_data_confirmation() {
    for confirmed in [None, Some(false)] {
        let error = require_demo_data_confirmation(LlmBillingTier::Free, confirmed).unwrap_err();
        assert_eq!(error.kind, CommandErrorKind::InvalidSettings);
    }
    assert!(require_demo_data_confirmation(LlmBillingTier::Free, Some(true)).is_ok());
    for confirmed in [None, Some(false), Some(true)] {
        assert!(require_demo_data_confirmation(LlmBillingTier::Paid, confirmed).is_ok());
    }
}

#[test]
fn the_mcp_path_is_hidden_in_debug_builds_and_when_the_sidecar_is_missing() {
    let dir = temp_config_dir("sidecar");
    assert_eq!(mcp_executable(Some(&dir), true), None);
    assert_eq!(mcp_executable(Some(&dir), false), None);
    assert_eq!(mcp_executable(None, false), None);
    let sidecar = dir.join(MCP_EXECUTABLE);
    fs::write(&sidecar, b"made-up").unwrap();
    assert_eq!(mcp_executable(Some(&dir), true), None);
    assert_eq!(
        mcp_executable(Some(&dir), false),
        Some(sidecar.display().to_string())
    );
}

fn assert_dir_has_only(dir: &Path, names: &[&str]) {
    let mut found: Vec<String> = fs::read_dir(dir)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    found.sort();
    assert_eq!(found, names);
}

#[test]
fn saving_leaves_only_the_settings_file() {
    let dir = temp_config_dir("atomic");
    apply_ai_settings(
        &dir,
        &FakeKeys::default(),
        SaveAiSettingsInput {
            rpm_saver: Some(true),
            ..input()
        },
    )
    .unwrap();
    assert_dir_has_only(&dir, &["ai.json"]);
}
