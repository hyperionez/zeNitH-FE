use std::{
    future::poll_fn,
    pin::pin,
    str::FromStr,
    sync::{
        Arc,
        atomic::{AtomicU32, Ordering},
    },
    task::Poll,
    time::Duration,
};

use chrono::{DateTime, TimeDelta, Utc};
use ledger_app::{
    AppError, AssetCategory, CategoryOutcome, CoinCandidate, EventDraft, HourlyClose,
    InMemoryCategoryStore, InMemoryLedgerStore, InMemoryPriceStore, InMemorySettingsStore,
    MAX_TARGET_ALLOCATION_ENTRIES, PriceFailureKind, PriceLookup, RefreshOutcome, SaltSource,
    SourcedCloses, record_event,
};
use ledger_core::EventType;
use tauri::async_runtime::{block_on, spawn};

use super::*;
use crate::{dto::decimal_text, live::TickerReply};

mod asset;
mod forecast;
mod overview;
mod risk;
mod updates;
mod valuation;

struct FixedClock;

impl Clock for FixedClock {
    fn now(&self) -> DateTime<Utc> {
        at("2026-02-01T10:20:30Z")
    }
}

struct FixedSalt;

impl SaltSource for FixedSalt {
    fn next_salt(&self) -> Result<[u8; 32], AppError> {
        Ok([7; 32])
    }
}

struct NoSleep;

impl Sleeper for NoSleep {
    async fn sleep(&self, _duration: Duration) {}
}

struct StaticTicker(TickerReply);

impl TickerFetch for StaticTicker {
    async fn fetch(&self, _pairs: Option<&[String]>) -> TickerReply {
        self.0.clone()
    }

    async fn fetch_trading(&self, pairs: &[String]) -> Option<BTreeMap<String, bool>> {
        Some(pairs.iter().map(|pair| (pair.clone(), true)).collect())
    }
}

struct FakeSource;

fn closes_from(range: HourRange, prices: &[&str]) -> PriceLookup {
    PriceLookup::Found(SourcedCloses {
        source: "binance".into(),
        closes: prices
            .iter()
            .zip(0..)
            .map(|(price, offset)| HourlyClose {
                hour_start: range.start() + TimeDelta::hours(offset),
                close: decimal(price),
            })
            .collect(),
    })
}

fn candidate() -> CoinCandidate {
    CoinCandidate {
        id: "made-up-coin".into(),
        symbol: "eth".into(),
        name: "Made Up".into(),
    }
}

impl PriceSource for FakeSource {
    async fn hourly_closes(
        &self,
        asset: &str,
        _coin_id: Option<&str>,
        range: HourRange,
    ) -> Result<PriceLookup, AppError> {
        match asset {
            "BTC" => Ok(closes_from(range, &["100", "101"])),
            "ETH" => Ok(PriceLookup::NeedsCoinId(vec![candidate()])),
            "SOL" => Ok(closes_from(range, &["10", "200"])),
            _ => Err(AppError::PriceSource {
                kind: PriceFailureKind::Status(503),
                detail: "made-up".into(),
            }),
        }
    }
}

impl CategorySource for FakeSource {
    async fn coin_categories(&self, _coin_id: &str) -> Result<Vec<String>, AppError> {
        Ok(vec!["Layer 1 (L1)".into()])
    }
}

fn at(text: &str) -> DateTime<Utc> {
    DateTime::parse_from_rfc3339(text)
        .unwrap()
        .with_timezone(&Utc)
}

fn decimal(text: &str) -> Decimal {
    Decimal::from_str(text).unwrap()
}

fn draft(
    event_type: EventType,
    asset: Option<&str>,
    quantity_and_price: Option<(&str, &str)>,
    amount: &str,
) -> EventDraft {
    EventDraft {
        event_type,
        asset: asset.map(str::to_owned),
        quantity: quantity_and_price.map(|(quantity, _)| decimal(quantity)),
        price_usd: quantity_and_price.map(|(_, price)| decimal(price)),
        amount_usd: decimal(amount),
        fee_usd: Decimal::ZERO,
        note: None,
        reverses_seq: None,
        occurred_at: at("2026-01-02T10:00:00Z"),
        source: "manual".into(),
        to_asset: None,
        to_quantity: None,
    }
}

async fn ledger() -> InMemoryLedgerStore {
    let store = InMemoryLedgerStore::default();
    for event in [
        draft(EventType::Deposit, None, None, "1000"),
        draft(EventType::Buy, Some("BTC"), Some(("2", "100")), "200"),
        draft(EventType::Buy, Some("ETH"), Some(("10", "30")), "300"),
        draft(EventType::Buy, Some("SOL"), Some(("0.01", "50")), "0.5"),
    ] {
        record_event(&store, &FixedClock, &FixedSalt, event)
            .await
            .unwrap();
    }
    store
}

