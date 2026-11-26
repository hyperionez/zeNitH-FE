use std::{
    collections::{BTreeMap, BTreeSet},
    future::Future,
    sync::Mutex as StdMutex,
    time::{Duration, Instant},
};

use adapter_prices::{BINANCE_PUBLIC_URL, binance_pair};
use chrono::{DateTime, NaiveDate, TimeDelta, Utc};
use ledger_app::{
    AppError, HourRange, HourlyClose, MAX_PRICE_JUMP_RATIO, PRICE_CEILING, PRICE_DECIMAL_PLACES,
    PriceInterval, PricePoint, PriceStore, hour_floor,
};
use reqwest::{Client, Response, Url, header::RETRY_AFTER, redirect};
use rust_decimal::{Decimal, RoundingStrategy};
use serde::Deserialize;
use tauri::async_runtime::Mutex;

use crate::dto::plain_decimal;

const TICKER_PATH: &str = "/api/v3/ticker/price";
const TICKER_TIMEOUT: Duration = Duration::from_secs(3);
const MAX_BAN_DOUBLINGS: u32 = 16;
pub const MAX_TICKER_BODY_BYTES: usize = 1024 * 1024;
pub const MAX_PAIRS_PER_REQUEST: usize = 100;
pub const TICKER_CACHE_TTL: TimeDelta = TimeDelta::seconds(5);
pub const RATE_LIMIT_COOLDOWN: TimeDelta = TimeDelta::seconds(60);
pub const MAX_RATE_LIMIT_COOLDOWN: TimeDelta = TimeDelta::minutes(30);
pub const FAILURE_COOLDOWN: TimeDelta = TimeDelta::seconds(30);
pub const FALLBACK_BACKOFF: TimeDelta = TimeDelta::minutes(5);
pub const UNLISTED_TTL: TimeDelta = TimeDelta::hours(1);
pub const MAX_LIVE_MARK_AGE: TimeDelta = TimeDelta::seconds(60);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LiveMark {
    pub price: Decimal,
    pub fetched_at: DateTime<Utc>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TickerReply {
    Body(Vec<u8>),
    UnknownSymbol,
    RateLimited {
        retry_after: Option<TimeDelta>,
        banned: bool,
    },
    Failed,
}

pub trait TickerFetch: Send + Sync {
    fn fetch(&self, pairs: Option<&[String]>) -> impl Future<Output = TickerReply> + Send;
}

pub fn classify_status(status: u16, retry_after: Option<&str>) -> Option<TickerReply> {
    match status {
        200 => None,
        400 => Some(TickerReply::UnknownSymbol),
        418 | 429 => Some(TickerReply::RateLimited {
            retry_after: retry_after
                .and_then(|text| text.trim().parse::<u32>().ok())
                .map(|seconds| TimeDelta::seconds(i64::from(seconds))),
            banned: status == 418,
        }),
        _ => Some(TickerReply::Failed),
    }
}

pub trait ChunkSource: Send {
    type Error;

    fn declared_length(&self) -> Option<u64>;

    fn next_chunk(&mut self) -> impl Future<Output = Result<Option<Vec<u8>>, Self::Error>> + Send;
}

impl ChunkSource for Response {
    type Error = reqwest::Error;

    fn declared_length(&self) -> Option<u64> {
        self.content_length()
    }

    async fn next_chunk(&mut self) -> Result<Option<Vec<u8>>, reqwest::Error> {
        Ok(self.chunk().await?.map(|chunk| chunk.to_vec()))
    }
}

pub async fn capped_body(mut source: impl ChunkSource) -> Option<Vec<u8>> {
    let limit = u64::try_from(MAX_TICKER_BODY_BYTES).unwrap_or(u64::MAX);
    if source
        .declared_length()
        .is_some_and(|length| length > limit)
    {
        return None;
    }
    let mut body = Vec::new();
    while let Some(chunk) = source.next_chunk().await.ok()? {
        if body.len() + chunk.len() > MAX_TICKER_BODY_BYTES {
            return None;
        }
        body.extend_from_slice(&chunk);
    }
    Some(body)
}

pub struct BinanceTicker {
    client: Option<Client>,
}

impl BinanceTicker {
    pub fn public() -> Self {
        let _ = rustls::crypto::ring::default_provider().install_default();
        let client = Client::builder()
            .timeout(TICKER_TIMEOUT)
            .connect_timeout(TICKER_TIMEOUT)
            .redirect(redirect::Policy::none())
            .https_only(true)
            .build()
            .ok();
        Self { client }
    }
}

fn ticker_url(pairs: Option<&[String]>) -> Option<Url> {
    let mut url = Url::parse(BINANCE_PUBLIC_URL).ok()?;
    url.set_path(TICKER_PATH);
    if let Some(pairs) = pairs {
        let symbols = serde_json::to_string(pairs).ok()?;
        url.query_pairs_mut().append_pair("symbols", &symbols);
    }
    Some(url)
}

impl TickerFetch for BinanceTicker {
    async fn fetch(&self, pairs: Option<&[String]>) -> TickerReply {
        let (Some(client), Some(url)) = (&self.client, ticker_url(pairs)) else {
            return TickerReply::Failed;
        };
        let Ok(response) = client.get(url).send().await else {
            return TickerReply::Failed;
        };
        let retry_after = response
            .headers()
            .get(RETRY_AFTER)
            .and_then(|value| value.to_str().ok());
        match classify_status(response.status().as_u16(), retry_after) {
            Some(reply) => reply,
            None => capped_body(response)
                .await
                .map_or(TickerReply::Failed, TickerReply::Body),
        }
    }
}

#[derive(Deserialize)]
struct TickerRow {
    symbol: String,
    price: String,
}

pub fn parse_ticker(body: &[u8]) -> Option<BTreeMap<String, Decimal>> {
    if body.len() > MAX_TICKER_BODY_BYTES {
        return None;
    }
    let rows: Vec<TickerRow> = serde_json::from_slice(body).ok()?;
    Some(
        rows.into_iter()
            .filter_map(|row| Some((row.symbol, plain_decimal(&row.price)?)))
            .collect(),
    )
}

struct CachedMarks {
    pairs: Vec<String>,
    fetched_at: DateTime<Utc>,
    finished: Instant,
    marks: BTreeMap<String, LiveMark>,
}

#[derive(Default)]
struct TickerState {
    cached: Option<CachedMarks>,
    unlisted: BTreeMap<String, DateTime<Utc>>,
    fallback_paused: BTreeMap<Vec<String>, DateTime<Utc>>,
    cooldown_until: Option<DateTime<Utc>>,
    ban_streak: u32,
}

impl TickerState {
    fn back_off(&mut self, reply: &TickerReply, now: DateTime<Utc>) {
        let cooldown = match reply {
            TickerReply::RateLimited {
                retry_after,
                banned,
            } => {
                let mut cooldown = retry_after
                    .unwrap_or(TimeDelta::zero())
                    .max(RATE_LIMIT_COOLDOWN);
                if *banned {
                    self.ban_streak = self.ban_streak.saturating_add(1);
                    for _ in 1..self.ban_streak.min(MAX_BAN_DOUBLINGS) {
                        cooldown = (cooldown * 2).min(MAX_RATE_LIMIT_COOLDOWN);
                    }
                }
                cooldown.min(MAX_RATE_LIMIT_COOLDOWN)
            }
            TickerReply::Body(_) | TickerReply::Failed => FAILURE_COOLDOWN,
            TickerReply::UnknownSymbol => return,
        };
        self.cooldown_until = Some(now + cooldown);
    }

    fn note_full_list(
        &mut self,
        batch: &[String],
        listed: Option<&BTreeMap<String, Decimal>>,
        now: DateTime<Utc>,
    ) {
        let missing: Vec<String> = listed.map_or_else(Vec::new, |listed| {
            batch
                .iter()
                .filter(|pair| !listed.contains_key(*pair))
                .cloned()
                .collect()
        });
        if missing.is_empty() {
            self.fallback_paused
                .insert(batch.to_vec(), now + FALLBACK_BACKOFF);
        }
        self.unlisted
            .extend(missing.into_iter().map(|pair| (pair, now)));
    }
}

pub struct LiveTicker<F> {
    fetcher: F,
    state: Mutex<TickerState>,
}

impl<F: TickerFetch> LiveTicker<F> {
    pub fn new(fetcher: F) -> Self {
        Self {
            fetcher,
            state: Mutex::new(TickerState::default()),
        }
    }

    pub async fn forget_unlisted(&self) {
        let mut state = self.state.lock().await;
        state.unlisted.clear();
        state.fallback_paused.clear();
    }

    pub async fn marks(&self, assets: &[String], now: DateTime<Utc>) -> BTreeMap<String, LiveMark> {
        let requested_at = Instant::now();
        let mut state = self.state.lock().await;
        state
            .unlisted
            .retain(|_, since| now - *since < UNLISTED_TTL);
        state.fallback_paused.retain(|_, until| now < *until);
        let assets_by_pair: BTreeMap<String, &String> = assets
            .iter()
            .filter_map(|asset| binance_pair(asset).ok().map(|pair| (pair, asset)))
            .filter(|(pair, _)| !state.unlisted.contains_key(pair))
            .collect();
        let pairs: Vec<String> = assets_by_pair.keys().cloned().collect();
        if pairs.is_empty() {
            return BTreeMap::new();
        }
        if let Some(cached) = &state.cached
            && cached.pairs == pairs
        {
            let age = now - cached.fetched_at;
            let fresh = TimeDelta::zero() <= age && age < TICKER_CACHE_TTL;
            if cached.finished >= requested_at || fresh {
                return cached.marks.clone();
            }
        }
        if state.cooldown_until.is_some_and(|until| now < until) {
            return BTreeMap::new();
        }
        let prices = self.fetch_prices(&mut state, &pairs, now).await;
        let marks: BTreeMap<String, LiveMark> = assets_by_pair
            .iter()
            .filter_map(|(pair, asset)| {
                let price = *prices.get(pair)?;
                Some((
                    (*asset).clone(),
                    LiveMark {
                        price,
                        fetched_at: now,
                    },
                ))
            })
            .collect();
        state.cached = Some(CachedMarks {
            pairs,
            fetched_at: now,
            finished: Instant::now(),
            marks: marks.clone(),
        });
        marks
    }

    async fn fetch_prices(
        &self,
        state: &mut TickerState,
        pairs: &[String],
        now: DateTime<Utc>,
    ) -> BTreeMap<String, Decimal> {
        let mut prices = BTreeMap::new();
        for batch in pairs.chunks(MAX_PAIRS_PER_REQUEST) {
            let mut reply = self.fetcher.fetch(Some(batch)).await;
            let full_list = reply == TickerReply::UnknownSymbol;
            if full_list {
                if state.fallback_paused.contains_key(batch) {
                    continue;
                }
                reply = self.fetcher.fetch(None).await;
            }
            let parsed = match &reply {
                TickerReply::Body(body) => parse_ticker(body),
                _ => None,
            };
            if full_list {
                state.note_full_list(batch, parsed.as_ref(), now);
            }
            match parsed {
                Some(parsed) => {
                    state.ban_streak = 0;
                    prices.extend(
                        batch
                            .iter()
                            .filter_map(|pair| Some((pair.clone(), *parsed.get(pair)?))),
                    );
                }
                None if reply == TickerReply::UnknownSymbol => {}
                None => {
                    state.back_off(&reply, now);
                    break;
                }
            }
        }
        prices
    }
}

fn is_price_jump(previous: Decimal, candidate: Decimal) -> bool {
    let above = previous
        .checked_mul(MAX_PRICE_JUMP_RATIO)
        .is_some_and(|ceiling| candidate > ceiling);
    let below = candidate
        .checked_mul(MAX_PRICE_JUMP_RATIO)
        .is_some_and(|scaled| scaled < previous);
    above || below
}

pub fn live_close(
    stored: Option<HourlyClose>,
    mark: LiveMark,
    now: DateTime<Utc>,
) -> Option<HourlyClose> {
    let age = now - mark.fetched_at;
    if age < TimeDelta::zero() || age > MAX_LIVE_MARK_AGE {
        return None;
    }
    let price = mark
        .price
        .round_dp_with_strategy(PRICE_DECIMAL_PLACES, RoundingStrategy::MidpointNearestEven);
    if price <= Decimal::ZERO || price >= PRICE_CEILING {
        return None;
    }
    if stored.is_some_and(|stored| is_price_jump(stored.close, price)) {
        return None;
    }
    Some(HourlyClose {
        hour_start: hour_floor(mark.fetched_at),
        close: price,
    })
}

pub struct LivePriceStore<'a, S> {
    stored: &'a S,
    marks: &'a BTreeMap<String, LiveMark>,
    now: DateTime<Utc>,
    served: StdMutex<BTreeSet<String>>,
}

