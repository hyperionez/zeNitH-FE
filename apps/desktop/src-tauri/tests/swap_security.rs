use std::{fs, path::PathBuf, str::FromStr};

use chrono::{DateTime, Utc};
use ledger_app::{
    AppError, Clock, CsvPreset, DraftInput, DraftRejection, EventDraft, InMemoryLedgerStore,
    LedgerStore, ProposalSource, SaltSource, approve_proposal_batch, create_proposals, import_csv,
    normalize_draft, preview_event, record_event, update_proposal_draft, verify_history,
};
use ledger_core::{EventType, LedgerError};
use rust_decimal::Decimal;
use tauri::async_runtime::block_on;

struct FixedClock;

impl Clock for FixedClock {
    fn now(&self) -> DateTime<Utc> {
        parse_utc("2026-04-10T12:00:00Z")
    }
}

struct FixedSalt;

impl SaltSource for FixedSalt {
    fn next_salt(&self) -> Result<[u8; 32], AppError> {
        Ok([19; 32])
    }
}

fn manifest_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
}

fn read_text(path: PathBuf) -> String {
    fs::read_to_string(&path)
        .unwrap_or_else(|error| panic!("failed to read {}: {error}", path.display()))
}

fn parse_utc(text: &str) -> DateTime<Utc> {
    DateTime::parse_from_rfc3339(text)
        .unwrap_or_else(|error| panic!("invalid rfc3339 {text}: {error}"))
        .with_timezone(&Utc)
}

fn decimal(text: &str) -> Decimal {
    Decimal::from_str(text).unwrap_or_else(|error| panic!("invalid decimal {text}: {error}"))
}

fn base_swap_draft() -> EventDraft {
    EventDraft {
        event_type: EventType::Swap,
        asset: Some("AAA".into()),
        quantity: Some(decimal("1.25")),
        price_usd: None,
        amount_usd: decimal("500"),
        fee_usd: decimal("2.5"),
        note: None,
        reverses_seq: None,
        occurred_at: parse_utc("2026-04-05T10:00:00Z"),
        source: "manual".into(),
        to_asset: Some("BBB".into()),
        to_quantity: Some(decimal("0.5")),
    }
}

fn base_swap_proposal_input() -> DraftInput {
    DraftInput {
        event_type: EventType::Swap,
        asset: Some("AAA".into()),
        quantity: Some(decimal("1.25")),
        price_usd: None,
        amount_usd: Some(decimal("500")),
        fee_usd: Some(decimal("2.5")),
        note: None,
        reverses_seq: None,
        occurred_at: parse_utc("2026-04-05T10:00:00Z"),
        warnings: Vec::new(),
        to_asset: Some("BBB".into()),
        to_quantity: Some(decimal("0.5")),
    }
}

async fn seeded_store() -> InMemoryLedgerStore {
    let store = InMemoryLedgerStore::default();
    let deposit = EventDraft {
        event_type: EventType::Deposit,
        asset: None,
        quantity: None,
        price_usd: None,
        amount_usd: decimal("2000"),
        fee_usd: Decimal::ZERO,
        note: None,
        reverses_seq: None,
        occurred_at: parse_utc("2026-04-01T10:00:00Z"),
        source: "manual".into(),
        to_asset: None,
        to_quantity: None,
    };
    let buy = EventDraft {
        event_type: EventType::Buy,
        asset: Some("AAA".into()),
        quantity: Some(decimal("5")),
        price_usd: Some(decimal("200")),
        amount_usd: decimal("1000"),
        fee_usd: Decimal::ZERO,
        note: None,
        reverses_seq: None,
        occurred_at: parse_utc("2026-04-02T10:00:00Z"),
        source: "manual".into(),
        to_asset: None,
        to_quantity: None,
    };
    for draft in [deposit, buy] {
        if let Err(error) = record_event(&store, &FixedClock, &FixedSalt, draft).await {
            panic!("seed event failed: {error:?}");
        }
    }
    store
}

type ErrorCheck = fn(&LedgerError) -> bool;

