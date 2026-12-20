use std::time::Duration;

use adapter_secrets::SecretError;
use backup::BackupError;
use ledger_app::{
    AnchorFailureKind, AppError, ChainErrorKind, DraftRejection, ExchangeClientError,
    ExchangeErrorKind, LlmClientError, LlmErrorKind, PriceFailureKind,
};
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
    AiNotConfigured,
    LlmAuth,
    PrivacyBlocked,
    LlmRateLimited,
    LlmQuotaExhausted,
    LlmUnavailable,
    ProposalConflict,
    ExchangeNotConfigured,
    ExchangeKeyRejected,
    ExchangeAuth,
    ExchangeRateLimited,
    ExchangeUnavailable,
    SyncInProgress,
    Anchor,
    AnchorAlarm,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum ExchangeErrorReason {
    NotReadOnly,
    WithdrawPermission,
    Expired,
    NotUnified,
    ClockSkew,
    Rejected,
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
    SwapFeeNotBelowAmount,
    SwapCashAsset,
    SwapSameAsset,
    SwapPriceNotAllowed,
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
    pub retry_after_seconds: Option<u32>,
    pub exchange_reason: Option<ExchangeErrorReason>,
}

impl CommandError {
    pub fn new(kind: CommandErrorKind, message: impl Into<String>) -> Self {
        Self {
            kind,
            message: message.into(),
            reason: None,
            seq: None,
            new_seq: None,
            retry_after_seconds: None,
            exchange_reason: None,
        }
    }

    pub fn exchange_not_configured() -> Self {
        Self::new(
            CommandErrorKind::ExchangeNotConfigured,
            "Bybit API key is not configured",
        )
    }

    pub fn sync_in_progress() -> Self {
        Self::new(
            CommandErrorKind::SyncInProgress,
            "an exchange sync is already running",
        )
    }

    pub fn ai_not_configured() -> Self {
        Self::new(
            CommandErrorKind::AiNotConfigured,
            "Gemini API key is not configured",
        )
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
        LedgerError::SwapFeeNotBelowAmount { seq } => (Reason::SwapFeeNotBelowAmount, seq),
        LedgerError::SwapCashAsset { seq } => (Reason::SwapCashAsset, seq),
        LedgerError::SwapSameAsset { seq } => (Reason::SwapSameAsset, seq),
        LedgerError::SwapPriceNotAllowed { seq } => (Reason::SwapPriceNotAllowed, seq),
    }
}

fn whole_seconds(duration: Duration) -> u32 {
    let seconds = duration
        .as_secs()
        .saturating_add(u64::from(duration.subsec_nanos() > 0));
    u32::try_from(seconds).unwrap_or(u32::MAX)
}

fn llm_failure(error: &LlmClientError) -> CommandError {
    use CommandErrorKind as Kind;
    match error.kind {
        LlmErrorKind::RateLimited => CommandError {
            retry_after_seconds: error.retry_after.map(whole_seconds),
            ..CommandError::new(
                Kind::LlmRateLimited,
                "AI provider is rate limiting requests; try again shortly",
            )
        },
        LlmErrorKind::QuotaExhausted => CommandError::new(
            Kind::LlmQuotaExhausted,
            "AI provider daily quota is exhausted",
        ),
        LlmErrorKind::Auth => {
            CommandError::new(Kind::LlmAuth, "AI provider rejected the saved API key")
        }
        LlmErrorKind::SafetyBlocked
        | LlmErrorKind::ContextTooLarge
        | LlmErrorKind::Malformed
        | LlmErrorKind::Network
        | LlmErrorKind::Status(_) => {
            CommandError::new(Kind::LlmUnavailable, "AI provider request failed")
        }
    }
}

