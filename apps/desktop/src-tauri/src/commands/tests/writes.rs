use super::*;

#[test]
fn preview_matches_the_summary_after_record() {
    block_on(async {
        let store = sample_store().await;
        let before = summary(&store).await.unwrap();
        let draft = input("BUY", Some("SOL"), Some("2"), Some("50"), "100");
        let previewed = preview(&store, &FixedClock, draft.clone()).await.unwrap();
        assert_eq!(previewed.before, before);
        assert_eq!(store.load_all().await.unwrap().len(), 3);

        let stored = record_input(&store, draft).await.unwrap();
        let after = summary(&store).await.unwrap();
        assert_eq!(stored.seq, 4);
        assert_eq!(previewed.after.head_seq, None);
        assert_eq!(previewed.after.head_chain_hash, None);
        assert_eq!(after.head_seq, Some(4));
        assert_eq!(
            previewed.delta,
            SummaryDeltaDto {
                cash: "-100".into(),
                capital: "0".into(),
                realized_pnl: "0".into(),
                positions: vec![PositionDeltaDto {
                    asset: "SOL".into(),
                    quantity: "2".into(),
                    cost: "100".into(),
                }],
            }
        );
        assert_eq!(
            previewed,
            PreviewDto {
                before,
                after: SummaryDto {
                    head_seq: None,
                    head_chain_hash: None,
                    ..after
                },
                delta: previewed.delta.clone(),
            }
        );
    });
}

#[test]
fn rule_rejections_carry_their_reason_and_the_failing_seq() {
    block_on(async {
        let store = sample_store().await;
        for (draft, reason) in [
            (
                input("WITHDRAW", None, None, None, "400"),
                RejectionReason::NegativeCash,
            ),
            (
                input("SELL", Some("ETH"), Some("1"), Some("1000"), "1000"),
                RejectionReason::InsufficientQuantity,
            ),
            (
                input("DEPOSIT", Some("ETH"), None, None, "10"),
                RejectionReason::InvalidEvent,
            ),
        ] {
            assert_rejected(
                preview(&store, &FixedClock, draft.clone()).await,
                reason,
                4,
                4,
            );
            assert_rejected(record_input(&store, draft).await, reason, 4, 4);
        }
        assert_rejected(
            reverse_with(&store, 99, "manual").await,
            RejectionReason::TargetNotFound,
            4,
            4,
        );
        assert_rejected(
            reversal_preview(&store, &FixedClock, 1, "made-up".into()).await,
            RejectionReason::NegativeCash,
            2,
            4,
        );
        assert_rejected(
            reverse_with(&store, 1, "manual").await,
            RejectionReason::NegativeCash,
            2,
            4,
        );
        assert_eq!(store.load_all().await.unwrap().len(), 3);

        reverse_with(&store, 3, "manual").await.unwrap();
        assert_rejected(
            reverse_with(&store, 3, "manual").await,
            RejectionReason::AlreadyReversed,
            5,
            5,
        );
        assert_rejected(
            reverse_with(&store, 4, "manual").await,
            RejectionReason::CannotReverseReversal,
            5,
            5,
        );
    });
}

#[test]
fn unhashable_amount_is_a_format_rejection() {
    block_on(async {
        let store = InMemoryLedgerStore::default();
        let draft = input("DEPOSIT", None, None, None, "79228162514264337593543950335");
        let previewed = preview(&store, &FixedClock, draft.clone())
            .await
            .map(|_| ());
        let recorded = record_input(&store, draft).await.map(|_| ());
        for result in [previewed, recorded] {
            let error = result.unwrap_err();
            assert_eq!(error.kind, CommandErrorKind::Rejected);
            assert_eq!(error.reason, Some(RejectionReason::InvalidFormat));
            assert_eq!(error.seq, None);
            assert_eq!(error.new_seq, Some(1));
        }
        assert!(store.load_all().await.unwrap().is_empty());
    });
}

