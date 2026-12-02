use adapter_secrets::SecretError;
use backup::BackupError;
use ledger_app::{AppError, DraftRejection, PriceFailureKind};
use ledger_core::LedgerError;
use serde::Serialize;
use specta_typescript::Number;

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
    Rejected,
    SchemaOutdated,
    PriceSource,
    NewsSource,
    Backup,
    DemoMode,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum RejectionReason {
    SequenceGap,
    NegativeCash,
    InsufficientQuantity,
    TargetNotFound,
    CannotReverseReversal,
    AlreadyReversed,
    InvalidEvent,
    AmountOverflow,
    InvalidFormat,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct CommandError {
    pub kind: CommandErrorKind,
    pub message: String,
    pub reason: Option<RejectionReason>,
    #[specta(type = Option<Number>)]
    pub seq: Option<u64>,
    #[specta(type = Option<Number>)]
    pub new_seq: Option<u64>,
}

impl CommandError {
    pub fn new(kind: CommandErrorKind, message: impl Into<String>) -> Self {
        Self {
            kind,
            message: message.into(),
            reason: None,
            seq: None,
            new_seq: None,
        }
    }

    pub fn rejected(message: &str, reason: RejectionReason, seq: Option<u64>) -> Self {
        Self {
            reason: Some(reason),
            seq,
            ..Self::new(CommandErrorKind::Rejected, message)
        }
    }
}

fn price_source_message(kind: PriceFailureKind) -> &'static str {
    match kind {
        PriceFailureKind::RateLimited => "price source is rate limiting requests",
        PriceFailureKind::Network => "price source is unreachable",
        PriceFailureKind::Status(_) => "price source returned an error status",
        PriceFailureKind::Malformed => "price source returned malformed data",
        PriceFailureKind::Rejected => "price source data was rejected",
        PriceFailureKind::Store => "price data could not be stored",
        PriceFailureKind::Other => "price source request failed",
    }
}

fn rule_reason(error: &LedgerError) -> (RejectionReason, u64) {
    use RejectionReason as Reason;
    match *error {
        LedgerError::SequenceGap { seq, .. } => (Reason::SequenceGap, seq),
        LedgerError::NegativeCash { seq, .. } => (Reason::NegativeCash, seq),
        LedgerError::InsufficientQuantity { seq, .. } => (Reason::InsufficientQuantity, seq),
        LedgerError::TargetNotFound { seq, .. } => (Reason::TargetNotFound, seq),
        LedgerError::CannotReverseReversal { seq } => (Reason::CannotReverseReversal, seq),
        LedgerError::AlreadyReversed { seq, .. } => (Reason::AlreadyReversed, seq),
        LedgerError::InvalidEvent { seq, .. } => (Reason::InvalidEvent, seq),
        LedgerError::AmountOverflow { seq } => (Reason::AmountOverflow, seq),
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
            AppError::Rejected(DraftRejection::Rule(error)) => {
                let (reason, seq) = rule_reason(&error);
                Self::rejected("event violates ledger rules", reason, Some(seq))
            }
            AppError::Rejected(DraftRejection::Format(_)) => Self::rejected(
                "event cannot be encoded",
                RejectionReason::InvalidFormat,
                None,
            ),
            AppError::SchemaOutdated { .. } => Self::new(
                Kind::SchemaOutdated,
                "database schema is outdated; run ledger-migrate",
            ),
            AppError::PriceSource { kind, .. } => {
                Self::new(Kind::PriceSource, price_source_message(kind))
            }
            AppError::InvalidSettings(_) => {
                Self::new(Kind::InvalidSettings, "market settings are not valid")
            }
            AppError::NewsSource(_) => Self::new(Kind::NewsSource, "news source failed"),
        }
    }
}

