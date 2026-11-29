use super::*;

#[test]
fn marks_are_cached_for_the_ttl_and_refetched_after_it() {
    block_on(async {
        let ticker = ticker(vec![body(BTC_ETH), body(BTC_ETH)]);
        let held = assets(&["ETH", "BTC", "USDT"]);
        let first = ticker.marks(&held, at(NOW)).await;
        assert_eq!(first["BTC"], mark("100", NOW));
        assert_eq!(first["ETH"].price, decimal("10"));
        assert!(!first.contains_key("USDT"));
        let cached = ticker.marks(&held, later(4)).await;
        assert_eq!(cached, first);
        assert_eq!(
            ticker.fetcher.requests(),
            vec![pairs(&["BTCUSDT", "ETHUSDT"])]
        );
        let refreshed = ticker.marks(&held, later(5)).await;
        assert_eq!(refreshed["BTC"].fetched_at, later(5));
        assert_eq!(request_count(&ticker), 2);
    });
}

#[test]
fn a_different_asset_set_is_fetched_again_and_cash_only_fetches_nothing() {
    block_on(async {
        let ticker = ticker(vec![body(BTC_ETH), body(BTC_ETH)]);
        assert!(ticker.marks(&assets(&["USDT"]), at(NOW)).await.is_empty());
        assert_eq!(request_count(&ticker), 0);
        ticker.marks(&assets(&["BTC"]), at(NOW)).await;
        let both = ticker.marks(&assets(&["BTC", "ETH"]), at(NOW)).await;
        assert_eq!(both.len(), 2);
        assert_eq!(
            ticker.fetcher.requests(),
            vec![pairs(&["BTCUSDT"]), pairs(&["BTCUSDT", "ETHUSDT"])]
        );
    });
}

#[test]
fn many_pairs_are_fetched_in_capped_batches() {
    block_on(async {
        let ticker = ticker(vec![body(BTC_ETH), body(BTC_ETH)]);
        let held: Vec<String> = (0..150).map(|index| format!("A{index}")).collect();
        assert!(ticker.marks(&held, at(NOW)).await.is_empty());
        let sizes: Vec<usize> = ticker
            .fetcher
            .requests()
            .iter()
            .map(|request| request.as_ref().map_or(0, Vec::len))
            .collect();
        assert_eq!(sizes, vec![MAX_PAIRS_PER_REQUEST, 50]);
    });
}

#[test]
fn failures_start_a_short_cooldown() {
    block_on(async {
        let ticker = ticker(vec![TickerReply::Failed, body("not json"), body(BTC_ETH)]);
        let held = assets(&["BTC"]);
        assert!(ticker.marks(&held, later(0)).await.is_empty());
        assert!(ticker.marks(&held, later(29)).await.is_empty());
        assert_eq!(request_count(&ticker), 1);
        assert!(ticker.marks(&held, later(30)).await.is_empty());
        assert!(ticker.marks(&held, later(59)).await.is_empty());
        assert_eq!(request_count(&ticker), 2);
        assert_eq!(
            ticker.marks(&held, later(60)).await["BTC"].price,
            decimal("100")
        );
        assert_eq!(request_count(&ticker), 3);
    });
}

#[test]
fn rate_limits_honour_retry_after_with_a_floor_and_a_ceiling() {
    block_on(async {
        let ticker = ticker(vec![
            rate_limited(Some(10), false),
            rate_limited(Some(120), false),
            rate_limited(Some(86_400), false),
        ]);
        assert_eq!(polls_until_fetch(&ticker, 0, 0).await, Some(0));
        assert_eq!(polls_until_fetch(&ticker, 1, 600).await, Some(60));
        assert_eq!(polls_until_fetch(&ticker, 61, 600).await, Some(180));
        assert_eq!(
            polls_until_fetch(&ticker, 181, 181 + 1800).await,
            Some(1980)
        );
    });
}

#[test]
fn consecutive_bans_double_the_cooldown_until_a_success_resets_it() {
    block_on(async {
        let ticker = ticker(vec![
            rate_limited(None, true),
            rate_limited(None, true),
            rate_limited(None, true),
            body(BTC_ETH),
            rate_limited(None, true),
        ]);
        assert_eq!(polls_until_fetch(&ticker, 0, 0).await, Some(0));
        assert_eq!(polls_until_fetch(&ticker, 1, 1000).await, Some(60));
        assert_eq!(polls_until_fetch(&ticker, 61, 1000).await, Some(180));
        assert_eq!(polls_until_fetch(&ticker, 181, 1000).await, Some(420));
        assert_eq!(polls_until_fetch(&ticker, 421, 1000).await, Some(425));
        assert_eq!(polls_until_fetch(&ticker, 426, 1000).await, Some(485));
    });
}