#[test]
fn sources_outside_the_allow_list_store_nothing() {
    block_on(async {
        let store = sample_store().await;
        for source in ["test", "MANUAL", ""] {
            let draft = EventDraftInput {
                source: source.into(),
                ..input("DEPOSIT", None, None, None, "10")
            };
            let recorded = record_input(&store, draft).await.unwrap_err();
            let reversed = reverse_with(&store, 3, source).await.unwrap_err();
            for error in [recorded, reversed] {
                assert_eq!(error.kind, CommandErrorKind::InvalidQuery);
                assert_eq!(error.new_seq, None);
            }
        }
        assert_eq!(store.load_all().await.unwrap().len(), 3);
        for source in ["manual", "bybit", "legacy"] {
            let draft = EventDraftInput {
                source: source.into(),
                ..input("DEPOSIT", None, None, None, "10")
            };
            assert_eq!(
                record_input(&store, draft).await.unwrap().source.as_deref(),
                Some(source)
            );
        }
    });
}

#[test]
fn recorded_event_keeps_decimal_strings_and_utc_time() {
    block_on(async {
        let store = sample_store().await;
        let stored = record_input(
            &store,
            EventDraftInput {
                occurred_at: "2026-01-05T07:00:00+07:00".into(),
                note: Some("  made up  ".into()),
                ..input("BUY", Some("SOL"), Some("0.1"), Some("0.3"), "0.03")
            },
        )
        .await
        .unwrap();
        assert_eq!(stored.quantity.as_deref(), Some("0.1"));
        assert_eq!(stored.price_usd.as_deref(), Some("0.3"));
        assert_eq!(stored.amount_usd, "0.03");
        assert_eq!(stored.note.as_deref(), Some("made up"));
        assert_eq!(
            stored.occurred_at.as_deref(),
            Some("2026-01-05T00:00:00.000000Z")
        );
        assert_eq!(summary(&store).await.unwrap().cash, "299.97");
    });
}

#[test]
fn reversal_note_over_the_limit_is_rejected_before_the_store() {
    block_on(async {
        let store = sample_store().await;
        let long = "x".repeat(dto::MAX_NOTE_CHARS + 1);
        let error = reversal_preview(&store, &FixedClock, 3, long.clone())
            .await
            .unwrap_err();
        assert_eq!(error.kind, CommandErrorKind::InvalidQuery);
        let error = reverse(
            &store,
            &FixedClock,
            &FixedSalt,
            &empty_cache(),
            3,
            long,
            "manual".into(),
        )
        .await
        .unwrap_err();
        assert_eq!(error.message, "note must be at most 500 characters");
        assert_eq!(store.load_all().await.unwrap().len(), 3);
    });
}

#[test]
fn reverse_event_stores_a_zero_amount_reversal() {
    block_on(async {
        let store = sample_store().await;
        let previewed = reversal_preview(&store, &FixedClock, 3, "made-up".into())
            .await
            .unwrap();
        assert_eq!(previewed.after.cash, "400");
        assert_eq!(previewed.delta.cash, "100");
        assert_eq!(
            previewed.delta.positions,
            vec![PositionDeltaDto {
                asset: "BTC".into(),
                quantity: "-0.001".into(),
                cost: "-100".into(),
            }]
        );
        let stored = reverse_with(&store, 3, "manual").await.unwrap();
        assert_eq!(stored.seq, 4);
        assert_eq!(stored.event_type, "REVERSAL");
        assert_eq!(stored.amount_usd, "0");
        assert_eq!(stored.fee_usd, "0");
        assert_eq!(stored.reverses_seq, Some(3));
        assert_eq!(stored.note.as_deref(), Some("made-up mistake"));
        assert_eq!(
            stored.occurred_at.as_deref(),
            Some("2026-02-01T00:00:00.000000Z")
        );
        assert_eq!(summary(&store).await.unwrap().cash, "400");
        assert_eq!(event(&store, 3).await.unwrap().reversed_by, Some(4));
    });
}

#[test]
fn successful_writes_clear_the_cached_verification() {
    block_on(async {
        let store = sample_store().await;
        let checked = verification(&store, at("2026-02-02T00:00:00Z"))
            .await
            .unwrap();
        let cache = RwLock::new(Some(checked.clone()));
        let rejected = input("WITHDRAW", None, None, None, "400");
        record(&store, &FixedClock, &FixedSalt, &cache, rejected)
            .await
            .unwrap_err();
        assert_eq!(*cache.read().await, Some(checked.clone()));

        let deposit = input("DEPOSIT", None, None, None, "10");
        record(&store, &FixedClock, &FixedSalt, &cache, deposit)
            .await
            .unwrap();
        assert_eq!(*cache.read().await, None);

        *cache.write().await = Some(checked);
        reverse(
            &store,
            &FixedClock,
            &FixedSalt,
            &cache,
            4,
            "made-up".into(),
            "manual".into(),
        )
        .await
        .unwrap();
        assert_eq!(*cache.read().await, None);
    });
}

