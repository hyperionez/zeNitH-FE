use std::{fs, path::PathBuf};

use chrono::{TimeZone, Utc};
use ledger_app::{
    AppError, DatabaseClass, DraftRejection, ImportErrorCode, ImportFailure, ImportRowError,
    ImportRowErrorCode, LlmAccess, LlmBillingTier, PrivacyBlockReason, Proposal, ProposalBatch,
    ProposalDraft, ProposalItemError, ProposalSource, ProposalStatus, ProposalWarning,
    ProposalWarningCode,
};
use ledger_core::{EventType, LedgerError};
use rust_decimal::Decimal;
use tauri::async_runtime::block_on;
use uuid::Uuid;

use super::{dto::*, *};
use crate::error::{CommandErrorKind, RejectionReason};

fn made_up_proposal(batch_ord: u32, warnings: Vec<ProposalWarning>) -> Proposal {
    let at = Utc.with_ymd_and_hms(2026, 1, 2, 3, 4, 5).unwrap();
    Proposal {
        id: Uuid::from_u128(u128::from(batch_ord) + 1),
        batch_id: Uuid::from_u128(99),
        batch_ord,
        created_at: at,
        updated_at: at,
        decided_at: None,
        source: ProposalSource::Mcp,
        draft: ProposalDraft {
            event_type: EventType::Buy,
            asset: Some("ABC".into()),
            quantity: Some(Decimal::new(25, 1)),
            price_usd: Some(Decimal::new(4, 0)),
            amount_usd: Decimal::new(10, 0),
            fee_usd: Decimal::ZERO,
            note: None,
            reverses_seq: None,
            occurred_at: at,
            source: ProposalSource::Mcp,
            to_asset: None,
            to_quantity: None,
        },
        rationale: "made-up rationale".into(),
        warnings,
        status: ProposalStatus::Pending,
        resulting_seq: None,
        reconciliation_fingerprint: None,
    }
}

fn temp_file(name: &str, bytes: &[u8]) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("zenith-import-{}", std::process::id()));
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join(name);
    fs::write(&path, bytes).unwrap();
    path
}

#[test]
fn the_import_slot_returns_only_the_file_name_and_keeps_the_path_in_rust() {
    block_on(async {
        let imports = ImportServices::new();
        let path = PathBuf::from("C:/made-up/folder/trades.csv");
        let name = imports
            .remember(ImportFileKindDto::Csv, Some(path.clone()))
            .await;
        assert_eq!(name.as_deref(), Some("trades.csv"));
        assert_eq!(imports.take(ImportFileKindDto::Csv).await.unwrap(), path);
    });
}

#[test]
fn an_empty_slot_or_a_kind_mismatch_is_rejected() {
    block_on(async {
        let imports = ImportServices::new();
        assert_eq!(
            imports.take(ImportFileKindDto::Csv).await.unwrap_err().kind,
            CommandErrorKind::InvalidQuery
        );
        let path = PathBuf::from("C:/made-up/shot.png");
        imports
            .remember(ImportFileKindDto::Screenshot, Some(path.clone()))
            .await;
        assert_eq!(
            imports.take(ImportFileKindDto::Csv).await.unwrap_err().kind,
            CommandErrorKind::InvalidQuery
        );
        assert_eq!(
            imports.take(ImportFileKindDto::Screenshot).await.unwrap(),
            path
        );
        assert!(imports.take(ImportFileKindDto::Screenshot).await.is_err());
    });
}

#[test]
fn a_cancelled_dialog_clears_the_slot() {
    block_on(async {
        let imports = ImportServices::new();
        imports
            .remember(ImportFileKindDto::Csv, Some(PathBuf::from("a.csv")))
            .await;
        assert_eq!(imports.remember(ImportFileKindDto::Csv, None).await, None);
        assert!(imports.take(ImportFileKindDto::Csv).await.is_err());
    });
}

#[test]
fn reading_stops_one_byte_after_the_limit() {
    let path = temp_file("big.csv", &[b'x'; 64]);
    assert_eq!(read_limited(&path, 10).unwrap().len(), 11);
    assert_eq!(read_limited(&path, 100).unwrap().len(), 64);
    let missing = path.with_file_name("missing.csv");
    let error = read_limited(&missing, 10).unwrap_err();
    assert_eq!(error.kind, CommandErrorKind::InvalidQuery);
    assert!(!error.message.contains("missing.csv"), "{error:?}");
    assert!(!error.message.contains("zenith-import"), "{error:?}");
}

