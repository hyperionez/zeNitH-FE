use super::*;

#[test]
fn target_update_keeps_every_other_setting() {
    block_on(async {
        let store = settings_with(&[("BTC", "0.6")]).await;
        let before = store.load_settings().await.unwrap();
        let lock = Mutex::new(());
        let dto =
            replace_target_allocation(&store, &lock, map(&[("ETH", "0.25"), ("USDT", "0.1")]))
                .await
                .unwrap();
        assert_eq!(
            dto.target_allocation,
            map(&[("ETH", "0.25"), ("USDT", "0.1")])
        );
        let after = store.load_settings().await.unwrap();
        assert_eq!(after.target_allocation["ETH"], decimal("0.25"));
        assert_eq!(
            after,
            Settings {
                target_allocation: after.target_allocation.clone(),
                ..before
            }
        );
        assert_eq!(market_settings(&store).await.unwrap(), dto);
    });
}

#[test]
fn untrusted_settings_input_is_rejected_before_anything_is_saved() {
    block_on(async {
        let store = settings_with(&[("BTC", "0.6")]).await;
        let before = store.load_settings().await.unwrap();
        let lock = Mutex::new(());
        for (asset, coin_id, kind) in [
            ("eth", "ethereum", CommandErrorKind::InvalidQuery),
            ("ETH ", "ethereum", CommandErrorKind::InvalidQuery),
            ("ETH", "Ethereum", CommandErrorKind::InvalidQuery),
            ("ETH", "", CommandErrorKind::InvalidQuery),
            ("ETH", "eth/../x", CommandErrorKind::InvalidQuery),
            ("USDT", "tether", CommandErrorKind::InvalidSettings),
        ] {
            let error = assign_coin_id(&store, &lock, asset.into(), coin_id.into())
                .await
                .unwrap_err();
            assert_eq!(error.kind, kind, "{asset} {coin_id}");
        }
        for (target, kind) in [
            (map(&[("BTC", "abc")]), CommandErrorKind::InvalidQuery),
            (map(&[("BTC", "1e-1")]), CommandErrorKind::InvalidQuery),
            (map(&[("btc", "0.1")]), CommandErrorKind::InvalidSettings),
            (
                map(&[("BTC", "0.6"), ("ETH", "0.5")]),
                CommandErrorKind::InvalidSettings,
            ),
            (map(&[("BTC", "-0.1")]), CommandErrorKind::InvalidSettings),
        ] {
            let replaced = replace_target_allocation(&store, &lock, target.clone())
                .await
                .unwrap_err();
            assert_eq!(replaced.kind, kind, "{target:?}");
            let ledger = InMemoryLedgerStore::default();
            let prices = InMemoryPriceStore::default();
            let tested = backtest(
                &ledger,
                &prices,
                &FixedClock,
                target,
                BacktestWindowInput::Days90,
            )
            .await
            .unwrap_err();
            assert_eq!(tested.kind, kind);
        }
        assert_eq!(store.load_settings().await.unwrap(), before);
    });
}

#[test]
fn backtest_runs_a_candidate_target_without_saving_it() {
    block_on(async {
        let ledger = ledger().await;
        let prices = InMemoryPriceStore::default();
        let result = backtest(
            &ledger,
            &prices,
            &FixedClock,
            map(&[("BTC", "0.5")]),
            BacktestWindowInput::Days90,
        )
        .await
        .unwrap();
        assert_eq!(result.points.len(), 90);
        assert_eq!(result.points.last().unwrap().day, "2026-01-31");
        assert!(
            result
                .points
                .iter()
                .all(|point| point.actual_index.is_none())
        );
        assert_eq!(result.partial_days, 0);
        let year = backtest(
            &ledger,
            &prices,
            &FixedClock,
            BTreeMap::new(),
            BacktestWindowInput::Days365,
        )
        .await
        .unwrap();
        assert_eq!(year.points.len(), 365);
    });
}