#[test]
fn writes_refused_for_tampering_clear_the_cached_verification() {
    block_on(async {
        let store = sample_store().await;
        let checked = verification(&store, at("2026-02-02T00:00:00Z"))
            .await
            .unwrap();
        let mut forged: StoredEvent = store.load_all().await.unwrap().pop().unwrap();
        forged.event.seq = 4;
        store.append_with(move |_| Ok(forged)).await.unwrap();
        let cache = RwLock::new(Some(checked.clone()));

        let deposit = input("DEPOSIT", None, None, None, "10");
        let error = record(&store, &FixedClock, &FixedSalt, &cache, deposit)
            .await
            .unwrap_err();
        assert_eq!(error.kind, CommandErrorKind::Tampered);
        assert_eq!(*cache.read().await, None);

        *cache.write().await = Some(checked);
        let error = reverse(
            &store,
            &FixedClock,
            &FixedSalt,
            &cache,
            2,
            "made-up".into(),
            "manual".into(),
        )
        .await
        .unwrap_err();
        assert_eq!(error.kind, CommandErrorKind::Tampered);
        assert_eq!(*cache.read().await, None);
    });
}

#[test]
fn password_never_appears_in_debug_output() {
    let credentials = FakeCredentials::holding("made-up-secret");
    let read = credentials.read_password().unwrap();
    assert!(!format!("{read:?}").contains("made-up-secret"));
    let incoming = Some(SecretString::from("made-up-incoming".to_owned()));
    assert!(!format!("{incoming:?}").contains("made-up-incoming"));
    assert_eq!(
        read.as_ref().map(ExposeSecret::expose_secret),
        Some("made-up-secret")
    );
}

#[test]
fn reversal_drafts_are_refused_by_record_and_preview() {
    block_on(async {
        let store = sample_store().await;
        let draft = EventDraftInput {
            note: Some("made-up".into()),
            ..input("REVERSAL", None, None, None, "0")
        };
        for error in [
            preview(&store, &FixedClock, draft.clone())
                .await
                .map(|_| ())
                .unwrap_err(),
            record_input(&store, draft).await.map(|_| ()).unwrap_err(),
        ] {
            assert_eq!(error.kind, CommandErrorKind::InvalidQuery);
            assert_eq!(
                error.message,
                "event_type REVERSAL is recorded only through reverse_event"
            );
        }
        assert_eq!(event_count(&store).await, 3);
    });
}

#[test]
fn occurred_at_outside_the_clock_window_stores_nothing() {
    block_on(async {
        let store = sample_store().await;
        let at = |occurred_at: &str| EventDraftInput {
            occurred_at: occurred_at.into(),
            ..input("DEPOSIT", None, None, None, "10")
        };
        for occurred_at in ["2009-01-02T23:59:59Z", "2026-02-02T00:00:01Z"] {
            for error in [
                preview(&store, &FixedClock, at(occurred_at))
                    .await
                    .map(|_| ())
                    .unwrap_err(),
                record_input(&store, at(occurred_at))
                    .await
                    .map(|_| ())
                    .unwrap_err(),
            ] {
                assert_eq!(error.kind, CommandErrorKind::InvalidQuery);
                assert_eq!(error.message, "occurred_at is out of range");
                assert_eq!(error.new_seq, None);
            }
        }
        assert_eq!(event_count(&store).await, 3);
        let latest = at("2026-02-02T00:00:00Z");
        preview(&store, &FixedClock, latest.clone()).await.unwrap();
        record_input(&store, latest).await.unwrap();
        assert_eq!(event_count(&store).await, 4);
    });
}

