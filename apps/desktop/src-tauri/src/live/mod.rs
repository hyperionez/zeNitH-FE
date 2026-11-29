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
const EXCHANGE_INFO_PATH: &str = "/api/v3/exchangeInfo";
const TRADING_STATUS: &str = "TRADING";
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

    fn fetch_trading(
        &self,
        pairs: &[String],
    ) -> impl Future<Output = Option<BTreeMap<String, bool>>> + Send;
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

fn pairs_url(path: &str, pairs: Option<&[String]>) -> Option<Url> {
    let mut url = Url::parse(BINANCE_PUBLIC_URL).ok()?;
    url.set_path(path);
    if let Some(pairs) = pairs {
        let symbols = serde_json::to_string(pairs).ok()?;
        url.query_pairs_mut().append_pair("symbols", &symbols);
    }
    Some(url)
}

fn ticker_url(pairs: Option<&[String]>) -> Option<Url> {
    pairs_url(TICKER_PATH, pairs)
}

fn exchange_info_url(pairs: &[String]) -> Option<Url> {
    let mut url = pairs_url(EXCHANGE_INFO_PATH, Some(pairs))?;
    url.query_pairs_mut()
        .append_pair("showPermissionSets", "false");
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

    async fn fetch_trading(&self, pairs: &[String]) -> Option<BTreeMap<String, bool>> {
        let client = self.client.as_ref()?;
        let response = client.get(exchange_info_url(pairs)?).send().await.ok()?;
        if !response.status().is_success() {
            return None;
        }
        parse_trading(&capped_body(response).await?)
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

#[derive(Deserialize)]
struct PairStatusRow {
    symbol: String,
    status: String,
}

#[derive(Deserialize)]
struct ExchangeInfo {
    symbols: Vec<PairStatusRow>,
}

pub fn parse_trading(body: &[u8]) -> Option<BTreeMap<String, bool>> {
    if body.len() > MAX_TICKER_BODY_BYTES {
        return None;
    }
    let info: ExchangeInfo = serde_json::from_slice(body).ok()?;
    Some(
        info.symbols
            .into_iter()
            .map(|row| (row.symbol, row.status == TRADING_STATUS))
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
    trading: BTreeMap<String, DateTime<Utc>>,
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
        state.trading.clear();
        state.fallback_paused.clear();
    }

    pub async fn marks(&self, assets: &[String], now: DateTime<Utc>) -> BTreeMap<String, LiveMark> {
        let requested_at = Instant::now();
        let mut state = self.state.lock().await;
        state
            .unlisted
            .retain(|_, since| now - *since < UNLISTED_TTL);
        state.trading.retain(|_, since| now - *since < UNLISTED_TTL);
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
        let prices = self.trading_only(&mut state, prices, now).await;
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

    async fn trading_only(
        &self,
        state: &mut TickerState,
        prices: BTreeMap<String, Decimal>,
        now: DateTime<Utc>,
    ) -> BTreeMap<String, Decimal> {
        let unchecked: Vec<String> = prices
            .keys()
            .filter(|pair| !state.trading.contains_key(*pair))
            .cloned()
            .collect();
        for batch in unchecked.chunks(MAX_PAIRS_PER_REQUEST) {
            let Some(trading) = self.fetcher.fetch_trading(batch).await else {
                state.back_off(&TickerReply::Failed, now);
                break;
            };
            for pair in batch {
                if trading.get(pair) == Some(&true) {
                    state.trading.insert(pair.clone(), now);
                } else {
                    state.unlisted.insert(pair.clone(), now);
                }
            }
        }
        prices
            .into_iter()
            .filter(|(pair, _)| state.trading.contains_key(pair))
            .collect()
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
mod tests;
