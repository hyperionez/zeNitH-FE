use super::*;

#[test]
fn a_pair_that_is_not_trading_gets_no_live_mark() {
    block_on(async {
        let ticker = LiveTicker::new(FakeTicker {
            halted: vec!["BTCUSDT".to_owned()],
            ..FakeTicker::replying(vec![body(BTC_ETH), body(BTC_ETH)])
        });
        let held = assets(&["BTC", "ETH"]);
        let marks = ticker.marks(&held, at(NOW)).await;
        assert!(!marks.contains_key("BTC"));
        assert_eq!(marks["ETH"].price, decimal("10"));
        let refetched = ticker.marks(&held, later(10)).await;
        assert!(!refetched.contains_key("BTC"));
        assert_eq!(ticker.fetcher.requests()[1], pairs(&["ETHUSDT"]));
    });
}

#[test]
fn a_non_ascii_symbol_is_never_sent_to_binance() {
    block_on(async {
        let ticker = ticker(vec![body(BTC_ETH)]);
        let marks = ticker.marks(&assets(&["ÄÖÜ", "BTC"]), at(NOW)).await;
        assert_eq!(marks.keys().collect::<Vec<_>>(), vec!["BTC"]);
        assert_eq!(ticker.fetcher.requests(), vec![pairs(&["BTCUSDT"])]);
        assert_eq!(
            *ticker.fetcher.status_requests.lock().unwrap(),
            vec![assets(&["BTCUSDT"])]
        );
        assert!(ticker.marks(&assets(&["ÄÖÜ"]), later(10)).await.is_empty());
        assert_eq!(request_count(&ticker), 1);
    });
}