#[test]
fn ban_cooldown_never_exceeds_the_ceiling() {
    let mut state = TickerState::default();
    for _ in 0..40 {
        state.back_off(&rate_limited(Some(600), true), at(NOW));
    }
    assert_eq!(
        state.cooldown_until,
        Some(at(NOW) + MAX_RATE_LIMIT_COOLDOWN)
    );
}

#[test]
fn an_unknown_symbol_falls_back_to_the_full_list_and_is_skipped_later() {
    block_on(async {
        let ticker = ticker(vec![
            TickerReply::UnknownSymbol,
            body(BTC_ETH),
            body(BTC_ETH),
        ]);
        let held = assets(&["BTC", "ZZZ"]);
        let first = ticker.marks(&held, at(NOW)).await;
        assert_eq!(first.keys().collect::<Vec<_>>(), vec!["BTC"]);
        let later_marks = ticker.marks(&held, later(30)).await;
        assert_eq!(later_marks.keys().collect::<Vec<_>>(), vec!["BTC"]);
        assert_eq!(
            ticker.fetcher.requests(),
            vec![pairs(&["BTCUSDT", "ZZZUSDT"]), None, pairs(&["BTCUSDT"])]
        );
    });
}

#[test]
fn unlisted_pairs_expire_after_an_hour_or_when_forgotten() {
    block_on(async {
        let ticker = ticker(vec![
            TickerReply::UnknownSymbol,
            body(BTC_ETH),
            body(BTC_ETH),
            body(BTC_ETH),
            body(BTC_ETH),
        ]);
        let held = assets(&["BTC", "ZZZ"]);
        ticker.marks(&held, at(NOW)).await;
        ticker.marks(&held, later(3599)).await;
        ticker.marks(&held, later(3600)).await;
        let expected_after_hour = pairs(&["BTCUSDT", "ZZZUSDT"]);
        assert_eq!(ticker.fetcher.requests()[2], pairs(&["BTCUSDT"]));
        assert_eq!(ticker.fetcher.requests()[3], expected_after_hour);

        let ticker = LiveTicker::new(FakeTicker::replying(vec![
            TickerReply::UnknownSymbol,
            body(BTC_ETH),
            body(BTC_ETH),
        ]));
        ticker.marks(&held, at(NOW)).await;
        ticker.forget_unlisted().await;
        ticker.marks(&held, later(5)).await;
        assert_eq!(ticker.fetcher.requests()[2], pairs(&["BTCUSDT", "ZZZUSDT"]));
    });
}

#[test]
fn a_fallback_that_finds_nothing_new_is_paused_for_the_pair_set() {
    block_on(async {
        let ticker = ticker(vec![
            TickerReply::UnknownSymbol,
            body(BTC_ETH),
            TickerReply::UnknownSymbol,
            TickerReply::UnknownSymbol,
            TickerReply::UnknownSymbol,
            body(BTC_ETH),
        ]);
        let held = assets(&["BTC", "ETH"]);
        assert_eq!(ticker.marks(&held, at(NOW)).await.len(), 2);
        assert!(ticker.marks(&held, later(10)).await.is_empty());
        assert!(ticker.marks(&held, later(299)).await.is_empty());
        assert_eq!(
            ticker.fetcher.requests(),
            vec![
                pairs(&["BTCUSDT", "ETHUSDT"]),
                None,
                pairs(&["BTCUSDT", "ETHUSDT"]),
                pairs(&["BTCUSDT", "ETHUSDT"]),
            ]
        );
        assert_eq!(ticker.marks(&held, later(305)).await.len(), 2);
        assert_eq!(ticker.fetcher.requests()[5], None);
    });
}

#[test]
fn a_failed_fallback_is_paused_too() {
    block_on(async {
        let ticker = ticker(vec![
            TickerReply::UnknownSymbol,
            TickerReply::Failed,
            TickerReply::UnknownSymbol,
        ]);
        let held = assets(&["BTC"]);
        assert!(ticker.marks(&held, at(NOW)).await.is_empty());
        assert!(ticker.marks(&held, later(30)).await.is_empty());
        assert_eq!(
            ticker.fetcher.requests(),
            vec![pairs(&["BTCUSDT"]), None, pairs(&["BTCUSDT"])]
        );
    });
}

#[test]
fn overlapping_requests_share_one_fetch_even_past_the_cache_ttl() {
    let (results, requests) = coalesced_requests(body(BTC_ETH));
    assert_eq!(results[0], results[1]);
    assert_eq!(results[0]["BTC"].price, decimal("100"));
    assert_eq!(requests, 1);
}

#[test]
fn a_waiter_does_not_refetch_after_a_failed_fetch() {
    let (results, requests) = coalesced_requests(TickerReply::Failed);
    assert!(results.iter().all(BTreeMap::is_empty));
    assert_eq!(requests, 1);
}
