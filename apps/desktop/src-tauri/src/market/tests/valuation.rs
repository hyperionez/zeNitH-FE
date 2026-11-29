use std::sync::{Arc, Mutex as StdMutex};

use super::*;

struct RecordingTicker {
    pairs: Arc<StdMutex<Vec<String>>>,
}

impl TickerFetch for RecordingTicker {
    async fn fetch(&self, pairs: Option<&[String]>) -> TickerReply {
        self.pairs
            .lock()
            .unwrap()
            .extend(pairs.unwrap_or_default().iter().cloned());
        TickerReply::Body(br#"[{"symbol":"BTCUSDT","price":"110.5"}]"#.to_vec())
    }

    async fn fetch_trading(&self, pairs: &[String]) -> Option<BTreeMap<String, bool>> {
        self.pairs.lock().unwrap().extend(pairs.iter().cloned());
        Some(pairs.iter().map(|pair| (pair.clone(), true)).collect())
    }
}

#[test]
fn an_asset_with_a_coin_id_never_uses_the_binance_ticker() {
    block_on(async {
        let ledger = ledger().await;
        let settings = settings_with(&[]).await;
        let pairs = Arc::new(StdMutex::new(Vec::new()));
        let ticker = LiveTicker::new(RecordingTicker {
            pairs: Arc::clone(&pairs),
        });
        let dto = live_valuation(
            &ledger,
            &InMemoryPriceStore::default(),
            &settings,
            &InMemoryCategoryStore::default(),
            &ticker,
            &FixedClock,
        )
        .await
        .unwrap();
        let btc = dto.holdings.iter().find(|h| h.asset == "BTC").unwrap();
        assert!(!btc.live);
        assert_eq!(btc.price, None);
        let requested = pairs.lock().unwrap().clone();
        assert!(!requested.is_empty());
        assert!(!requested.contains(&"BTCUSDT".to_owned()));
    });
}

#[test]
fn valuation_overlays_live_marks_and_maps_decimals_as_strings() {
    block_on(async {
        let ledger = ledger().await;
        let prices = InMemoryPriceStore::default();
        prices
            .insert_closes(
                "BTC",
                "binance",
                &[HourlyClose {
                    hour_start: at("2026-02-01T09:00:00Z"),
                    close: decimal("100"),
                }],
            )
            .await
            .unwrap();
        prices
            .insert_closes(
                "SOL",
                "binance",
                &[HourlyClose {
                    hour_start: at("2026-01-30T09:00:00Z"),
                    close: decimal("50"),
                }],
            )
            .await
            .unwrap();
        let settings = settings_with(&[("BTC", "0.5")]).await;
        let mut without_coin_ids = settings.load_settings().await.unwrap();
        without_coin_ids.coin_ids.clear();
        settings.save_settings(&without_coin_ids).await.unwrap();
        let categories = InMemoryCategoryStore::default();
        categories
            .upsert_category("BTC", AssetCategory::Layer1, at("2026-01-01T00:00:00Z"))
            .await
            .unwrap();
        let ticker = live_ticker(r#"[{"symbol":"BTCUSDT","price":"110.5"}]"#);
        let dto = live_valuation(
            &ledger,
            &prices,
            &settings,
            &categories,
            &ticker,
            &FixedClock,
        )
        .await
        .unwrap();
        let btc = &dto.holdings[0];
        assert_eq!(btc.asset, "BTC");
        assert_eq!(btc.price.as_deref(), Some("110.5"));
        assert_eq!(btc.value.as_deref(), Some("221"));
        assert_eq!(btc.unrealized_pnl.as_deref(), Some("21"));
        assert_eq!(
            btc.priced_at.as_deref(),
            Some("2026-02-01T10:20:30.000000Z")
        );
        assert!(btc.live && !btc.stale);
        assert_eq!(btc.category.as_deref(), Some("layer1"));
        let eth = dto.holdings.iter().find(|h| h.asset == "ETH").unwrap();
        assert_eq!((eth.price.clone(), eth.value.clone()), (None, None));
        assert_eq!((eth.priced_at.clone(), eth.weight.clone()), (None, None));
        assert!(!eth.live);
        assert_eq!(eth.category, None);
        assert!(dto.is_partial);
        assert_eq!(dto.total_value, None);
        assert_eq!(dto.unpriced_assets, vec!["ETH".to_owned()]);
        assert_eq!(dto.cash, "499.5");
        assert_eq!(dto.dust_count, 1);
        assert_eq!(dto.dust_value, "0.5");
        let btc_drift = dto.drift.iter().find(|d| d.asset == "BTC").unwrap();
        assert_eq!(btc_drift.target_weight.as_deref(), Some("0.5"));
        assert_eq!(btc_drift.drift, None);
    });
}

#[test]
fn valuation_without_marks_uses_stored_closes_and_flags_stale_ones() {
    block_on(async {
        let ledger = InMemoryLedgerStore::default();
        for event in [
            draft(EventType::Deposit, None, None, "100"),
            draft(EventType::Buy, Some("BTC"), Some(("1", "50")), "50"),
        ] {
            record_event(&ledger, &FixedClock, &FixedSalt, event)
                .await
                .unwrap();
        }
        let prices = InMemoryPriceStore::default();
        prices
            .insert_closes(
                "BTC",
                "binance",
                &[HourlyClose {
                    hour_start: at("2026-01-30T09:00:00Z"),
                    close: decimal("60"),
                }],
            )
            .await
            .unwrap();
        let ticker = LiveTicker::new(StaticTicker(TickerReply::Failed));
        let dto = live_valuation(
            &ledger,
            &prices,
            &InMemorySettingsStore::default(),
            &InMemoryCategoryStore::default(),
            &ticker,
            &FixedClock,
        )
        .await
        .unwrap();
        let btc = &dto.holdings[0];
        assert!(!btc.live && btc.stale);
        assert_eq!(
            btc.priced_at.as_deref(),
            Some("2026-01-30T09:00:00.000000Z")
        );
        assert_eq!(dto.total_value.as_deref(), Some("110"));
        assert_eq!(
            btc.weight.as_deref(),
            Some(decimal_text(decimal("60") / decimal("110")).as_str())
        );
        assert!(!dto.is_partial);
    });
}

#[test]
fn coin_id_update_keeps_every_other_setting() {
    block_on(async {
        let store = settings_with(&[("BTC", "0.6")]).await;
        let before = store.load_settings().await.unwrap();
        let lock = Mutex::new(());
        let dto = assign_coin_id(&store, &lock, "ETH".into(), "ethereum".into())
            .await
            .unwrap();
        assert_eq!(
            dto.coin_ids,
            map(&[("BTC", "bitcoin"), ("ETH", "ethereum")])
        );
        assert_eq!(dto.target_allocation, map(&[("BTC", "0.6")]));
        assert_eq!(dto.benchmark_asset, "ETH");
        let after = store.load_settings().await.unwrap();
        assert_eq!(
            after,
            Settings {
                coin_ids: after.coin_ids.clone(),
                ..before
            }
        );
    });
}
