use adapter_secrets::SecretError;
use ledger_app::AppError;
use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum CommandErrorKind {
    NotConfigured,
    DbUnavailable,
    NotFound,
    InvalidQuery,
    InvalidSettings,
    Tampered,
    Credential,
    Internal,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct CommandError {
    pub kind: CommandErrorKind,
    pub message: String,
}

impl CommandError {
    pub fn new(kind: CommandErrorKind, message: impl Into<String>) -> Self {
        Self {
            kind,
            message: message.into(),
        }
    }
}

impl From<AppError> for CommandError {
    fn from(error: AppError) -> Self {
        use CommandErrorKind as Kind;
        match error {
            AppError::Ledger(_) => {
                Self::new(Kind::Tampered, "stored history violates ledger rules")
            }
            AppError::Hash(_) => Self::new(Kind::Tampered, "stored event cannot be hashed"),
            AppError::Store(_) => Self::new(Kind::DbUnavailable, "database request failed"),
            AppError::Randomness(_) => Self::new(Kind::Internal, "random source failed"),
            AppError::Tampered { seq, .. } => Self::new(
                Kind::Tampered,
                format!("history check failed at event #{seq}"),
            ),
            AppError::InvalidQuery(_) => Self::new(Kind::InvalidQuery, "query is not valid"),
            AppError::NotFound { seq } => {
                Self::new(Kind::NotFound, format!("event #{seq} not found"))
            }
        }
    }
}

impl From<SecretError> for CommandError {
    fn from(error: SecretError) -> Self {
        match error {
            SecretError::Store(_) => {
                Self::new(CommandErrorKind::Credential, "credential store failed")
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use ledger_core::LedgerError;
    use ledger_hash::HashError;

    use super::*;

    #[test]
    fn every_app_error_variant_maps_to_a_kind() {
        let cases = [
            (
                AppError::Ledger(LedgerError::CannotReverseReversal { seq: 4 }),
                CommandErrorKind::Tampered,
            ),
            (
                AppError::Hash(HashError::MissingField {
                    seq: 4,
                    field: "source",
                }),
                CommandErrorKind::Tampered,
            ),
            (
                AppError::Store("password=hunter2".into()),
                CommandErrorKind::DbUnavailable,
            ),
            (
                AppError::Randomness("hunter2".into()),
                CommandErrorKind::Internal,
            ),
            (
                AppError::Tampered {
                    seq: 7,
                    reason: "hunter2".into(),
                },
                CommandErrorKind::Tampered,
            ),
            (
                AppError::InvalidQuery("hunter2".into()),
                CommandErrorKind::InvalidQuery,
            ),
            (AppError::NotFound { seq: 9 }, CommandErrorKind::NotFound),
        ];
        for (error, expected) in cases {
            let mapped = CommandError::from(error);
            assert_eq!(mapped.kind, expected);
            assert!(!mapped.message.contains("hunter2"));
        }
    }

    #[test]
    fn seq_is_kept_in_tampered_and_not_found_messages() {
        let tampered = CommandError::from(AppError::Tampered {
            seq: 7,
            reason: "x".into(),
        });
        assert_eq!(tampered.message, "history check failed at event #7");
        assert_eq!(
            CommandError::from(AppError::NotFound { seq: 9 }).message,
            "event #9 not found"
        );
    }

    #[test]
    fn secret_error_maps_to_credential_without_detail() {
        let mapped = CommandError::from(SecretError::Store("hunter2".into()));
        assert_eq!(mapped.kind, CommandErrorKind::Credential);
        assert!(!mapped.message.contains("hunter2"));
    }

    #[test]
    fn kind_serializes_as_snake_case() {
        let json = serde_json::to_string(&CommandError::new(CommandErrorKind::DbUnavailable, "x"))
            .unwrap();
        assert_eq!(json, r#"{"kind":"db_unavailable","message":"x"}"#);
    }
}
