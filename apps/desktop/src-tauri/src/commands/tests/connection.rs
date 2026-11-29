use super::*;

#[test]
fn changed_target_without_password_is_rejected_without_reading_the_credential() {
    let stored = target("10.0.0.5");
    for (name, changed) in [
        ("host", target("10.0.0.6")),
        (
            "port",
            ConnectionSettingsInput {
                port: 6544,
                ..stored.clone()
            },
        ),
        (
            "user",
            ConnectionSettingsInput {
                user: "other".into(),
                ..stored.clone()
            },
        ),
        (
            "database",
            ConnectionSettingsInput {
                database: "other".into(),
                ..stored.clone()
            },
        ),
    ] {
        for password in [None, Some(SecretString::from(String::new()))] {
            let dir = config_dir_with(name, Some(&stored));
            let credentials = FakeCredentials::default();
            let error =
                apply_connection_settings(&dir, &credentials, &changed, password).unwrap_err();
            assert_eq!(error.kind, CommandErrorKind::InvalidSettings);
            assert_eq!(
                error.message,
                "password required when connection target changes"
            );
            assert_eq!(credentials.reads.get(), 0);
            assert_eq!(credentials.writes.get(), 0);
            assert_eq!(settings::saved(&dir), Some(stored.clone()));
            let _ = std::fs::remove_dir_all(&dir);
        }
    }
}