fn exchange_failure(error: &ExchangeClientError) -> CommandError {
    use CommandErrorKind as Kind;
    use ExchangeErrorReason as Reason;
    let with_reason = |kind: Kind, message: &str, reason: Reason| CommandError {
        exchange_reason: Some(reason),
        ..CommandError::new(kind, message)
    };
    let rejected_key = "Bybit API key is not an accepted read-only key";
    match error.kind {
        ExchangeErrorKind::KeyNotReadOnly => {
            with_reason(Kind::ExchangeKeyRejected, rejected_key, Reason::NotReadOnly)
        }
        ExchangeErrorKind::KeyWithdrawPermission => with_reason(
            Kind::ExchangeKeyRejected,
            rejected_key,
            Reason::WithdrawPermission,
        ),
        ExchangeErrorKind::KeyExpired => {
            with_reason(Kind::ExchangeKeyRejected, rejected_key, Reason::Expired)
        }
        ExchangeErrorKind::AccountNotUnified => {
            with_reason(Kind::ExchangeKeyRejected, rejected_key, Reason::NotUnified)
        }
        ExchangeErrorKind::ClockSkew => with_reason(
            Kind::ExchangeAuth,
            "device clock differs from the exchange",
            Reason::ClockSkew,
        ),
        ExchangeErrorKind::Auth => with_reason(
            Kind::ExchangeAuth,
            "exchange rejected the key or request signature",
            Reason::Rejected,
        ),
        ExchangeErrorKind::RateLimited => CommandError {
            retry_after_seconds: error.retry_after.map(whole_seconds),
            ..CommandError::new(
                Kind::ExchangeRateLimited,
                "exchange is rate limiting requests; try again shortly",
            )
        },
        ExchangeErrorKind::Network
        | ExchangeErrorKind::Status(_)
        | ExchangeErrorKind::Malformed
        | ExchangeErrorKind::ResponseTooLarge => {
            CommandError::new(Kind::ExchangeUnavailable, "exchange request failed")
        }
    }
}

pub fn anchor_failure(kind: AnchorFailureKind) -> CommandError {
    use CommandErrorKind as Kind;
    let message = match kind {
        AnchorFailureKind::NotConfigured => "anchoring is not configured",
        AnchorFailureKind::InvalidConfig => "anchoring settings are not valid",
        AnchorFailureKind::Busy => "another anchor cycle is running",
        AnchorFailureKind::Alarm => {
            return CommandError::new(Kind::AnchorAlarm, "pre-anchor check failed");
        }
        AnchorFailureKind::NotAnchored => "event is not anchored yet",
        AnchorFailureKind::InvalidProof => "proof package is not valid",
        AnchorFailureKind::Chain(ChainErrorKind::Network) => "blockchain RPC is unreachable",
        AnchorFailureKind::Chain(ChainErrorKind::RateLimited) => {
            "blockchain RPC is rate limiting requests"
        }
        AnchorFailureKind::Chain(ChainErrorKind::Reverted) => "anchor transaction was reverted",
        AnchorFailureKind::Chain(ChainErrorKind::WrongChain) => "RPC is on a different chain",
        AnchorFailureKind::Chain(ChainErrorKind::MissingSigner) => {
            "signer key is missing or invalid"
        }
        AnchorFailureKind::Chain(ChainErrorKind::Malformed) => {
            "blockchain RPC returned unexpected data"
        }
    };
    CommandError::new(Kind::Anchor, message)
}