#[test]
fn a_stale_preview_does_not_let_a_record_spend_cash_twice() {
    block_on(async {
        let store = sample_store().await;
        let withdraw = input("WITHDRAW", None, None, None, "250");
        let previewed = preview(&store, &FixedClock, withdraw.clone())
            .await
            .unwrap();
        assert_eq!(previewed.after.cash, "50");

        record_input(&store, input("WITHDRAW", None, None, None, "100"))
            .await
            .unwrap();
        assert_rejected(
            record_input(&store, withdraw).await,
            RejectionReason::NegativeCash,
            5,
            5,
        );
        assert_eq!(event_count(&store).await, 4);
        assert_eq!(summary(&store).await.unwrap().cash, "200");
    });
}

#[test]
fn reversal_preview_of_an_already_reversed_event_is_rejected() {
    block_on(async {
        let store = sample_store().await;
        reverse_with(&store, 3, "manual").await.unwrap();
        assert_rejected(
            reversal_preview(&store, &FixedClock, 3, "made-up again".into()).await,
            RejectionReason::AlreadyReversed,
            5,
            5,
        );
        assert_eq!(event_count(&store).await, 4);
    });
}

#[test]
fn blank_reversal_note_is_rejected_before_the_store() {
    block_on(async {
        let store = sample_store().await;
        for blank in ["", "   ", "\n\t "] {
            let previewed = reversal_preview(&store, &FixedClock, 99, blank.into())
                .await
                .unwrap_err();
            let reversed = reverse(
                &store,
                &FixedClock,
                &FixedSalt,
                &empty_cache(),
                99,
                blank.into(),
                "manual".into(),
            )
            .await
            .unwrap_err();
            for error in [previewed, reversed] {
                assert_eq!(error.kind, CommandErrorKind::InvalidQuery);
                assert_eq!(error.message, "note is required for a reversal");
                assert_eq!((error.reason, error.new_seq), (None, None));
            }
        }
        assert_eq!(event_count(&store).await, 3);
    });
}

#[test]
fn invalid_asset_or_note_stores_nothing() {
    block_on(async {
        let store = sample_store().await;
        for draft in [
            input("BUY", Some("B\u{200B}TC"), Some("1"), Some("10"), "10"),
            EventDraftInput {
                note: Some("made\u{202E}up".into()),
                ..input("DEPOSIT", None, None, None, "10")
            },
        ] {
            let error = record_input(&store, draft).await.unwrap_err();
            assert_eq!(error.kind, CommandErrorKind::InvalidQuery);
        }
        let error = reverse(
            &store,
            &FixedClock,
            &FixedSalt,
            &empty_cache(),
            3,
            "made\u{0}up".into(),
            "manual".into(),
        )
        .await
        .unwrap_err();
        assert_eq!(error.kind, CommandErrorKind::InvalidQuery);
        let listed = event_page(
            &store,
            EventFilterInput {
                asset: Some("ВТС".into()),
                ..Default::default()
            },
            1,
            10,
        )
        .await
        .unwrap_err();
        assert_eq!(listed.kind, CommandErrorKind::InvalidQuery);
        assert_eq!(event_count(&store).await, 3);
    });
}

#[test]
fn trade_amount_uses_the_ledger_rule_and_rejects_non_positive_input() {
    for (quantity, price, amount) in [
        ("2.500000000000000001", "48.9", Some("122.25")),
        (" 0.004321 ", "51234.7", Some("221.3851387")),
        ("0.00000001", "0.5", Some("0")),
        ("0", "48.9", None),
        ("-1", "48.9", None),
        ("1,5", "48.9", None),
        ("", "48.9", None),
        ("1", "", None),
    ] {
        assert_eq!(
            trade_amount_text(quantity, price).as_deref(),
            amount,
            "{quantity} x {price}"
        );
    }
}

fn swap_input(
    from_asset: &str,
    quantity: &str,
    to_asset: &str,
    to_quantity: &str,
    amount_usd: &str,
    fee_usd: &str,
) -> EventDraftInput {
    EventDraftInput {
        event_type: "SWAP".into(),
        asset: Some(from_asset.into()),
        quantity: Some(quantity.into()),
        price_usd: None,
        amount_usd: amount_usd.into(),
        fee_usd: fee_usd.into(),
        note: None,
        occurred_at: "2026-01-04T10:00:00Z".into(),
        source: "manual".into(),
        to_asset: Some(to_asset.into()),
        to_quantity: Some(to_quantity.into()),
    }
}