#[test]
fn missing_or_unreadable_config_counts_as_a_changed_target() {
    let dir = config_dir_with("missing", None);
    let credentials = FakeCredentials::default();
    let error =
        apply_connection_settings(&dir, &credentials, &target("10.0.0.5"), None).unwrap_err();
    assert_eq!(error.kind, CommandErrorKind::InvalidSettings);
    assert!(!dir.exists());

    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("config.json"), b"{").unwrap();
    let error =
        apply_connection_settings(&dir, &credentials, &target("10.0.0.5"), None).unwrap_err();
    assert_eq!(error.kind, CommandErrorKind::InvalidSettings);
    assert_eq!(credentials.reads.get(), 0);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn same_target_without_password_keeps_the_stored_credential() {
    let stored = target("10.0.0.5");
    let dir = config_dir_with("same", Some(&stored));
    let credentials = FakeCredentials::default();
    apply_connection_settings(&dir, &credentials, &stored, None).unwrap();
    assert_eq!(credentials.reads.get(), 0);
    assert_eq!(credentials.writes.get(), 0);
    assert_eq!(settings::saved(&dir), Some(stored));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn changed_target_with_a_new_password_saves_both() {
    let dir = config_dir_with("new-password", Some(&target("10.0.0.5")));
    let credentials = FakeCredentials::default();
    let changed = target("10.0.0.6");
    apply_connection_settings(&dir, &credentials, &changed, Some("made-up-new".into())).unwrap();
    assert_eq!(credentials.stored.borrow().as_deref(), Some("made-up-new"));
    assert_eq!(settings::saved(&dir), Some(changed));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn allow_remote_change_requires_the_password() {
    let stored = ConnectionSettingsInput::default();
    let dir = config_dir_with("allow-remote", Some(&stored));
    let credentials = FakeCredentials::default();
    let changed = ConnectionSettingsInput {
        allow_remote: true,
        ..stored.clone()
    };
    let error = apply_connection_settings(&dir, &credentials, &changed, None).unwrap_err();
    assert_eq!(
        error.message,
        "password required when connection target changes"
    );
    assert_eq!(settings::saved(&dir), Some(stored));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn failed_config_write_restores_the_previous_password() {
    let dir = config_dir_that_cannot_be_written("rollback-restore");
    let credentials = FakeCredentials::holding("made-up-old");
    let error = apply_connection_settings(
        &dir,
        &credentials,
        &target("10.0.0.6"),
        Some("made-up-new".into()),
    )
    .unwrap_err();
    assert_eq!(error.kind, CommandErrorKind::Internal);
    assert_eq!(credentials.writes.get(), 2);
    assert_eq!(credentials.stored.borrow().as_deref(), Some("made-up-old"));
    assert_config_untouched(&dir);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn failed_config_write_deletes_a_password_that_did_not_exist() {
    let dir = config_dir_that_cannot_be_written("rollback-delete");
    let credentials = FakeCredentials::default();
    let error = apply_connection_settings(
        &dir,
        &credentials,
        &target("10.0.0.6"),
        Some("made-up-new".into()),
    )
    .unwrap_err();
    assert_eq!(error.kind, CommandErrorKind::Internal);
    assert_eq!(credentials.writes.get(), 1);
    assert_eq!(*credentials.stored.borrow(), None);
    assert_config_untouched(&dir);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn invalid_settings_are_rejected_before_anything_is_written() {
    let dir = config_dir_with("invalid", None);
    let credentials = FakeCredentials::default();
    let error = apply_connection_settings(
        &dir,
        &credentials,
        &target("evil host"),
        Some("made-up-new".into()),
    )
    .unwrap_err();
    assert_eq!(error.kind, CommandErrorKind::InvalidSettings);
    assert_eq!(credentials.writes.get(), 0);
    assert!(!dir.exists());
}

#[test]
fn verification_over_in_memory_store_reports_ok_then_tampered() {
    block_on(async {
        let store = sample_store().await;
        let ok = verification(&store, at("2026-02-02T00:00:00Z"))
            .await
            .unwrap();
        assert_eq!(ok.status, VerificationStatus::Ok);
        assert_eq!(ok.head_seq, Some(3));

        let mut forged: StoredEvent = store.load_all().await.unwrap().pop().unwrap();
        forged.event.seq = 4;
        store.append_with(move |_| Ok(forged)).await.unwrap();
        let tampered = verification(&store, at("2026-02-02T00:00:00Z"))
            .await
            .unwrap();
        assert_eq!(tampered.status, VerificationStatus::Tampered);
        assert_eq!(tampered.tampered_seq, Some(4));
        assert_eq!(tampered.head_seq, None);
    });
}

#[test]
fn password_never_appears_in_serialized_errors_or_settings() {
    let secret = "made-up-Zq7-distinctive-secret";
    let dir = config_dir_with("secret-leak", Some(&target("10.0.0.5")));
    let credential_failure = apply_connection_settings(
        &dir,
        &FailingCredentials(format!("keyring refused {secret}")),
        &target("10.0.0.6"),
        Some(SecretString::from(secret.to_owned())),
    )
    .unwrap_err();
    assert_eq!(credential_failure.kind, CommandErrorKind::Credential);
    let _ = std::fs::remove_dir_all(&dir);

    let password = FakeCredentials::holding(secret)
        .read_password()
        .unwrap()
        .unwrap();
    settings::connect_options(&target("10.0.0.5"), &password).unwrap();
    let mut errors = vec![credential_failure];
    for failure in [
        sqlx::Error::Configuration(format!("password={secret}").into()),
        sqlx::Error::Io(std::io::Error::other(secret)),
        sqlx::Error::Tls(secret.into()),
        sqlx::Error::Protocol(secret.into()),
    ] {
        let error = settings::connection_failure(&failure);
        assert_eq!(error.kind, CommandErrorKind::DbUnavailable);
        errors.push(error);
    }
    for error in errors {
        let json = serde_json::to_string(&error).unwrap();
        assert!(!json.contains(secret), "{json}");
        assert!(!json.contains("Zq7"), "{json}");
    }

    let dto = ConnectionSettingsDto {
        host: "127.0.0.1".into(),
        port: 5432,
        database: "made_up".into(),
        user: "reader".into(),
        allow_remote: false,
        has_password: true,
    };
    let json = serde_json::to_value(&dto).unwrap();
    let keys: Vec<&str> = json
        .as_object()
        .unwrap()
        .keys()
        .map(String::as_str)
        .collect();
    assert_eq!(
        keys,
        vec![
            "allow_remote",
            "database",
            "has_password",
            "host",
            "port",
            "user"
        ]
    );
}