fn map(entries: &[(&str, &str)]) -> BTreeMap<String, String> {
    entries
        .iter()
        .map(|(key, value)| ((*key).to_owned(), (*value).to_owned()))
        .collect()
}

async fn settings_with(entries: &[(&str, &str)]) -> InMemorySettingsStore {
    let store = InMemorySettingsStore::default();
    let settings = Settings {
        risk_free_rate: decimal("0.04"),
        benchmark_asset: "ETH".into(),
        target_allocation: entries
            .iter()
            .map(|(asset, weight)| ((*asset).to_owned(), decimal(weight)))
            .collect(),
        backup_target: Some("made-up-target".into()),
        backup_interval_hours: Some(24),
        coin_ids: BTreeMap::from([("BTC".into(), "bitcoin".into())]),
    };
    store.save_settings(&settings).await.unwrap();
    store
}

type Flight = SingleFlight<u32, String>;

fn counted(runs: &AtomicU32, value: Result<(), String>) -> Result<u32, String> {
    let run = runs.fetch_add(1, Ordering::SeqCst) + 1;
    value.map(|()| run)
}

#[test]
fn single_flight_coalesces_overlapping_runs() {
    let flight = Flight::new();
    let runs = AtomicU32::new(0);
    let gate = Mutex::new(());
    block_on(async {
        let closed = gate.lock().await;
        let mut first = pin!(flight.run(Instant::now(), Duration::ZERO, async {
            let _open = gate.lock().await;
            counted(&runs, Ok(()))
        }));
        let mut second = pin!(flight.run(Instant::now(), Duration::ZERO, async {
            counted(&runs, Ok(()))
        }));
        poll_fn(|context| {
            assert!(first.as_mut().poll(context).is_pending());
            assert!(second.as_mut().poll(context).is_pending());
            Poll::Ready(())
        })
        .await;
        drop(closed);
        assert_eq!((first.await, second.await), (Ok(1), Ok(1)));
    });
    assert_eq!(runs.load(Ordering::SeqCst), 1);
}

#[test]
fn a_forgotten_success_is_not_reused_for_the_next_database() {
    let flight = Flight::new();
    let runs = AtomicU32::new(0);
    block_on(async {
        let first = flight
            .run(Instant::now(), REFRESH_REUSE_FOR, async {
                counted(&runs, Ok(()))
            })
            .await;
        let reused = flight
            .run(Instant::now(), REFRESH_REUSE_FOR, async {
                counted(&runs, Ok(()))
            })
            .await;
        flight.forget().await;
        let fresh = flight
            .run(Instant::now(), REFRESH_REUSE_FOR, async {
                counted(&runs, Ok(()))
            })
            .await;
        assert_eq!((first, reused, fresh), (Ok(1), Ok(1), Ok(2)));
    });
    assert_eq!(runs.load(Ordering::SeqCst), 2);
}

#[test]
fn overlapping_waiters_share_an_error_but_a_later_call_runs_again() {
    let flight = Flight::new();
    let runs = AtomicU32::new(0);
    let gate = Mutex::new(());
    block_on(async {
        let closed = gate.lock().await;
        let mut first = pin!(flight.run(Instant::now(), REFRESH_REUSE_FOR, async {
            let _open = gate.lock().await;
            counted(&runs, Err("made-up failure".into()))
        }));
        let mut second = pin!(flight.run(Instant::now(), REFRESH_REUSE_FOR, async {
            counted(&runs, Ok(()))
        }));
        poll_fn(|context| {
            assert!(first.as_mut().poll(context).is_pending());
            assert!(second.as_mut().poll(context).is_pending());
            Poll::Ready(())
        })
        .await;
        drop(closed);
        let failed = Err("made-up failure".to_owned());
        assert_eq!((first.await, second.await), (failed.clone(), failed));
        let retried = flight
            .run(Instant::now(), REFRESH_REUSE_FOR, async {
                counted(&runs, Ok(()))
            })
            .await;
        assert_eq!(retried, Ok(2));
    });
}

#[test]
fn a_panicking_run_releases_the_slot() {
    let flight = Arc::new(Flight::new());
    let panicking = Arc::clone(&flight);
    let joined = block_on(spawn(async move {
        panicking
            .run(Instant::now(), REFRESH_REUSE_FOR, async {
                panic!("made-up panic")
            })
            .await
    }));
    assert!(joined.is_err());
    let next = block_on(flight.run(Instant::now(), REFRESH_REUSE_FOR, async { Ok(7) }));
    assert_eq!(next, Ok(7));
}