#[test]
fn swap_preview_record_filter_and_reversal_preserve_legs_order_and_hash_v2() {
    block_on(async {
        let store = sample_store().await;
        let swap = swap_input("ETH", "0.5", "ADA", "400", "700", "2.5");
        let previewed = preview(&store, &FixedClock, swap.clone()).await.unwrap();
        assert_eq!(previewed.delta.cash, "0");
        assert_eq!(previewed.delta.capital, "0");
        assert_eq!(previewed.delta.realized_pnl, "97.5");
        assert_eq!(
            previewed.delta.positions,
            vec![
                PositionDeltaDto {
                    asset: "ETH".into(),
                    quantity: "-0.5".into(),
                    cost: "-600".into(),
                },
                PositionDeltaDto {
                    asset: "ADA".into(),
                    quantity: "400".into(),
                    cost: "697.5".into(),
                },
            ]
        );

        let recorded = record_input(&store, swap).await.unwrap();
        assert_eq!(recorded.seq, 4);
        assert_eq!(recorded.event_type, "SWAP");
        assert_eq!(recorded.asset.as_deref(), Some("ETH"));
        assert_eq!(recorded.quantity.as_deref(), Some("0.5"));
        assert_eq!(recorded.price_usd, None);
        assert_eq!(recorded.to_asset.as_deref(), Some("ADA"));
        assert_eq!(recorded.to_quantity.as_deref(), Some("400"));
        assert_eq!(recorded.hash_version, 2);

        let filtered = event_page(
            &store,
            EventFilterInput {
                asset: Some("ada".into()),
                ..Default::default()
            },
            1,
            10,
        )
        .await
        .unwrap();
        assert_eq!(filtered.total, 1);
        assert_eq!(filtered.items[0].seq, 4);

        let rev_preview = reversal_preview(&store, &FixedClock, 4, "undo swap".into())
            .await
            .unwrap();
        assert_eq!(rev_preview.delta.cash, "0");
        assert_eq!(rev_preview.delta.realized_pnl, "-97.5");
        assert_eq!(
            rev_preview.delta.positions,
            vec![
                PositionDeltaDto {
                    asset: "ADA".into(),
                    quantity: "-400".into(),
                    cost: "-697.5".into(),
                },
                PositionDeltaDto {
                    asset: "ETH".into(),
                    quantity: "0.5".into(),
                    cost: "600".into(),
                },
            ]
        );
        let reversed = reverse_with(&store, 4, "manual").await.unwrap();
        assert_eq!(reversed.reverses_seq, Some(4));
        assert_eq!(reversed.hash_version, 2);
    });
}

#[test]
fn swap_rule_rejections_map_and_serialize_all_four_reasons() {
    block_on(async {
        let store = sample_store().await;
        let cases = [
            (
                swap_input("ETH", "0.5", "BTC", "0.01", "500", "500"),
                RejectionReason::SwapFeeNotBelowAmount,
                "swap_fee_not_below_amount",
            ),
            (
                swap_input("ETH", "0.5", "USDT", "500", "500", "1"),
                RejectionReason::SwapCashAsset,
                "swap_cash_asset",
            ),
            (
                swap_input("ETH", "0.5", "ETH", "0.5", "500", "1"),
                RejectionReason::SwapSameAsset,
                "swap_same_asset",
            ),
            (
                EventDraftInput {
                    price_usd: Some("1000".into()),
                    ..swap_input("ETH", "0.5", "BTC", "0.01", "500", "1")
                },
                RejectionReason::SwapPriceNotAllowed,
                "swap_price_not_allowed",
            ),
        ];
        for (draft, reason, expected_name) in cases {
            assert_rejected(
                preview(&store, &FixedClock, draft.clone()).await,
                reason,
                4,
                4,
            );
            assert_rejected(record_input(&store, draft).await, reason, 4, 4);
            let serialized =
                serde_json::to_value(CommandError::rejected("x", reason, Some(4))).unwrap();
            assert_eq!(serialized["reason"], expected_name);
        }
        assert_eq!(event_count(&store).await, 3);
    });
}
