use std::{collections::VecDeque, future::poll_fn, pin::pin, str::FromStr, sync::Arc, task::Poll};

use ledger_app::{InMemoryPriceStore, PriceStore};
use tauri::async_runtime::block_on;

use super::*;

mod ticker;
mod trading;

fn at(text: &str) -> DateTime<Utc> {
    DateTime::parse_from_rfc3339(text)
        .unwrap()
        .with_timezone(&Utc)
}

fn decimal(text: &str) -> Decimal {
    Decimal::from_str(text).unwrap()
}

fn close(hour: &str, price: &str) -> HourlyClose {
    HourlyClose {
        hour_start: at(hour),
        close: decimal(price),
    }
}

fn mark(price: &str, fetched_at: &str) -> LiveMark {
    LiveMark {
        price: decimal(price),
        fetched_at: at(fetched_at),
    }
}

const NOW: &str = "2026-02-01T10:20:30Z";

fn later(seconds: i64) -> DateTime<Utc> {
    at(NOW) + TimeDelta::seconds(seconds)
}

#[test]
fn ticker_fixture_parses_into_exact_decimals() {
    let body =
        br#"[{"symbol":"BTCUSDT","price":"64000.01000000"},{"symbol":"ETHUSDT","price":"3200.5"}]"#;
    let prices = parse_ticker(body).unwrap();
    assert_eq!(prices["BTCUSDT"].to_string(), "64000.01000000");
    assert_eq!(prices["ETHUSDT"], decimal("3200.5"));
}

#[test]
fn ticker_rows_with_non_decimal_prices_are_skipped() {
    let body = br#"[{"symbol":"AUSDT","price":"1e5"},{"symbol":"BUSDT","price":"abc"},{"symbol":"CUSDT","price":""},{"symbol":"DUSDT","price":"1_0"},{"symbol":"EUSDT","price":"2.5"}]"#;
    let prices = parse_ticker(body).unwrap();
    assert_eq!(prices.keys().collect::<Vec<_>>(), vec!["EUSDT"]);
}