pub fn draft_rejection(rejection: DraftRejection) -> CommandError {
    match rejection {
        DraftRejection::Rule(error) => {
            let (reason, seq) = rule_reason(&error);
            CommandError::rejected("event violates ledger rules", reason, Some(seq))
        }
        DraftRejection::Format(_) => CommandError::rejected(
            "event cannot be encoded",
            RejectionReason::InvalidFormat,
            None,
        ),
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
            AppError::Rejected(rejection) | AppError::ProposalRejected { rejection, .. } => {
                draft_rejection(rejection)
            }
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
            AppError::PrivacyBlocked(_) => Self::new(
                Kind::PrivacyBlocked,
                "AI free tier cannot be used with the real ledger database",
            ),
            AppError::Llm(error) => llm_failure(&error),
            AppError::ProposalNotFound { .. } => {
                Self::new(Kind::NotFound, "proposal batch not found")
            }
            AppError::ProposalConflict { .. } => {
                Self::new(Kind::ProposalConflict, "proposal batch was already decided")
            }
            AppError::Import(_) => Self::new(Kind::InvalidQuery, "import file was rejected"),
            AppError::Exchange(error) => exchange_failure(&error),
            AppError::Anchor(failure) => anchor_failure(failure.kind),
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
    use std::time::Duration;

    use ledger_app::{
        ExchangeClientError, ExchangeErrorKind, ImportErrorCode, ImportFailure, LlmClientError,
        LlmErrorKind, PrivacyBlockReason,
    };
    use ledger_core::EventType;
    use ledger_hash::HashError;
    use rust_decimal::Decimal;
    use uuid::Uuid;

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
            r#"{"kind":"db_unavailable","message":"x","reason":null,"seq":null,"new_seq":null,"retry_after_seconds":null,"exchange_reason":null}"#
        );
    }

    #[test]
    fn every_new_kind_serializes_as_snake_case() {
        let kinds = [
            (CommandErrorKind::AiNotConfigured, "ai_not_configured"),
            (CommandErrorKind::LlmAuth, "llm_auth"),
            (CommandErrorKind::PrivacyBlocked, "privacy_blocked"),
            (CommandErrorKind::LlmRateLimited, "llm_rate_limited"),
            (CommandErrorKind::LlmQuotaExhausted, "llm_quota_exhausted"),
            (CommandErrorKind::LlmUnavailable, "llm_unavailable"),
            (CommandErrorKind::ProposalConflict, "proposal_conflict"),
            (
                CommandErrorKind::ExchangeNotConfigured,
                "exchange_not_configured",
            ),
            (
                CommandErrorKind::ExchangeKeyRejected,
                "exchange_key_rejected",
            ),
            (CommandErrorKind::ExchangeAuth, "exchange_auth"),
            (
                CommandErrorKind::ExchangeRateLimited,
                "exchange_rate_limited",
            ),
            (
                CommandErrorKind::ExchangeUnavailable,
                "exchange_unavailable",
            ),
            (CommandErrorKind::SyncInProgress, "sync_in_progress"),
        ];
        for (kind, name) in kinds {
            assert_eq!(serde_json::to_value(kind).unwrap(), name);
        }
    }

    #[test]
    fn every_exchange_error_reason_serializes_as_snake_case() {
        let reasons = [
            (ExchangeErrorReason::NotReadOnly, "not_read_only"),
            (
                ExchangeErrorReason::WithdrawPermission,
                "withdraw_permission",
            ),
            (ExchangeErrorReason::Expired, "expired"),
            (ExchangeErrorReason::NotUnified, "not_unified"),
            (ExchangeErrorReason::ClockSkew, "clock_skew"),
            (ExchangeErrorReason::Rejected, "rejected"),
        ];
        for (reason, name) in reasons {
            assert_eq!(serde_json::to_value(reason).unwrap(), name);
        }
    }

    fn exchange_error(kind: ExchangeErrorKind, retry_after: Option<Duration>) -> AppError {
        AppError::Exchange(ExchangeClientError {
            kind,
            retry_after,
            detail: "X-BAPI-API-KEY hunter2 1234.56 https://api.bybit.com/secret".into(),
        })
    }

    #[test]
    fn every_exchange_error_kind_maps_to_kind_reason_and_retry_without_leaking_detail() {
        let cases = [
            (
                ExchangeErrorKind::KeyNotReadOnly,
                CommandErrorKind::ExchangeKeyRejected,
                Some(ExchangeErrorReason::NotReadOnly),
            ),
            (
                ExchangeErrorKind::KeyWithdrawPermission,
                CommandErrorKind::ExchangeKeyRejected,
                Some(ExchangeErrorReason::WithdrawPermission),
            ),
            (
                ExchangeErrorKind::KeyExpired,
                CommandErrorKind::ExchangeKeyRejected,
                Some(ExchangeErrorReason::Expired),
            ),
            (
                ExchangeErrorKind::AccountNotUnified,
                CommandErrorKind::ExchangeKeyRejected,
                Some(ExchangeErrorReason::NotUnified),
            ),
            (
                ExchangeErrorKind::ClockSkew,
                CommandErrorKind::ExchangeAuth,
                Some(ExchangeErrorReason::ClockSkew),
            ),
            (
                ExchangeErrorKind::Auth,
                CommandErrorKind::ExchangeAuth,
                Some(ExchangeErrorReason::Rejected),
            ),
            (
                ExchangeErrorKind::RateLimited,
                CommandErrorKind::ExchangeRateLimited,
                None,
            ),
            (
                ExchangeErrorKind::Network,
                CommandErrorKind::ExchangeUnavailable,
                None,
            ),
            (
                ExchangeErrorKind::Status(502),
                CommandErrorKind::ExchangeUnavailable,
                None,
            ),
            (
                ExchangeErrorKind::Malformed,
                CommandErrorKind::ExchangeUnavailable,
                None,
            ),
            (
                ExchangeErrorKind::ResponseTooLarge,
                CommandErrorKind::ExchangeUnavailable,
                None,
            ),
        ];
        for (exchange_kind, expected_kind, expected_reason) in cases {
            let mapped = CommandError::from(exchange_error(exchange_kind, None));
            assert_eq!(mapped.kind, expected_kind);
            assert_eq!(mapped.exchange_reason, expected_reason);
            assert_eq!(mapped.reason, None);
            assert_eq!(mapped.retry_after_seconds, None);
            assert!(!mapped.message.contains("bybit.com"), "{mapped:?}");
            assert!(!mapped.message.contains("BAPI"), "{mapped:?}");
            assert_no_values(&mapped);
        }
    }

    #[test]
    fn exchange_rate_limit_carries_rounded_retry_after_seconds() {
        let cases = [
            (Some(Duration::from_millis(1)), Some(1)),
            (Some(Duration::from_secs(15)), Some(15)),
            (Some(Duration::from_millis(15_001)), Some(16)),
            (None, None),
        ];
        for (retry_after, expected) in cases {
            let mapped =
                CommandError::from(exchange_error(ExchangeErrorKind::RateLimited, retry_after));
            assert_eq!(mapped.kind, CommandErrorKind::ExchangeRateLimited);
            assert_eq!(mapped.exchange_reason, None);
            assert_eq!(mapped.retry_after_seconds, expected);
        }
        let unavailable = CommandError::from(exchange_error(
            ExchangeErrorKind::Network,
            Some(Duration::from_secs(30)),
        ));
        assert_eq!(unavailable.retry_after_seconds, None);
    }

    #[test]
    fn exchange_helper_constructors_set_expected_kinds_and_null_reason() {
        let missing = CommandError::exchange_not_configured();
        assert_eq!(missing.kind, CommandErrorKind::ExchangeNotConfigured);
        assert_eq!(missing.exchange_reason, None);
        let running = CommandError::sync_in_progress();
        assert_eq!(running.kind, CommandErrorKind::SyncInProgress);
        assert_eq!(running.exchange_reason, None);
    }

    fn llm_error(kind: LlmErrorKind, retry_after: Option<Duration>) -> AppError {
        AppError::Llm(LlmClientError {
            kind,
            retry_after,
            detail: "x-goog-api-key hunter2 1234.56".into(),
        })
    }

    #[test]
    fn every_llm_error_kind_maps_without_leaking_detail() {
        let cases = [
            (LlmErrorKind::RateLimited, CommandErrorKind::LlmRateLimited),
            (
                LlmErrorKind::QuotaExhausted,
                CommandErrorKind::LlmQuotaExhausted,
            ),
            (LlmErrorKind::Auth, CommandErrorKind::LlmAuth),
            (
                LlmErrorKind::SafetyBlocked,
                CommandErrorKind::LlmUnavailable,
            ),
            (
                LlmErrorKind::ContextTooLarge,
                CommandErrorKind::LlmUnavailable,
            ),
            (LlmErrorKind::Malformed, CommandErrorKind::LlmUnavailable),
            (LlmErrorKind::Network, CommandErrorKind::LlmUnavailable),
            (LlmErrorKind::Status(503), CommandErrorKind::LlmUnavailable),
        ];
        for (llm_kind, expected) in cases {
            let mapped = CommandError::from(llm_error(llm_kind, None));
            assert_eq!(mapped.kind, expected);
            assert_eq!(mapped.retry_after_seconds, None);
            assert!(!mapped.message.contains("goog"), "{mapped:?}");
            assert_no_values(&mapped);
        }
    }

    #[test]
    fn rate_limit_carries_retry_after_rounded_up_to_whole_seconds() {
        let cases = [
            (Some(Duration::from_millis(1)), Some(1)),
            (Some(Duration::from_secs(12)), Some(12)),
            (Some(Duration::from_millis(12_001)), Some(13)),
            (None, None),
        ];
        for (retry_after, expected) in cases {
            let mapped = CommandError::from(llm_error(LlmErrorKind::RateLimited, retry_after));
            assert_eq!(mapped.kind, CommandErrorKind::LlmRateLimited);
            assert_eq!(mapped.retry_after_seconds, expected);
        }
        let quota = CommandError::from(llm_error(
            LlmErrorKind::QuotaExhausted,
            Some(Duration::from_secs(300)),
        ));
        assert_eq!(quota.retry_after_seconds, None);
    }

    #[test]
    fn ai_and_proposal_errors_map_to_their_kinds() {
        let id = Uuid::nil();
        let cases = [
            (
                AppError::PrivacyBlocked(PrivacyBlockReason::FreeTierOnRealDatabase),
                CommandErrorKind::PrivacyBlocked,
            ),
            (
                AppError::ProposalConflict { id },
                CommandErrorKind::ProposalConflict,
            ),
            (
                AppError::ProposalNotFound { id },
                CommandErrorKind::NotFound,
            ),
            (
                AppError::Import(ImportFailure::new(ImportErrorCode::CsvEmpty)),
                CommandErrorKind::InvalidQuery,
            ),
        ];
        for (error, expected) in cases {
            let mapped = CommandError::from(error);
            assert_eq!(mapped.kind, expected);
            assert!(!mapped.message.contains("00000000"), "{mapped:?}");
            assert_no_values(&mapped);
        }
    }

    #[test]
    fn a_rejected_proposal_item_maps_like_a_rejected_event() {
        for (rule, reason, seq) in every_ledger_error() {
            let mapped = CommandError::from(AppError::ProposalRejected {
                batch_ord: 3,
                rejection: DraftRejection::Rule(rule),
            });
            assert_eq!(mapped.kind, CommandErrorKind::Rejected);
            assert_eq!(mapped.reason, Some(reason));
            assert_eq!(mapped.seq, Some(seq));
            assert_no_values(&mapped);
        }
        let format = CommandError::from(AppError::ProposalRejected {
            batch_ord: 0,
            rejection: DraftRejection::Format(HashError::EmptyBatch),
        });
        assert_eq!(format.reason, Some(RejectionReason::InvalidFormat));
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
                    r#"{{"kind":"rejected","message":"x","reason":"{name}","seq":4,"new_seq":null,"retry_after_seconds":null,"exchange_reason":null}}"#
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