fn access(database_class: DatabaseClass, billing_tier: LlmBillingTier) -> LlmAccess {
    LlmAccess {
        database_class,
        billing_tier,
    }
}

#[test]
fn ai_imports_check_privacy_before_the_personal_data_confirmation() {
    for confirmed in [None, Some(false), Some(true)] {
        let blocked =
            import_gate(access(DatabaseClass::Real, LlmBillingTier::Free), confirmed).unwrap_err();
        assert_eq!(blocked.kind, CommandErrorKind::PrivacyBlocked);
        assert!(import_gate(access(DatabaseClass::Real, LlmBillingTier::Paid), confirmed).is_ok());
        assert!(import_gate(access(DatabaseClass::Demo, LlmBillingTier::Paid), confirmed).is_ok());
    }
    for confirmed in [None, Some(false)] {
        let unconfirmed =
            import_gate(access(DatabaseClass::Demo, LlmBillingTier::Free), confirmed).unwrap_err();
        assert_eq!(unconfirmed.kind, CommandErrorKind::InvalidSettings);
    }
    assert!(
        import_gate(
            access(DatabaseClass::Demo, LlmBillingTier::Free),
            Some(true)
        )
        .is_ok()
    );
}

#[test]
fn only_the_automatic_preset_falls_back_to_ai_mapping() {
    assert!(uses_llm_mapping(&ImportCsvInput {
        allow_llm_mapping: true,
        ..ImportCsvInput::default()
    }));
    assert!(!uses_llm_mapping(&ImportCsvInput::default()));
    for preset in [
        CsvPresetDto::Zenith,
        CsvPresetDto::Bybit,
        CsvPresetDto::Binance,
    ] {
        assert!(!uses_llm_mapping(&ImportCsvInput {
            preset: Some(preset),
            allow_llm_mapping: true,
            ..ImportCsvInput::default()
        }));
    }
}

#[test]
fn an_import_failure_becomes_a_rejected_outcome_without_values() {
    let failure = ImportFailure {
        code: ImportErrorCode::CsvRowValidationFailed,
        row_errors: vec![ImportRowError {
            row: 3,
            column: Some("price_usd".into()),
            code: ImportRowErrorCode::InvalidNumber,
        }],
    };
    let outcome = import_outcome(Err(AppError::Import(failure))).unwrap();
    assert_eq!(
        serde_json::to_value(&outcome).unwrap(),
        serde_json::json!({
            "outcome": "rejected",
            "code": "csv_row_validation_failed",
            "row_errors": [{ "row": 3, "column": "price_usd", "code": "invalid_number" }],
        })
    );
    let error = import_outcome(Err(AppError::PrivacyBlocked(
        PrivacyBlockReason::FreeTierOnRealDatabase,
    )))
    .unwrap_err();
    assert_eq!(error.kind, CommandErrorKind::PrivacyBlocked);
}

#[test]
fn an_imported_batch_is_tagged_and_keeps_decimals_as_text() {
    let batch = ProposalBatch::from_items(vec![made_up_proposal(
        0,
        vec![ProposalWarning::amount_recomputed(
            Decimal::new(1001, 2),
            Decimal::new(10, 0),
        )],
    )])
    .unwrap();
    let value = serde_json::to_value(import_outcome(Ok(batch)).unwrap()).unwrap();
    assert_eq!(value["outcome"], "imported");
    let item = &value["batch"]["items"][0];
    assert_eq!(value["batch"]["source"], "proposal:mcp");
    assert_eq!(value["batch"]["status"], "pending");
    assert_eq!(value["batch"]["warning_count"], 1);
    assert_eq!(item["event_type"], "BUY");
    assert_eq!(item["quantity"], "2.5");
    assert_eq!(item["amount_usd"], "10");
    assert_eq!(item["warnings"][0]["code"], "amount_recomputed");
    assert_eq!(item["warnings"][0]["amounts"]["from"], "10.01");
    assert_eq!(item["warnings"][0]["amounts"]["to"], "10");
}