fn assert_rule_rejection(result: Result<impl std::fmt::Debug, AppError>, check: ErrorCheck) {
    match result {
        Err(AppError::Rejected(DraftRejection::Rule(error)))
        | Err(AppError::ProposalRejected {
            rejection: DraftRejection::Rule(error),
            ..
        }) => {
            assert!(check(&error), "unexpected ledger rule error: {error:?}");
        }
        other => panic!("expected ledger rule rejection, got: {other:?}"),
    }
}

fn assert_draft_rule_rejection(
    result: Result<impl std::fmt::Debug, DraftRejection>,
    check: fn(&LedgerError) -> bool,
) {
    match result {
        Err(DraftRejection::Rule(error)) => {
            assert!(check(&error), "unexpected draft rule error: {error:?}");
        }
        other => panic!("expected draft rule rejection, got: {other:?}"),
    }
}

#[test]
fn cargo_manifest_and_lock_pin_all_backend_crates_to_v0_13_0_without_local_paths() {
    let manifest = read_text(manifest_dir().join("Cargo.toml"));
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
        let manifest_line = format!(
            "{package} = {{ git = \"https://github.com/hyperionez/zeNitH-BE\", tag = \"v0.13.0\" }}"
        );
        assert!(
            manifest.contains(&manifest_line),
            "Cargo.toml missing exact v0.13.0 pin for {package}"
        );
        let needle = format!("name = \"{package}\"");
        let start = lock
            .find(&needle)
            .unwrap_or_else(|| panic!("package {package} missing from Cargo.lock"));
        let block = &lock[start..lock.len().min(start + 280)];
        assert!(
            block.contains(
                "git+https://github.com/hyperionez/zeNitH-BE?tag=v0.13.0#7ba7fcaac22130a7321953036dc2f8488ee57741"
            ),
            "package {package} not pinned to v0.13.0 (7ba7fcaac22130a7321953036dc2f8488ee57741) in Cargo.lock: {block}"
        );
    }
    assert!(!lock.contains("portofolio-be"));
    assert!(!manifest.contains("path ="));
}