impl From<BackupError> for CommandError {
    fn from(error: BackupError) -> Self {
        use CommandErrorKind as Kind;
        match error {
            BackupError::BadMagic | BackupError::UnsupportedVersion(_) => {
                Self::new(Kind::Backup, "file is not a supported backup")
            }
            BackupError::Decrypt => Self::new(Kind::Backup, "wrong passphrase or damaged file"),
            BackupError::PassphraseTooShort => Self::new(Kind::Backup, "passphrase is too short"),
            BackupError::ParamsOutOfBounds | BackupError::TooLarge | BackupError::Malformed(_) => {
                Self::new(Kind::Backup, "backup file is damaged")
            }
            BackupError::ChainBroken(_) => Self::new(Kind::Tampered, "backup history check failed"),
            BackupError::Source(_) => Self::new(Kind::DbUnavailable, "database request failed"),
            BackupError::Randomness(_) => Self::new(Kind::Internal, "random source failed"),
            BackupError::Io(_) => Self::new(Kind::Backup, "backup folder is not available"),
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
    use ledger_core::EventType;
    use ledger_hash::HashError;
    use rust_decimal::Decimal;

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
            (
                AppError::Rejected(DraftRejection::Rule(LedgerError::InvalidEvent {
                    seq: 4,
                    reason: "hunter2".into(),
                })),
                CommandErrorKind::Rejected,
            ),
            (
                AppError::Rejected(DraftRejection::Format(HashError::PayloadEncoding {
                    seq: 4,
                    reason: "hunter2".into(),
                })),
                CommandErrorKind::Rejected,
            ),
            (
                AppError::SchemaOutdated {
                    applied: 1,
                    required: 2,
                },
                CommandErrorKind::SchemaOutdated,
            ),
            (
                AppError::PriceSource {
                    kind: PriceFailureKind::Network,
                    detail: "hunter2".into(),
                },
                CommandErrorKind::PriceSource,
            ),
            (
                AppError::InvalidSettings("hunter2".into()),
                CommandErrorKind::InvalidSettings,
            ),
            (
                AppError::NewsSource("hunter2".into()),
                CommandErrorKind::NewsSource,
            ),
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
        assert_eq!(
            json,
            r#"{"kind":"db_unavailable","message":"x","reason":null,"seq":null,"new_seq":null}"#
        );
    }

    fn every_ledger_error() -> Vec<(LedgerError, RejectionReason, u64)> {
        let hidden = Decimal::new(123_456, 2);
        vec![
            (
                LedgerError::SequenceGap {
                    expected_seq: 1,
                    seq: 2,
                },
                RejectionReason::SequenceGap,
                2,
            ),
            (
                LedgerError::NegativeCash {
                    seq: 3,
                    cash: -hidden,
                },
                RejectionReason::NegativeCash,
                3,
            ),
            (
                LedgerError::InsufficientQuantity {
                    seq: 4,
                    event_type: EventType::Sell,
                    asset: "ETH".into(),
                    quantity: hidden,
                    held_quantity: hidden,
                },
                RejectionReason::InsufficientQuantity,
                4,
            ),
            (
                LedgerError::TargetNotFound {
                    seq: 5,
                    reverses_seq: 99,
                },
                RejectionReason::TargetNotFound,
                5,
            ),
            (
                LedgerError::CannotReverseReversal { seq: 6 },
                RejectionReason::CannotReverseReversal,
                6,
            ),
            (
                LedgerError::AlreadyReversed {
                    seq: 7,
                    reverses_seq: 1,
                },
                RejectionReason::AlreadyReversed,
                7,
            ),
            (
                LedgerError::InvalidEvent {
                    seq: 8,
                    reason: "hunter2".into(),
                },
                RejectionReason::InvalidEvent,
                8,
            ),
            (
                LedgerError::AmountOverflow { seq: 9 },
                RejectionReason::AmountOverflow,
                9,
            ),
        ]
    }

    fn every_hash_error() -> Vec<HashError> {
        vec![
            HashError::MissingField {
                seq: 1,
                field: "source",
            },
            HashError::InvalidDecimal {
                seq: 1,
                field: "amount_usd",
                value: Decimal::new(123_456, 2),
                decimal_places: 8,
            },
            HashError::PayloadEncoding {
                seq: 1,
                reason: "hunter2".into(),
            },
            HashError::EmptyBatch,
            HashError::IndexOutOfRange {
                index: 3,
                batch_size: 2,
            },
        ]
    }

    fn assert_no_values(error: &CommandError) {
        for leaked in ["hunter2", "1234.56", "ETH", "99", "amount_usd"] {
            assert!(!error.message.contains(leaked), "{error:?}");
        }
    }

    #[test]
    fn every_rule_rejection_maps_to_its_reason_and_seq() {
        for (rule, reason, seq) in every_ledger_error() {
            let mapped = CommandError::from(AppError::Rejected(DraftRejection::Rule(rule)));
            assert_eq!(mapped.kind, CommandErrorKind::Rejected);
            assert_eq!(mapped.reason, Some(reason));
            assert_eq!(mapped.seq, Some(seq));
            assert_eq!(mapped.message, "event violates ledger rules");
            assert_eq!(mapped.new_seq, None);
            assert_no_values(&mapped);
        }
    }

    #[test]
    fn every_stored_ledger_error_maps_to_tampered() {
        for (rule, _, _) in every_ledger_error() {
            let mapped = CommandError::from(AppError::Ledger(rule));
            assert_eq!(mapped.kind, CommandErrorKind::Tampered);
            assert_eq!((mapped.reason, mapped.seq), (None, None));
            assert_no_values(&mapped);
        }
    }

    #[test]
    fn every_hash_error_maps_as_format_rejection_or_tampered() {
        for (format, stored) in every_hash_error().into_iter().zip(every_hash_error()) {
            let rejected = CommandError::from(AppError::Rejected(DraftRejection::Format(format)));
            assert_eq!(rejected.kind, CommandErrorKind::Rejected);
            assert_eq!(rejected.reason, Some(RejectionReason::InvalidFormat));
            assert_eq!(rejected.seq, None);
            assert_eq!(rejected.message, "event cannot be encoded");
            assert_no_values(&rejected);
            let stored = CommandError::from(AppError::Hash(stored));
            assert_eq!(stored.kind, CommandErrorKind::Tampered);
            assert_no_values(&stored);
        }
    }

    #[test]
    fn every_rejection_reason_serializes_as_snake_case() {
        let reasons = [
            (RejectionReason::SequenceGap, "sequence_gap"),
            (RejectionReason::NegativeCash, "negative_cash"),
            (
                RejectionReason::InsufficientQuantity,
                "insufficient_quantity",
            ),
            (RejectionReason::TargetNotFound, "target_not_found"),
            (
                RejectionReason::CannotReverseReversal,
                "cannot_reverse_reversal",
            ),
            (RejectionReason::AlreadyReversed, "already_reversed"),
            (RejectionReason::InvalidEvent, "invalid_event"),
            (RejectionReason::AmountOverflow, "amount_overflow"),
            (RejectionReason::InvalidFormat, "invalid_format"),
        ];
        for (reason, name) in reasons {
            let error = CommandError::rejected("x", reason, Some(4));
            assert_eq!(
                serde_json::to_string(&error).unwrap(),
                format!(
                    r#"{{"kind":"rejected","message":"x","reason":"{name}","seq":4,"new_seq":null}}"#
                )
            );
        }
    }

    #[test]
    fn schema_outdated_has_a_fixed_message() {
        let mapped = CommandError::from(AppError::SchemaOutdated {
            applied: 3,
            required: 4,
        });
        assert_eq!(mapped.kind, CommandErrorKind::SchemaOutdated);
        assert_eq!(
            mapped.message,
            "database schema is outdated; run ledger-migrate"
        );
        assert_eq!(
            serde_json::to_value(&mapped).unwrap()["kind"],
            "schema_outdated"
        );
    }
}