#[test]
fn a_recent_success_is_reused_until_the_minimum_interval_passes() {
    let flight = Flight::new();
    let runs = AtomicU32::new(0);
    block_on(async {
        let first = flight
            .run(Instant::now(), REFRESH_REUSE_FOR, async {
                counted(&runs, Ok(()))
            })
            .await;
        let within = flight
            .run(Instant::now(), REFRESH_REUSE_FOR, async {
                counted(&runs, Ok(()))
            })
            .await;
        let soon = Instant::now() + Duration::from_secs(29);
        let near_end = flight
            .run(soon, REFRESH_REUSE_FOR, async { counted(&runs, Ok(())) })
            .await;
        assert_eq!((first, within, near_end), (Ok(1), Ok(1), Ok(1)));
        let after = Instant::now() + REFRESH_REUSE_FOR + Duration::from_secs(1);
        let rerun = flight
            .run(after, REFRESH_REUSE_FOR, async { counted(&runs, Ok(())) })
            .await;
        assert_eq!(rerun, Ok(2));
    });
}

#[test]
fn target_map_is_limited_at_the_command_boundary() {
    let full: BTreeMap<String, String> = (0..MAX_TARGET_ALLOCATION_ENTRIES)
        .map(|index| (format!("A{index}"), "0".to_owned()))
        .collect();
    assert_eq!(
        target_allocation(full.clone()).unwrap().len(),
        MAX_TARGET_ALLOCATION_ENTRIES
    );
    let mut over = full;
    over.insert("OVER".into(), "0".into());
    assert_eq!(
        target_allocation(over).unwrap_err().kind,
        CommandErrorKind::InvalidSettings
    );
    for symbol in ["", "btc", "BTC ", "B-TC", "BТС", &"A".repeat(21)] {
        assert_eq!(
            target_allocation(map(&[(symbol, "0.1")])).unwrap_err().kind,
            CommandErrorKind::InvalidSettings,
            "{symbol:?}"
        );
    }
    let duplicated: BTreeMap<String, String> =
        serde_json::from_str(r#"{"BTC":"0.9","BTC":"0.2"}"#).unwrap();
    assert_eq!(
        target_allocation(duplicated).unwrap(),
        BTreeMap::from([("BTC".to_owned(), decimal("0.2"))])
    );
}

#[test]
fn exponent_decimals_serialise_as_plain_strings() {
    let tiny = Decimal::from_scientific("2.5e-8").unwrap();
    let large = Decimal::from_scientific("1.5e10").unwrap();
    let outcome = refresh_outcome_dto(RefreshOutcome::JumpNeedsConfirmation {
        hour: at("2026-02-01T08:00:00Z"),
        previous_close: large,
        candidate_close: tiny,
        inserted: 0,
    });
    let RefreshOutcomeDto::JumpNeedsConfirmation {
        previous_close,
        candidate_close,
        ..
    } = outcome
    else {
        panic!("expected a jump confirmation");
    };
    assert_eq!(previous_close, "15000000000");
    assert_eq!(candidate_close, "0.000000025");
    let weights = market_settings_dto(&Settings {
        target_allocation: BTreeMap::from([(
            "BTC".to_owned(),
            Decimal::from_scientific("5e-1").unwrap(),
        )]),
        ..Settings::default()
    });
    assert_eq!(weights.target_allocation["BTC"], "0.5");
}

#[test]
fn refresh_reports_every_outcome_the_ui_acts_on() {
    block_on(async {
        let ledger = ledger().await;
        let prices = InMemoryPriceStore::default();
        let settings = settings_with(&[("ADA", "0.1")]).await;
        let categories = InMemoryCategoryStore::default();
        let report = refresh_market_data(
            &ledger,
            &prices,
            &settings,
            &categories,
            &FakeSource,
            &FakeSource,
            &FixedClock,
            &NoSleep,
        )
        .await
        .unwrap();
        assert_eq!(report.complete_through, "2026-02-01T10:00:00.000000Z");
        let outcome = |asset: &str| {
            report
                .prices
                .iter()
                .find(|refresh| refresh.asset == asset)
                .unwrap()
                .outcome
                .clone()
        };
        let assets: Vec<&str> = report.prices.iter().map(|r| r.asset.as_str()).collect();
        assert_eq!(assets, vec!["ADA", "BTC", "ETH", "SOL"]);
        assert_eq!(
            outcome("ADA"),
            RefreshOutcomeDto::Failed {
                failure: PriceFailureDto::Status,
                http_status: Some(503),
                retryable: true,
            }
        );
        assert!(matches!(
            outcome("BTC"),
            RefreshOutcomeDto::Stored { inserted: 2, .. }
        ));
        assert_eq!(
            outcome("ETH"),
            RefreshOutcomeDto::NeedsCoinId {
                candidates: vec![CoinCandidateDto {
                    id: "made-up-coin".into(),
                    symbol: "eth".into(),
                    name: "Made Up".into(),
                }],
            }
        );
        let RefreshOutcomeDto::JumpNeedsConfirmation {
            previous_close,
            candidate_close,
            ..
        } = outcome("SOL")
        else {
            panic!("expected a jump confirmation");
        };
        assert_eq!(
            (previous_close.as_str(), candidate_close.as_str()),
            ("10", "200")
        );
        assert_eq!(
            report.categories,
            vec![
                CategoryRefreshDto {
                    asset: "BTC".into(),
                    outcome: CategoryOutcomeDto::Categorized {
                        category: "layer1".into()
                    },
                },
                CategoryRefreshDto {
                    asset: "ETH".into(),
                    outcome: CategoryOutcomeDto::NoCoinId,
                },
                CategoryRefreshDto {
                    asset: "SOL".into(),
                    outcome: CategoryOutcomeDto::NoCoinId,
                },
            ]
        );
    });
}

#[test]
fn refresh_market_data_includes_assets_acquired_only_via_swap() {
    block_on(async {
        let store = InMemoryLedgerStore::default();
        for event in [
            draft(EventType::Deposit, None, None, "1000"),
            draft(EventType::Buy, Some("ETH"), Some(("1", "1000")), "1000"),
            EventDraft {
                event_type: EventType::Swap,
                asset: Some("ETH".into()),
                quantity: Some(decimal("1")),
                price_usd: None,
                amount_usd: decimal("1200"),
                fee_usd: decimal("0"),
                note: None,
                reverses_seq: None,
                occurred_at: at("2026-01-03T10:00:00Z"),
                source: "manual".into(),
                to_asset: Some("DOT".into()),
                to_quantity: Some(decimal("150")),
            },
        ] {
            record_event(&store, &FixedClock, &FixedSalt, event)
                .await
                .unwrap();
        }
        let prices = InMemoryPriceStore::default();
        let settings = settings_with(&[]).await;
        let categories = InMemoryCategoryStore::default();
        let report = refresh_market_data(
            &store,
            &prices,
            &settings,
            &categories,
            &FakeSource,
            &FakeSource,
            &FixedClock,
            &NoSleep,
        )
        .await
        .unwrap();
        let assets: Vec<&str> = report.prices.iter().map(|r| r.asset.as_str()).collect();
        assert!(assets.contains(&"DOT"), "{assets:?}");
        assert!(
            report.categories.iter().any(|entry| entry.asset == "DOT"),
            "{:?}",
            report.categories
        );
    });
}

fn live_ticker(body: &str) -> LiveTicker<StaticTicker> {
    LiveTicker::new(StaticTicker(TickerReply::Body(body.as_bytes().to_vec())))
}

struct PriceAndSettings {
    prices: InMemoryPriceStore,
    settings: InMemorySettingsStore,
}

impl PriceStore for PriceAndSettings {
    async fn last_stored_hour(&self, asset: &str) -> Result<Option<DateTime<Utc>>, AppError> {
        self.prices.last_stored_hour(asset).await
    }

    async fn insert_closes(
        &self,
        asset: &str,
        source: &str,
        closes: &[HourlyClose],
    ) -> Result<u64, AppError> {
        self.prices.insert_closes(asset, source, closes).await
    }

    async fn latest_close(&self, asset: &str) -> Result<Option<HourlyClose>, AppError> {
        self.prices.latest_close(asset).await
    }

    async fn daily_closes(
        &self,
        asset: &str,
        first_day: chrono::NaiveDate,
        last_day: chrono::NaiveDate,
    ) -> Result<BTreeMap<chrono::NaiveDate, Decimal>, AppError> {
        self.prices.daily_closes(asset, first_day, last_day).await
    }

    async fn price_series(
        &self,
        asset: &str,
        interval: ledger_app::PriceInterval,
        range: HourRange,
    ) -> Result<Vec<ledger_app::PricePoint>, AppError> {
        self.prices.price_series(asset, interval, range).await
    }
}

impl SettingsStore for PriceAndSettings {
    async fn load_settings(&self) -> Result<Settings, AppError> {
        self.settings.load_settings().await
    }

    async fn save_settings(&self, settings: &Settings) -> Result<(), AppError> {
        self.settings.save_settings(settings).await
    }
}