#[test]
fn bindings_expose_swap_contract_and_keep_proposal_privilege_fields_excluded() {
    let bindings = read_text(manifest_dir().join("..").join("src").join("bindings.ts"));

    let section = |declaration: &str| -> &str {
        let start = bindings
            .find(declaration)
            .unwrap_or_else(|| panic!("{declaration} missing from bindings.ts"));
        let tail = &bindings[start..];
        let end = tail
            .find('}')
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

    for reason in [
        "\"swap_fee_not_below_amount\"",
        "\"swap_cash_asset\"",
        "\"swap_same_asset\"",
        "\"swap_price_not_allowed\"",
    ] {
        assert!(
            bindings.contains(reason),
            "RejectionReason missing {reason}"
        );
    }
    assert!(bindings.contains("export type SwapRoleDto = \"outgoing\" | \"incoming\";"));

    let draft_in = section("export type EventDraftInput_Deserialize =");
    assert!(has_field(draft_in, "to_asset"));
    assert!(has_field(draft_in, "to_quantity"));

    let event_out = section("export type EventDto_Serialize =");
    assert!(has_field(event_out, "to_asset"));
    assert!(has_field(event_out, "to_quantity"));
    assert!(has_field(event_out, "hash_version"));

    let cost_basis = section("export type CostBasisPointDto_Serialize =");
    assert!(has_field(cost_basis, "swap_role"));
    assert!(has_field(cost_basis, "counter_asset"));

    let update_draft = section("export type UpdateProposalDraftInput_Deserialize =");
    assert!(has_field(update_draft, "to_asset"));
    assert!(has_field(update_draft, "to_quantity"));
    assert!(!has_field(update_draft, "source"));
    assert!(!has_field(update_draft, "status"));
}

#[test]
fn tauri_dto_and_proposals_enforce_strict_symbol_decimal_and_fail_closed_price_boundaries() {
    let dto_source = read_text(manifest_dir().join("src").join("dto").join("mod.rs"));
    assert!(dto_source.contains("const MAX_ASSET_CHARS: usize = 20;"));
    assert!(dto_source.contains("to_asset: asset_symbol(input.to_asset)?"));
    assert!(
        dto_source
            .contains("to_quantity: parse_optional_decimal(\"to_quantity\", input.to_quantity)?")
    );
    assert!(
        dto_source.contains("price_usd: parse_optional_decimal(\"price_usd\", input.price_usd)?")
    );
    assert!(dto_source.contains("byte.is_ascii_digit() || byte == b'.' || byte == b'-'"));

    let proposals_source = read_text(manifest_dir().join("src").join("proposals").join("mod.rs"));
    assert!(
        proposals_source.contains("price_usd: optional_decimal(\"price_usd\", input.price_usd)?")
    );
    assert!(
        proposals_source
            .contains("to_quantity: optional_decimal(\"to_quantity\", input.to_quantity)?")
    );

    let error_source = read_text(manifest_dir().join("src").join("error.rs"));
    for variant in [
        "LedgerError::SwapFeeNotBelowAmount",
        "LedgerError::SwapCashAsset",
        "LedgerError::SwapSameAsset",
        "LedgerError::SwapPriceNotAllowed",
    ] {
        assert!(
            error_source.contains(variant),
            "error.rs missing mapping for {variant}"
        );
    }
}

#[test]
fn non_swap_events_reject_injected_to_asset_or_to_quantity() {
    block_on(async {
        let store = seeded_store().await;
        let samples = [
            EventDraft {
                event_type: EventType::Buy,
                asset: Some("AAA".into()),
                quantity: Some(decimal("1")),
                price_usd: Some(decimal("100")),
                amount_usd: decimal("100"),
                fee_usd: Decimal::ZERO,
                note: None,
                reverses_seq: None,
                occurred_at: parse_utc("2026-04-05T10:00:00Z"),
                source: "manual".into(),
                to_asset: Some("BBB".into()),
                to_quantity: None,
            },
            EventDraft {
                event_type: EventType::Sell,
                asset: Some("AAA".into()),
                quantity: Some(decimal("1")),
                price_usd: Some(decimal("100")),
                amount_usd: decimal("100"),
                fee_usd: Decimal::ZERO,
                note: None,
                reverses_seq: None,
                occurred_at: parse_utc("2026-04-05T10:00:00Z"),
                source: "manual".into(),
                to_asset: None,
                to_quantity: Some(decimal("1")),
            },
            EventDraft {
                event_type: EventType::Deposit,
                asset: None,
                quantity: None,
                price_usd: None,
                amount_usd: decimal("50"),
                fee_usd: Decimal::ZERO,
                note: None,
                reverses_seq: None,
                occurred_at: parse_utc("2026-04-05T10:00:00Z"),
                source: "manual".into(),
                to_asset: Some("BBB".into()),
                to_quantity: Some(decimal("1")),
            },
            EventDraft {
                event_type: EventType::Withdraw,
                asset: None,
                quantity: None,
                price_usd: None,
                amount_usd: decimal("50"),
                fee_usd: Decimal::ZERO,
                note: None,
                reverses_seq: None,
                occurred_at: parse_utc("2026-04-05T10:00:00Z"),
                source: "manual".into(),
                to_asset: Some("BBB".into()),
                to_quantity: None,
            },
            EventDraft {
                event_type: EventType::Airdrop,
                asset: Some("CCC".into()),
                quantity: Some(decimal("2")),
                price_usd: Some(decimal("5")),
                amount_usd: decimal("10"),
                fee_usd: Decimal::ZERO,
                note: Some("made-up".into()),
                reverses_seq: None,
                occurred_at: parse_utc("2026-04-05T10:00:00Z"),
                source: "manual".into(),
                to_asset: Some("BBB".into()),
                to_quantity: Some(decimal("1")),
            },
        ];

        for draft in samples {
            assert_rule_rejection(
                preview_event(&store, &FixedClock, draft.clone()).await,
                |error| matches!(error, LedgerError::InvalidEvent { .. }),
            );
            assert_rule_rejection(
                record_event(&store, &FixedClock, &FixedSalt, draft).await,
                |error| matches!(error, LedgerError::InvalidEvent { .. }),
            );
        }
    });
}

#[test]
fn swap_rejects_cash_asset_self_swap_excessive_fee_and_injected_price_usd() {
    block_on(async {
        let store = seeded_store().await;

        let usdt_from = EventDraft {
            asset: Some("USDT".into()),
            ..base_swap_draft()
        };
        let usdt_to = EventDraft {
            to_asset: Some("USDT".into()),
            ..base_swap_draft()
        };
        for draft in [usdt_from, usdt_to] {
            assert_rule_rejection(
                preview_event(&store, &FixedClock, draft.clone()).await,
                |error| matches!(error, LedgerError::SwapCashAsset { .. }),
            );
            assert_rule_rejection(
                record_event(&store, &FixedClock, &FixedSalt, draft).await,
                |error| matches!(error, LedgerError::SwapCashAsset { .. }),
            );
        }

        let same_asset = EventDraft {
            asset: Some("AAA".into()),
            to_asset: Some("AAA".into()),
            ..base_swap_draft()
        };
        assert_rule_rejection(
            preview_event(&store, &FixedClock, same_asset.clone()).await,
            |error| matches!(error, LedgerError::SwapSameAsset { .. }),
        );
        assert_rule_rejection(
            record_event(&store, &FixedClock, &FixedSalt, same_asset).await,
            |error| matches!(error, LedgerError::SwapSameAsset { .. }),
        );

        for fee in ["500", "500.00000001", "999"] {
            let bad_fee = EventDraft {
                fee_usd: decimal(fee),
                ..base_swap_draft()
            };
            assert_rule_rejection(
                preview_event(&store, &FixedClock, bad_fee.clone()).await,
                |error| matches!(error, LedgerError::SwapFeeNotBelowAmount { .. }),
            );
            assert_rule_rejection(
                record_event(&store, &FixedClock, &FixedSalt, bad_fee).await,
                |error| matches!(error, LedgerError::SwapFeeNotBelowAmount { .. }),
            );
        }

        let negative_fee = EventDraft {
            fee_usd: decimal("-0.01"),
            ..base_swap_draft()
        };
        assert_rule_rejection(
            preview_event(&store, &FixedClock, negative_fee).await,
            |error| matches!(error, LedgerError::InvalidEvent { .. }),
        );

        for injected_price in ["0", "0.01", "400"] {
            let bad_price = EventDraft {
                price_usd: Some(decimal(injected_price)),
                ..base_swap_draft()
            };
            assert_rule_rejection(
                preview_event(&store, &FixedClock, bad_price.clone()).await,
                |error| matches!(error, LedgerError::SwapPriceNotAllowed { .. }),
            );
            assert_rule_rejection(
                record_event(&store, &FixedClock, &FixedSalt, bad_price).await,
                |error| matches!(error, LedgerError::SwapPriceNotAllowed { .. }),
            );
        }
    });
}

#[test]
fn swap_rejects_malformed_symbols_invalid_quantities_excess_precision_and_overflow() {
    block_on(async {
        let store = seeded_store().await;

        let bad_symbols = [
            "",
            "   ",
            "AAAAAAAAAAAAAAAAAAAAA",
            "AA BB",
            "BBB;DROP",
            "<script>",
            "BBB\0",
            "BBB\n",
            "BBB\u{200B}",
            "bbb",
        ];
        for symbol in bad_symbols {
            let bad_to = EventDraft {
                to_asset: Some(symbol.into()),
                ..base_swap_draft()
            };
            let result = preview_event(&store, &FixedClock, bad_to).await;
            assert!(
                result.is_err(),
                "expected bad to_asset {symbol:?} to be rejected"
            );
        }

        for bad_qty in [
            decimal("0"),
            decimal("-1"),
            decimal("-0.000000000000000001"),
        ] {
            let draft = EventDraft {
                to_quantity: Some(bad_qty),
                ..base_swap_draft()
            };
            assert_rule_rejection(preview_event(&store, &FixedClock, draft).await, |error| {
                matches!(error, LedgerError::InvalidEvent { .. })
            });
        }

        let over_18_decimals = EventDraft {
            to_quantity: Some(decimal("0.0000000000000000001")),
            ..base_swap_draft()
        };
        let precision_result =
            record_event(&store, &FixedClock, &FixedSalt, over_18_decimals).await;
        assert!(
            matches!(
                precision_result,
                Err(AppError::Rejected(DraftRejection::Format(_)))
                    | Err(AppError::Rejected(DraftRejection::Rule(_)))
            ),
            "expected >18 decimal to_quantity rejection, got {precision_result:?}"
        );

        let over_8_usd_decimals = EventDraft {
            amount_usd: decimal("500.000000001"),
            ..base_swap_draft()
        };
        let usd_precision_result =
            record_event(&store, &FixedClock, &FixedSalt, over_8_usd_decimals).await;
        assert!(
            matches!(
                usd_precision_result,
                Err(AppError::Rejected(DraftRejection::Format(_)))
                    | Err(AppError::Rejected(DraftRejection::Rule(_)))
            ),
            "expected >8 decimal amount_usd rejection, got {usd_precision_result:?}"
        );

        let over_held = EventDraft {
            quantity: Some(decimal("5.000000000000000001")),
            ..base_swap_draft()
        };
        assert_rule_rejection(
            preview_event(&store, &FixedClock, over_held).await,
            |error| matches!(error, LedgerError::InsufficientQuantity { .. }),
        );

        let overflow = EventDraft {
            amount_usd: Decimal::MAX,
            fee_usd: Decimal::ZERO,
            ..base_swap_draft()
        };
        let overflow_result = preview_event(&store, &FixedClock, overflow).await;
        assert!(
            matches!(
                overflow_result,
                Err(AppError::Rejected(DraftRejection::Rule(
                    LedgerError::AmountOverflow { .. }
                ))) | Err(AppError::Rejected(DraftRejection::Format(_)))
            ),
            "expected overflow or format rejection without panic, got {overflow_result:?}"
        );
    });
}

#[test]
fn proposal_edit_and_approval_paths_enforce_fail_closed_swap_rules() {
    block_on(async {
        let store = seeded_store().await;

        let injected_price = DraftInput {
            price_usd: Some(decimal("400")),
            ..base_swap_proposal_input()
        };
        assert_draft_rule_rejection(
            normalize_draft(injected_price, ProposalSource::Mcp),
            |error| matches!(error, LedgerError::SwapPriceNotAllowed { .. }),
        );

        let same_asset = DraftInput {
            asset: Some("AAA".into()),
            to_asset: Some("AAA".into()),
            ..base_swap_proposal_input()
        };
        assert_draft_rule_rejection(normalize_draft(same_asset, ProposalSource::Mcp), |error| {
            matches!(error, LedgerError::SwapSameAsset { .. })
        });

        let cash_asset = DraftInput {
            to_asset: Some("USDT".into()),
            ..base_swap_proposal_input()
        };
        assert_draft_rule_rejection(normalize_draft(cash_asset, ProposalSource::Mcp), |error| {
            matches!(error, LedgerError::SwapCashAsset { .. })
        });

        let lowercase_same_smuggle = DraftInput {
            asset: Some("aaa".into()),
            to_asset: Some("AAA".into()),
            ..base_swap_proposal_input()
        };
        assert_draft_rule_rejection(
            normalize_draft(lowercase_same_smuggle, ProposalSource::Mcp),
            |error| matches!(error, LedgerError::InvalidEvent { .. }),
        );

        let lowercase_usdt_smuggle = DraftInput {
            to_asset: Some("usdt".into()),
            ..base_swap_proposal_input()
        };
        assert_draft_rule_rejection(
            normalize_draft(lowercase_usdt_smuggle, ProposalSource::Mcp),
            |error| matches!(error, LedgerError::InvalidEvent { .. }),
        );

        let fee_eq_amount = DraftInput {
            fee_usd: Some(decimal("500")),
            ..base_swap_proposal_input()
        };
        assert_draft_rule_rejection(
            normalize_draft(fee_eq_amount, ProposalSource::Mcp),
            |error| matches!(error, LedgerError::SwapFeeNotBelowAmount { .. }),
        );

        let batch = create_proposals(
            &store,
            &FixedClock,
            ProposalSource::Mcp,
            "made-up swap proposal",
            vec![base_swap_proposal_input()],
        )
        .await
        .unwrap_or_else(|error| panic!("create swap proposal failed: {error:?}"));
        let proposal_id = batch.proposals[0].id;

        let abusive_cases: [(DraftInput, ErrorCheck); 6] = [
            (
                DraftInput {
                    price_usd: Some(decimal("123")),
                    ..base_swap_proposal_input()
                },
                |error| matches!(error, LedgerError::SwapPriceNotAllowed { .. }),
            ),
            (
                DraftInput {
                    to_asset: Some("USDT".into()),
                    ..base_swap_proposal_input()
                },
                |error| matches!(error, LedgerError::SwapCashAsset { .. }),
            ),
            (
                DraftInput {
                    to_asset: Some("AAA".into()),
                    ..base_swap_proposal_input()
                },
                |error| matches!(error, LedgerError::SwapSameAsset { .. }),
            ),
            (
                DraftInput {
                    to_asset: Some("aaa".into()),
                    ..base_swap_proposal_input()
                },
                |error| matches!(error, LedgerError::InvalidEvent { .. }),
            ),
            (
                DraftInput {
                    fee_usd: Some(decimal("500")),
                    ..base_swap_proposal_input()
                },
                |error| matches!(error, LedgerError::SwapFeeNotBelowAmount { .. }),
            ),
            (
                DraftInput {
                    event_type: EventType::Buy,
                    price_usd: Some(decimal("200")),
                    amount_usd: None,
                    to_asset: Some("BBB".into()),
                    to_quantity: Some(decimal("0.5")),
                    ..base_swap_proposal_input()
                },
                |error| matches!(error, LedgerError::InvalidEvent { .. }),
            ),
        ];
        for (abusive, check) in abusive_cases {
            assert_rule_rejection(
                update_proposal_draft(&store, &FixedClock, proposal_id, abusive).await,
                check,
            );
        }

        let approved = approve_proposal_batch(&store, &FixedClock, &FixedSalt, batch.batch_id)
            .await
            .unwrap_or_else(|error| panic!("approve valid swap proposal failed: {error:?}"));
        assert_eq!(approved.events.len(), 1);
        assert_eq!(approved.events[0].hash_version, 2);
        assert_eq!(approved.events[0].event.price_usd, None);

        let post_decision_mutation =
            update_proposal_draft(&store, &FixedClock, proposal_id, base_swap_proposal_input())
                .await;
        assert!(
            matches!(
                post_decision_mutation,
                Err(AppError::ProposalConflict { .. })
            ),
            "expected post-approval edit conflict, got {post_decision_mutation:?}"
        );

        let verified = verify_history(&store).await;
        assert!(verified.is_ok(), "history check failed: {verified:?}");
        let stored_events = store
            .load_all()
            .await
            .unwrap_or_else(|error| panic!("load_all failed: {error:?}"));
        assert_eq!(stored_events.len(), 3);
    });
}

#[test]
fn csv_zenith_import_rejects_abusive_swap_rows() {
    block_on(async {
        let store = seeded_store().await;
        for csv in [
            "occurred_at,event_type,asset,quantity,price_usd,amount_usd,fee_usd,to_asset,to_quantity,note\n2026-04-05T10:00:00Z,SWAP,AAA,1,100,500,1,BBB,0.5,\n",
            "occurred_at,event_type,asset,quantity,price_usd,amount_usd,fee_usd,to_asset,to_quantity,note\n2026-04-05T10:00:00Z,SWAP,USDT,1,,500,1,BBB,0.5,\n",
            "occurred_at,event_type,asset,quantity,price_usd,amount_usd,fee_usd,to_asset,to_quantity,note\n2026-04-05T10:00:00Z,SWAP,AAA,1,,500,1,AAA,0.5,\n",
            "occurred_at,event_type,asset,quantity,price_usd,amount_usd,fee_usd,to_asset,to_quantity,note\n2026-04-05T10:00:00Z,SWAP,AAA,1,,500,500,BBB,0.5,\n",
        ] {
            let result = import_csv(&store, &FixedClock, csv.as_bytes(), CsvPreset::Zenith).await;
            assert!(
                matches!(result, Err(AppError::Import(_))),
                "expected abusive swap CSV row rejection, got {result:?}"
            );
        }
    });
}