impl<'a, S> LivePriceStore<'a, S> {
    pub fn new(stored: &'a S, marks: &'a BTreeMap<String, LiveMark>, now: DateTime<Utc>) -> Self {
        Self {
            stored,
            marks,
            now,
            served: StdMutex::new(BTreeSet::new()),
        }
    }

    pub fn live_assets(&self) -> BTreeSet<String> {
        self.served
            .lock()
            .map(|served| served.clone())
            .unwrap_or_default()
    }
}

impl<S: PriceStore> PriceStore for LivePriceStore<'_, S> {
    async fn last_stored_hour(&self, asset: &str) -> Result<Option<DateTime<Utc>>, AppError> {
        self.stored.last_stored_hour(asset).await
    }

    async fn insert_closes(
        &self,
        asset: &str,
        source: &str,
        closes: &[HourlyClose],
    ) -> Result<u64, AppError> {
        self.stored.insert_closes(asset, source, closes).await
    }

    async fn latest_close(&self, asset: &str) -> Result<Option<HourlyClose>, AppError> {
        let stored = self.stored.latest_close(asset).await?;
        let live = self
            .marks
            .get(asset)
            .and_then(|mark| live_close(stored, *mark, self.now));
        if live.is_some()
            && let Ok(mut served) = self.served.lock()
        {
            served.insert(asset.to_owned());
        }
        Ok(live.or(stored))
    }

    async fn daily_closes(
        &self,
        asset: &str,
        first_day: NaiveDate,
        last_day: NaiveDate,
    ) -> Result<BTreeMap<NaiveDate, Decimal>, AppError> {
        self.stored.daily_closes(asset, first_day, last_day).await
    }

    async fn price_series(
        &self,
        asset: &str,
        interval: PriceInterval,
        range: HourRange,
    ) -> Result<Vec<PricePoint>, AppError> {
        self.stored.price_series(asset, interval, range).await
    }
}

#[cfg(test)]
mod tests {
    use std::{
        collections::VecDeque, future::poll_fn, pin::pin, str::FromStr, sync::Arc, task::Poll,
    };

    use ledger_app::{InMemoryPriceStore, PriceStore};
    use tauri::async_runtime::block_on;

    use super::*;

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
        let body = br#"[{"symbol":"BTCUSDT","price":"64000.01000000"},{"symbol":"ETHUSDT","price":"3200.5"}]"#;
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
            let range =
                HourRange::new(at("2026-01-31T00:00:00Z"), at("2026-02-02T00:00:00Z")).unwrap();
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

    const BTC_ETH: &str =
        r#"[{"symbol":"BTCUSDT","price":"100"},{"symbol":"ETHUSDT","price":"10"}]"#;

    fn ticker(replies: Vec<TickerReply>) -> LiveTicker<FakeTicker> {
        LiveTicker::new(FakeTicker::replying(replies))
    }

    fn request_count(ticker: &LiveTicker<FakeTicker>) -> usize {
        ticker.fetcher.requests().len()
    }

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
}