#[test]
fn source_preview_and_jump_acceptance_validate_their_input() {
    block_on(async {
        let settings = settings_with(&[]).await;
        let preview = source_preview(
            &settings,
            &FakeSource,
            "BTC".into(),
            "2026-01-31T00:00:00Z".into(),
            "2026-01-31T02:00:00Z".into(),
        )
        .await
        .unwrap();
        assert_eq!(
            preview,
            SourcePreviewDto::Found {
                source: "binance".into(),
                closes: vec![
                    SourceCloseDto {
                        hour: "2026-01-31T00:00:00.000000Z".into(),
                        close: "100".into(),
                    },
                    SourceCloseDto {
                        hour: "2026-01-31T01:00:00.000000Z".into(),
                        close: "101".into(),
                    },
                ],
            }
        );
        for (asset, from, to) in [
            ("btc", "2026-01-31T00:00:00Z", "2026-01-31T02:00:00Z"),
            ("BTC", "2026-01-31T00:30:00Z", "2026-01-31T02:00:00Z"),
            ("BTC", "2026-01-31T02:00:00Z", "2026-01-31T00:00:00Z"),
            ("BTC", "yesterday", "2026-01-31T02:00:00Z"),
            ("BTC", "", "2026-01-31T02:00:00Z"),
            ("BTC", "2026-13-01T00:00:00Z", "2026-01-31T02:00:00Z"),
            ("BTC", "2026-01-31T00:00:00.5Z", "2026-01-31T02:00:00Z"),
            ("BTC", "2026-01-31T00:00:00Z", "2026-01-31T02:00:01Z"),
        ] {
            let error =
                source_preview(&settings, &FakeSource, asset.into(), from.into(), to.into())
                    .await
                    .unwrap_err();
            assert_eq!(error.kind, CommandErrorKind::InvalidQuery);
        }
    });
}

#[test]
fn accepted_jump_stores_the_confirmed_closes() {
    block_on(async {
        let store = PriceAndSettings {
            prices: InMemoryPriceStore::default(),
            settings: settings_with(&[]).await,
        };
        store
            .insert_closes(
                "SOL",
                "binance",
                &[HourlyClose {
                    hour_start: at("2026-02-01T07:00:00Z"),
                    close: decimal("10"),
                }],
            )
            .await
            .unwrap();
        for (hour, expected) in [
            ("2026-02-01T08:00:00", "10"),
            ("", "10"),
            ("2026-02-01T08:30:00Z", "10"),
            ("2026-02-01T09:00:00Z", "10"),
            ("2026-02-01T08:00:00Z", "ten"),
            ("2026-02-01T08:00:00Z", "11"),
        ] {
            assert!(
                confirm_price_jump(
                    &store,
                    &FakeSource,
                    &FixedClock,
                    "SOL".into(),
                    hour.into(),
                    expected.into()
                )
                .await
                .is_err()
            );
        }
        let outcome = confirm_price_jump(
            &store,
            &FakeSource,
            &FixedClock,
            "SOL".into(),
            "2026-02-01T08:00:00Z".into(),
            "10".into(),
        )
        .await
        .unwrap();
        assert!(matches!(
            outcome,
            RefreshOutcomeDto::JumpNeedsConfirmation { inserted: 1, .. }
        ));
    });
}

#[test]
fn failure_kinds_map_without_detail() {
    let failed = refresh_outcome_dto(RefreshOutcome::Failed {
        kind: PriceFailureKind::RateLimited,
        retryable: true,
        detail: "made-up secret detail".into(),
    });
    let json = serde_json::to_string(&failed).unwrap();
    assert_eq!(
        json,
        r#"{"status":"failed","failure":"rate_limited","http_status":null,"retryable":true}"#
    );
    let deferred = serde_json::to_string(&category_outcome_dto(CategoryOutcome::Deferred)).unwrap();
    assert_eq!(deferred, r#"{"status":"deferred"}"#);
}