#[test]
fn a_cursor_needs_both_parts_and_valid_values() {
    assert_eq!(cursor(None, None).unwrap(), None);
    let id = Uuid::from_u128(7).to_string();
    let parsed = cursor(Some("2026-01-02T03:04:05Z".into()), Some(id.clone()))
        .unwrap()
        .unwrap();
    assert_eq!(parsed.batch_id, Uuid::from_u128(7));
    for (sort_at, batch_id) in [
        (Some("2026-01-02T03:04:05Z".to_owned()), None),
        (None, Some(id.clone())),
        (Some("yesterday".to_owned()), Some(id.clone())),
        (
            Some("2026-01-02T03:04:05Z".to_owned()),
            Some("not-a-uuid".to_owned()),
        ),
    ] {
        assert_eq!(
            cursor(sort_at, batch_id).unwrap_err().kind,
            CommandErrorKind::InvalidQuery
        );
    }
}

#[test]
fn an_item_error_carries_the_rejection_reason_without_values() {
    let error = ProposalItemErrorDto::from(ProposalItemError {
        batch_ord: 1,
        proposal_id: Uuid::from_u128(2),
        reason: DraftRejection::Rule(LedgerError::NegativeCash {
            seq: 12,
            cash: Decimal::new(-123_456, 2),
        }),
    });
    assert_eq!(error.batch_ord, 1);
    assert_eq!(error.reason, Some(RejectionReason::NegativeCash));
    assert_eq!(error.seq, Some(12));
    assert!(!serde_json::to_string(&error).unwrap().contains("1234.56"));
}

#[test]
fn an_edited_draft_is_parsed_and_keeps_only_model_warnings() {
    let existing = vec![
        ProposalWarning::amount_recomputed(Decimal::ONE, Decimal::TWO),
        ProposalWarning::fee_in_asset("BNB"),
        ProposalWarning::with_text(ProposalWarningCode::LowConfidence, "made-up"),
    ];
    let input = UpdateProposalDraftInput {
        id: Uuid::from_u128(1).to_string(),
        event_type: "SELL".into(),
        asset: Some(" abc ".into()),
        quantity: Some("1.5".into()),
        price_usd: Some("2".into()),
        amount_usd: None,
        fee_usd: Some("0.1".into()),
        note: Some("made-up note".into()),
        reverses_seq: None,
        occurred_at: "2026-01-02T03:04:05Z".into(),
        to_asset: None,
        to_quantity: None,
    };
    let draft = draft_input(input, &existing).unwrap();
    assert_eq!(draft.event_type, EventType::Sell);
    assert_eq!(draft.asset.as_deref(), Some("abc"));
    assert_eq!(draft.quantity, Some(Decimal::new(15, 1)));
    assert_eq!(draft.amount_usd, None);
    assert_eq!(draft.fee_usd, Some(Decimal::new(1, 1)));
    let codes: Vec<_> = draft.warnings.iter().map(|warning| warning.code).collect();
    assert_eq!(
        codes,
        [
            ProposalWarningCode::FeeInAsset,
            ProposalWarningCode::LowConfidence
        ]
    );
}

#[test]
fn an_edited_draft_rejects_bad_numbers_types_and_times() {
    let valid = UpdateProposalDraftInput {
        id: Uuid::from_u128(1).to_string(),
        event_type: "DEPOSIT".into(),
        asset: None,
        quantity: None,
        price_usd: None,
        amount_usd: Some("100".into()),
        fee_usd: None,
        note: None,
        reverses_seq: None,
        occurred_at: "2026-01-02T03:04:05Z".into(),
        to_asset: None,
        to_quantity: None,
    };
    assert!(draft_input(valid.clone(), &[]).is_ok());
    for broken in [
        UpdateProposalDraftInput {
            event_type: "TELEPORT".into(),
            ..valid.clone()
        },
        UpdateProposalDraftInput {
            amount_usd: Some("1e3".into()),
            ..valid.clone()
        },
        UpdateProposalDraftInput {
            occurred_at: "tomorrow".into(),
            ..valid.clone()
        },
        UpdateProposalDraftInput {
            note: Some("a\u{202E}b".into()),
            ..valid.clone()
        },
    ] {
        assert_eq!(
            draft_input(broken, &[]).unwrap_err().kind,
            CommandErrorKind::InvalidQuery
        );
    }
}