#[test]
fn malformed_or_oversized_ticker_bodies_yield_nothing() {
    for body in [
        &b"{"[..],
        br#"{"symbol":"BTCUSDT","price":"1"}"#,
        br#"[{"symbol":"BTCUSDT","price":1}]"#,
        br#"[{"symbol":"BTCUSDT"}]"#,
    ] {
        assert_eq!(parse_ticker(body), None);
    }
    let row = br#"{"symbol":"BTCUSDT","price":"1"},"#;
    let mut oversized = b"[".to_vec();
    while oversized.len() <= MAX_TICKER_BODY_BYTES {
        oversized.extend_from_slice(row);
    }
    oversized.extend_from_slice(br#"{"symbol":"BTCUSDT","price":"1"}]"#);
    assert_eq!(parse_ticker(&oversized), None);
}

#[test]
fn ticker_url_carries_the_pairs_as_one_json_query() {
    let url = ticker_url(Some(&["BTCUSDT".to_owned(), "ETHUSDT".to_owned()])).unwrap();
    assert_eq!(
        url.as_str(),
        "https://api.binance.com/api/v3/ticker/price?symbols=%5B%22BTCUSDT%22%2C%22ETHUSDT%22%5D"
    );
    assert_eq!(
        ticker_url(None).unwrap().as_str(),
        "https://api.binance.com/api/v3/ticker/price"
    );
}

fn limited(seconds: Option<i64>, banned: bool) -> Option<TickerReply> {
    Some(TickerReply::RateLimited {
        retry_after: seconds.map(TimeDelta::seconds),
        banned,
    })
}

#[test]
fn statuses_are_classified() {
    let cases = [
        (200, None, None),
        (200, Some("5"), None),
        (400, None, Some(TickerReply::UnknownSymbol)),
        (429, None, limited(None, false)),
        (429, Some("120"), limited(Some(120), false)),
        (429, Some(" 7 "), limited(Some(7), false)),
        (418, Some("300"), limited(Some(300), true)),
        (418, None, limited(None, true)),
        (429, Some("-5"), limited(None, false)),
        (429, Some("soon"), limited(None, false)),
        (
            429,
            Some("Wed, 21 Oct 2026 07:28:00 GMT"),
            limited(None, false),
        ),
        (429, Some("1.5"), limited(None, false)),
        (500, None, Some(TickerReply::Failed)),
        (503, Some("30"), Some(TickerReply::Failed)),
        (404, None, Some(TickerReply::Failed)),
        (301, None, Some(TickerReply::Failed)),
    ];
    for (status, retry_after, expected) in cases {
        assert_eq!(
            classify_status(status, retry_after),
            expected,
            "{status} {retry_after:?}"
        );
    }
}

struct FakeChunks {
    declared: Option<u64>,
    chunks: VecDeque<Result<Vec<u8>, ()>>,
}

impl ChunkSource for FakeChunks {
    type Error = ();

    fn declared_length(&self) -> Option<u64> {
        self.declared
    }

    async fn next_chunk(&mut self) -> Result<Option<Vec<u8>>, ()> {
        self.chunks.pop_front().transpose()
    }
}

fn chunks(declared: Option<u64>, sizes: &[usize]) -> FakeChunks {
    FakeChunks {
        declared,
        chunks: sizes.iter().map(|size| Ok(vec![b'x'; *size])).collect(),
    }
}

#[test]
fn transport_body_is_capped() {
    block_on(async {
        let cap = MAX_TICKER_BODY_BYTES;
        let declared_cap = u64::try_from(cap).unwrap();
        assert_eq!(
            capped_body(chunks(Some(declared_cap), &[cap / 2, cap / 2]))
                .await
                .map(|body| body.len()),
            Some(cap)
        );
        assert_eq!(
            capped_body(chunks(Some(declared_cap + 1), &[1])).await,
            None
        );
        assert_eq!(capped_body(chunks(None, &[cap, 1])).await, None);
        assert_eq!(capped_body(chunks(Some(10), &[cap / 2, cap])).await, None);
        assert_eq!(capped_body(chunks(None, &[])).await, Some(Vec::new()));
        let broken = FakeChunks {
            declared: None,
            chunks: VecDeque::from([Ok(b"[".to_vec()), Err(())]),
        };
        assert_eq!(capped_body(broken).await, None);
    });
}

#[test]
fn fresh_mark_becomes_an_hour_aligned_rounded_close() {
    let accepted = live_close(
        Some(close("2026-02-01T09:00:00Z", "100")),
        mark("101.1234567890123456789", "2026-02-01T10:20:00Z"),
        at(NOW),
    )
    .unwrap();
    assert_eq!(accepted.hour_start, at("2026-02-01T10:00:00Z"));
    assert_eq!(accepted.close, decimal("101.123456789012345679"));
}

#[test]
fn mark_without_a_stored_close_is_accepted_below_the_ceiling() {
    let ceiling = mark(&PRICE_CEILING.to_string(), NOW);
    assert_eq!(live_close(None, ceiling, at(NOW)), None);
    let below = PRICE_CEILING - Decimal::new(1, PRICE_DECIMAL_PLACES);
    let accepted = live_close(
        None,
        LiveMark {
            price: below,
            fetched_at: at(NOW),
        },
        at(NOW),
    );
    assert_eq!(accepted.map(|close| close.close), Some(below));
    assert_eq!(
        live_close(None, mark("5", NOW), at(NOW)).map(|close| close.close),
        Some(decimal("5"))
    );
}

#[test]
fn each_rejection_rule_drops_the_mark() {
    let stored = Some(close("2026-02-01T09:00:00Z", "100"));
    for rejected in [
        mark("0", NOW),
        mark("-1", NOW),
        mark("0.0000000000000000001", NOW),
        mark("1000.000000000000000001", NOW),
        mark("9.999999999999999999", NOW),
        mark("100", "2026-02-01T10:19:29Z"),
        mark("100", "2026-02-01T10:20:31Z"),
    ] {
        assert_eq!(live_close(stored, rejected, at(NOW)), None, "{rejected:?}");
    }
    for accepted in [
        mark("1000", NOW),
        mark("10", NOW),
        mark("100", "2026-02-01T10:19:30Z"),
    ] {
        assert!(
            live_close(stored, accepted, at(NOW)).is_some(),
            "{accepted:?}"
        );
    }
}

async fn seeded_store() -> InMemoryPriceStore {
    let store = InMemoryPriceStore::default();
    store
        .insert_closes(
            "BTC",
            "binance",
            &[
                close("2026-01-31T23:00:00Z", "90"),
                close("2026-02-01T09:00:00Z", "100"),
            ],
        )
        .await
        .unwrap();
    store
}

#[test]
fn overlay_prefers_a_valid_mark_and_falls_back_otherwise() {
    block_on(async {
        let stored = seeded_store().await;
        let marks = BTreeMap::from([
            ("BTC".to_owned(), mark("105", NOW)),
            ("ETH".to_owned(), mark("3000", NOW)),
        ]);
        let overlay = LivePriceStore::new(&stored, &marks, at(NOW));
        let btc = overlay.latest_close("BTC").await.unwrap().unwrap();
        assert_eq!(
            (btc.hour_start, btc.close),
            (at("2026-02-01T10:00:00Z"), decimal("105"))
        );
        assert_eq!(overlay.latest_close("SOL").await.unwrap(), None);
        assert_eq!(
            overlay.latest_close("ETH").await.unwrap().map(|c| c.close),
            Some(decimal("3000"))
        );
        assert_eq!(
            overlay.live_assets(),
            BTreeSet::from(["BTC".to_owned(), "ETH".to_owned()])
        );

        let rejected = BTreeMap::from([("BTC".to_owned(), mark("5000", NOW))]);
        let overlay = LivePriceStore::new(&stored, &rejected, at(NOW));
        assert_eq!(
            overlay.latest_close("BTC").await.unwrap(),
            Some(close("2026-02-01T09:00:00Z", "100"))
        );
        assert!(overlay.live_assets().is_empty());

        let none = BTreeMap::new();
        let overlay = LivePriceStore::new(&stored, &none, at(NOW));
        assert_eq!(
            overlay.latest_close("BTC").await.unwrap(),
            stored.latest_close("BTC").await.unwrap()
        );
    });
}

#[test]
fn overlay_delegates_every_other_method_to_the_stored_closes() {
    block_on(async {
        let stored = seeded_store().await;
        let marks = BTreeMap::from([("BTC".to_owned(), mark("105", NOW))]);
        let overlay = LivePriceStore::new(&stored, &marks, at(NOW));
        let inserted = overlay
            .insert_closes("BTC", "binance", &[close("2026-02-01T08:00:00Z", "99")])
            .await
            .unwrap();
        assert_eq!(inserted, 1);
        assert_eq!(
            overlay.last_stored_hour("BTC").await.unwrap(),
            Some(at("2026-02-01T09:00:00Z"))
        );
        let first_day = at("2026-01-30T00:00:00Z").date_naive();
        let last_day = at("2026-02-01T00:00:00Z").date_naive();
        assert_eq!(
            overlay
                .daily_closes("BTC", first_day, last_day)
                .await
                .unwrap(),
            stored
                .daily_closes("BTC", first_day, last_day)
                .await
                .unwrap()
        );
        let range = HourRange::new(at("2026-01-31T00:00:00Z"), at("2026-02-02T00:00:00Z")).unwrap();
        let series = overlay
            .price_series("BTC", PriceInterval::OneHour, range)
            .await
            .unwrap();
        assert_eq!(series.len(), 3);
        assert!(series.iter().all(|point| point.close != decimal("105")));
        assert!(overlay.live_assets().is_empty());
    });
}

#[derive(Default)]
struct FakeTicker {
    replies: StdMutex<VecDeque<TickerReply>>,
    requests: StdMutex<Vec<Option<Vec<String>>>>,
    status_requests: StdMutex<Vec<Vec<String>>>,
    halted: Vec<String>,
    gate: Option<Arc<Mutex<()>>>,
}

impl FakeTicker {
    fn replying(replies: Vec<TickerReply>) -> Self {
        Self {
            replies: StdMutex::new(replies.into()),
            ..Self::default()
        }
    }

    fn requests(&self) -> Vec<Option<Vec<String>>> {
        self.requests.lock().unwrap().clone()
    }
}

impl TickerFetch for FakeTicker {
    async fn fetch(&self, pairs: Option<&[String]>) -> TickerReply {
        self.requests
            .lock()
            .unwrap()
            .push(pairs.map(<[String]>::to_vec));
        if let Some(gate) = &self.gate {
            let _open = gate.lock().await;
        }
        self.replies
            .lock()
            .unwrap()
            .pop_front()
            .unwrap_or(TickerReply::Failed)
    }

    async fn fetch_trading(&self, pairs: &[String]) -> Option<BTreeMap<String, bool>> {
        self.status_requests.lock().unwrap().push(pairs.to_vec());
        Some(
            pairs
                .iter()
                .map(|pair| (pair.clone(), !self.halted.contains(pair)))
                .collect(),
        )
    }
}

fn body(text: &str) -> TickerReply {
    TickerReply::Body(text.as_bytes().to_vec())
}

fn assets(names: &[&str]) -> Vec<String> {
    names.iter().map(|name| (*name).to_owned()).collect()
}

fn pairs(names: &[&str]) -> Option<Vec<String>> {
    Some(assets(names))
}

const BTC_ETH: &str = r#"[{"symbol":"BTCUSDT","price":"100"},{"symbol":"ETHUSDT","price":"10"}]"#;

fn ticker(replies: Vec<TickerReply>) -> LiveTicker<FakeTicker> {
    LiveTicker::new(FakeTicker::replying(replies))
}

fn request_count(ticker: &LiveTicker<FakeTicker>) -> usize {
    ticker.fetcher.requests().len()
}

fn rate_limited(seconds: Option<i64>, banned: bool) -> TickerReply {
    TickerReply::RateLimited {
        retry_after: seconds.map(TimeDelta::seconds),
        banned,
    }
}

async fn polls_until_fetch(ticker: &LiveTicker<FakeTicker>, from: i64, to: i64) -> Option<i64> {
    let held = assets(&["BTC"]);
    let before = request_count(ticker);
    for second in from..=to {
        ticker.marks(&held, later(second)).await;
        if request_count(ticker) > before {
            return Some(second);
        }
    }
    None
}

fn coalesced_requests(first_reply: TickerReply) -> (Vec<BTreeMap<String, LiveMark>>, usize) {
    let gate = Arc::new(Mutex::new(()));
    let ticker = LiveTicker::new(FakeTicker {
        gate: Some(Arc::clone(&gate)),
        ..FakeTicker::replying(vec![first_reply, body(BTC_ETH)])
    });
    let held = assets(&["BTC"]);
    block_on(async {
        let closed = gate.lock().await;
        let mut first = pin!(ticker.marks(&held, at(NOW)));
        let mut second = pin!(ticker.marks(&held, later(60)));
        poll_fn(|context| {
            assert!(first.as_mut().poll(context).is_pending());
            assert!(second.as_mut().poll(context).is_pending());
            Poll::Ready(())
        })
        .await;
        drop(closed);
        let results = vec![first.await, second.await];
        (results, request_count(&ticker))
    })
}
