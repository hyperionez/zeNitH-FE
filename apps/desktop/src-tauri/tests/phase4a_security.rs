use std::{fs, path::PathBuf};

use serde_json::Value;

fn manifest_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
}

fn read_text(path: PathBuf) -> String {
    fs::read_to_string(&path)
        .unwrap_or_else(|error| panic!("failed to read {}: {error}", path.display()))
}

fn read_json(path: PathBuf) -> Value {
    let text = read_text(path);
    serde_json::from_str(&text).unwrap_or_else(|error| panic!("invalid json: {error}"))
}

#[test]
fn tauri_csp_remains_strict_without_external_connect_or_unsafe_directives() {
    let config = read_json(manifest_dir().join("tauri.conf.json"));
    let csp = config
        .pointer("/app/security/csp")
        .and_then(Value::as_object)
        .unwrap_or_else(|| panic!("csp object missing"));

    assert_eq!(
        csp.get("default-src").and_then(Value::as_str),
        Some("'self'")
    );
    assert_eq!(
        csp.get("connect-src").and_then(Value::as_str),
        Some("ipc: http://ipc.localhost")
    );
    assert_eq!(csp.get("base-uri").and_then(Value::as_str), Some("'none'"));
    assert_eq!(
        csp.get("form-action").and_then(Value::as_str),
        Some("'none'")
    );
    assert_eq!(
        csp.get("object-src").and_then(Value::as_str),
        Some("'none'")
    );

    let serialized = serde_json::to_string(csp).unwrap_or_else(|error| panic!("{error}"));
    for forbidden in ["unsafe-inline", "unsafe-eval", "googleapis", "https:", "*"] {
        assert!(
            !serialized.contains(forbidden),
            "forbidden csp token {forbidden}: {serialized}"
        );
    }
}

#[test]
fn capabilities_never_expose_fs_dialog_shell_or_http_to_javascript() {
    let capability = read_json(manifest_dir().join("capabilities").join("default.json"));
    let permissions = capability
        .get("permissions")
        .and_then(Value::as_array)
        .unwrap_or_else(|| panic!("permissions missing"));

    assert_eq!(permissions.len(), 1);
    assert_eq!(permissions[0].as_str(), Some("core:default"));
}

#[test]
fn cargo_lock_pins_all_backend_crates_to_git_tag_without_local_paths() {
    let lock = read_text(manifest_dir().join("Cargo.lock"));
    for package in [
        "ledger-core",
        "ledger-hash",
        "ledger-app",
        "adapter-postgres",
        "adapter-secrets",
        "adapter-gemini",
        "adapter-prices",
        "adapter-news",
        "adapter-exchanges",
        "adapter-hyperevm",
        "analytics",
        "backup",
        "ledger-import",
    ] {
        let needle = format!("name = \"{package}\"");
        let start = lock
            .find(&needle)
            .unwrap_or_else(|| panic!("package {package} missing from Cargo.lock"));
        let block = &lock[start..lock.len().min(start + 260)];
        assert!(
            block.contains(
                "git+https://github.com/hyperionez/zeNitH-BE?tag=v0.13.0#7ba7fcaac22130a7321953036dc2f8488ee57741"
            ),
            "package {package} is not pinned to git tag v0.13.0 (7ba7fcaac22130a7321953036dc2f8488ee57741): {block}"
        );
    }
    assert!(!lock.contains("portofolio-be"));
}

#[test]
fn ipc_bindings_enforce_write_only_secrets_rust_owned_paths_and_server_side_database_class() {
    let bindings = read_text(manifest_dir().join("..").join("src").join("bindings.ts"));

    let section = |declaration: &str| -> &str {
        let start = bindings
            .find(declaration)
            .unwrap_or_else(|| panic!("{declaration} missing from bindings.ts"));
        let tail = &bindings[start..];
        let end = tail
            .find("}")
            .unwrap_or_else(|| panic!("closing brace missing for {declaration}"));
        &tail[..=end]
    };

    let has_field = |block: &str, name: &str| -> bool {
        block.lines().any(|line| {
            line.trim()
                .split(':')
                .next()
                .map(|field| field.trim().trim_end_matches('?'))
                == Some(name)
        })
    };

    let ai_settings = section("export type AiSettingsDto_Serialize =");
    assert!(!has_field(ai_settings, "api_key"));
    assert!(has_field(ai_settings, "has_api_key"));

    let ask_input = section("export type AskAssistantInput_Deserialize =");
    assert!(!has_field(ask_input, "database_class"));
    assert!(!has_field(ask_input, "billing_tier"));
    assert!(!has_field(ask_input, "api_key"));

    let csv_input = section("export type ImportCsvInput_Deserialize =");
    assert!(!has_field(csv_input, "path"));
    assert!(has_field(csv_input, "not_personal_data_confirmed"));

    let screenshot_input = section("export type ImportScreenshotInput_Deserialize =");
    assert!(!has_field(screenshot_input, "path"));
    assert!(has_field(screenshot_input, "not_personal_data_confirmed"));

    let update_draft = section("export type UpdateProposalDraftInput_Deserialize =");
    assert!(!has_field(update_draft, "source"));
    assert!(!has_field(update_draft, "status"));

    let mcp_info = section("export type McpLaunchInfoDto_Serialize =");
    for secret in ["password", "token", "api_key", "secret"] {
        assert!(!has_field(mcp_info, secret));
    }
}

#[test]
fn sidecar_build_script_uses_exec_file_with_locked_git_tag() {
    let script = read_text(
        manifest_dir()
            .join("..")
            .join("scripts")
            .join("build-sidecar.js"),
    );
    assert!(script.contains("execFileSync"));
    assert!(!script.contains("execSync("));
    assert!(script.contains("\"--locked\""));
    assert!(script.contains("\"--tag\""));
}