#[test]
fn a_reversal_edit_without_amount_usd_normalizes_in_ledger_app() {
    let input = UpdateProposalDraftInput {
        id: Uuid::from_u128(2).to_string(),
        event_type: "REVERSAL".into(),
        asset: None,
        quantity: None,
        price_usd: None,
        amount_usd: None,
        fee_usd: None,
        note: Some("made-up correction".into()),
        reverses_seq: Some(3),
        occurred_at: "2026-01-02T03:04:05Z".into(),
        to_asset: None,
        to_quantity: None,
    };
    let draft = draft_input(input, &[]).unwrap();
    let (normalized, _) = ledger_app::normalize_draft(draft, ProposalSource::Mcp).unwrap();
    assert_eq!(normalized.event_type, EventType::Reversal);
    assert_eq!(normalized.amount_usd, Decimal::ZERO);
    assert_eq!(normalized.reverses_seq, Some(3));
}

#[test]
fn a_swap_proposal_dto_and_edit_draft_preserve_both_legs_and_fail_closed_on_price() {
    let mut proposal = made_up_proposal(0, vec![]);
    proposal.draft.event_type = EventType::Swap;
    proposal.draft.asset = Some("ETH".into());
    proposal.draft.quantity = Some(Decimal::new(5, 1));
    proposal.draft.price_usd = None;
    proposal.draft.amount_usd = Decimal::new(700, 0);
    proposal.draft.fee_usd = Decimal::new(25, 1);
    proposal.draft.to_asset = Some("BTC".into());
    proposal.draft.to_quantity = Some(Decimal::new(1996, 5));

    let dto = ProposalItemDto::from(proposal);
    assert_eq!(dto.event_type, "SWAP");
    assert_eq!(dto.to_asset.as_deref(), Some("BTC"));
    assert_eq!(dto.to_quantity.as_deref(), Some("0.01996"));
    assert_eq!(dto.price_usd, None);

    let edit = UpdateProposalDraftInput {
        id: Uuid::from_u128(3).to_string(),
        event_type: "SWAP".into(),
        asset: Some(" ETH ".into()),
        quantity: Some("0.5".into()),
        price_usd: None,
        amount_usd: Some("700".into()),
        fee_usd: Some("2.5".into()),
        note: None,
        reverses_seq: None,
        occurred_at: "2026-01-02T03:04:05Z".into(),
        to_asset: Some(" BTC ".into()),
        to_quantity: Some("0.01996".into()),
    };
    let parsed = draft_input(edit.clone(), &[]).unwrap();
    assert_eq!(parsed.event_type, EventType::Swap);
    assert_eq!(parsed.asset.as_deref(), Some("ETH"));
    assert_eq!(parsed.to_asset.as_deref(), Some("BTC"));
    assert_eq!(parsed.to_quantity, Some(Decimal::new(1996, 5)));
    assert_eq!(parsed.price_usd, None);

    let (normalized, _) = ledger_app::normalize_draft(parsed, ProposalSource::Mcp).unwrap();
    assert_eq!(normalized.asset.as_deref(), Some("ETH"));
    assert_eq!(normalized.to_asset.as_deref(), Some("BTC"));
    assert_eq!(normalized.amount_usd, Decimal::new(700, 0));

    let blank_to = draft_input(
        UpdateProposalDraftInput {
            to_asset: Some("   ".into()),
            to_quantity: Some("  ".into()),
            ..edit.clone()
        },
        &[],
    )
    .unwrap();
    assert_eq!((blank_to.to_asset, blank_to.to_quantity), (None, None));

    let bad_qty = draft_input(
        UpdateProposalDraftInput {
            to_quantity: Some("1e-2".into()),
            ..edit.clone()
        },
        &[],
    )
    .unwrap_err();
    assert_eq!(bad_qty.kind, CommandErrorKind::InvalidQuery);

    let priced = draft_input(
        UpdateProposalDraftInput {
            price_usd: Some("1400".into()),
            ..edit
        },
        &[],
    )
    .unwrap();
    let rejected = ledger_app::normalize_draft(priced, ProposalSource::Mcp).unwrap_err();
    let mapped = CommandError::from(AppError::Rejected(rejected));
    assert_eq!(mapped.kind, CommandErrorKind::Rejected);
    assert_eq!(mapped.reason, Some(RejectionReason::SwapPriceNotAllowed));
}
