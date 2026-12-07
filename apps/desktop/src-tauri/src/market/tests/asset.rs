use chrono::Duration;
use ledger_app::{CostBasisPoint, PriceInterval, PricePoint, SwapRole};

use super::*;
use crate::market::asset::{
    AssetChartPeriod, SwapRoleDto, asset_chart_dto, asset_chart_view, chart_range,
};

const NOW: &str = "2026-06-30T10:20:30Z";

fn range_of(
    period: AssetChartPeriod,
    first_trade: Option<&str>,
) -> (PriceInterval, DateTime<Utc>, DateTime<Utc>) {
    let (interval, range) = chart_range(period, at(NOW), first_trade.map(at)).unwrap();
    (interval, range.start(), range.end())
}

#[test]
fn fixed_periods_end_after_the_current_hour_and_pick_their_interval() {
    let end = at("2026-06-30T11:00:00Z");
    for (period, interval, days) in [
        (AssetChartPeriod::Week, PriceInterval::OneHour, 7),
        (AssetChartPeriod::Month, PriceInterval::FourHours, 30),
        (AssetChartPeriod::Quarter, PriceInterval::OneDay, 90),
        (AssetChartPeriod::Year, PriceInterval::OneDay, 365),
    ] {
        assert_eq!(
            range_of(period, Some("2020-01-01T00:00:00Z")),
            (interval, end - Duration::days(days), end),
            "{period:?}"
        );
    }
}

#[test]
fn all_starts_a_day_before_the_first_trade_and_turns_weekly_after_two_years() {
    let end = at("2026-06-30T11:00:00Z");
    assert_eq!(
        range_of(AssetChartPeriod::All, Some("2025-03-10T08:45:00Z")),
        (PriceInterval::OneDay, at("2025-03-09T08:00:00Z"), end)
    );
    assert_eq!(
        range_of(AssetChartPeriod::All, Some("2023-01-10T08:45:00Z")),
        (PriceInterval::OneWeek, at("2023-01-09T08:00:00Z"), end)
    );
    assert_eq!(
        range_of(AssetChartPeriod::All, Some("2026-06-29T08:45:00Z")),
        (PriceInterval::OneDay, end - Duration::days(7), end)
    );
    assert_eq!(
        range_of(AssetChartPeriod::All, None),
        (PriceInterval::OneDay, end - Duration::days(365), end)
    );
}

#[test]
fn asset_chart_passes_prices_and_cost_basis_as_unchanged_strings() {
    let (_, range) = chart_range(AssetChartPeriod::Week, at(NOW), None).unwrap();
    let dto = asset_chart_dto(
        "SOL".into(),
        range,
        vec![PricePoint {
            bucket_start: at("2026-06-29T00:00:00Z"),
            close: decimal("142.123456789"),
        }],
        vec![
            CostBasisPoint {
                seq: 7,
                occurred_at: at("2026-06-28T12:00:00Z"),
                event_type: EventType::Buy,
                quantity: decimal("1.5"),
                price_usd: Some(decimal("140.05")),
                held_quantity: decimal("1.5"),
                average_cost: Some(decimal("140.0533333333333333333333333")),
                swap_role: None,
                counter_asset: None,
            },
            CostBasisPoint {
                seq: 9,
                occurred_at: at("2026-06-29T12:00:00Z"),
                event_type: EventType::CoinLoss,
                quantity: decimal("1.5"),
                price_usd: None,
                held_quantity: Decimal::ZERO,
                average_cost: None,
                swap_role: None,
                counter_asset: None,
            },
        ],
    );

    assert_eq!(dto.asset, "SOL");
    assert_eq!(dto.end, "2026-06-30T11:00:00.000000Z");
    assert_eq!(dto.points[0].close, "142.123456789");
    assert_eq!(dto.points[0].at, "2026-06-29T00:00:00.000000Z");
    let buy = &dto.trades[0];
    assert_eq!(
        (buy.seq, buy.event_type.as_str(), buy.quantity.as_str()),
        (7, "BUY", "1.5")
    );
    assert_eq!(buy.price_usd.as_deref(), Some("140.05"));
    assert_eq!(
        buy.average_cost.as_deref(),
        Some("140.0533333333333333333333333")
    );
    let loss = &dto.trades[1];
    assert_eq!(loss.event_type, "COIN_LOSS");
    assert_eq!(
        (loss.price_usd.clone(), loss.average_cost.clone()),
        (None, None)
    );
    assert_eq!(loss.held_quantity, "0");
    assert_eq!((buy.swap_role, buy.counter_asset.as_deref()), (None, None));
}

#[test]
fn asset_chart_maps_swap_role_and_counter_asset_for_both_sides() {
    let (_, range) = chart_range(AssetChartPeriod::Week, at(NOW), None).unwrap();
    let dto = asset_chart_dto(
        "ETH".into(),
        range,
        vec![],
        vec![
            CostBasisPoint {
                seq: 4,
                occurred_at: at("2026-06-28T12:00:00Z"),
                event_type: EventType::Swap,
                quantity: decimal("1"),
                price_usd: Some(decimal("1200")),
                held_quantity: Decimal::ZERO,
                average_cost: None,
                swap_role: Some(SwapRole::Outgoing),
                counter_asset: Some("BTC".into()),
            },
            CostBasisPoint {
                seq: 5,
                occurred_at: at("2026-06-29T12:00:00Z"),
                event_type: EventType::Swap,
                quantity: decimal("0.5"),
                price_usd: Some(decimal("1195")),
                held_quantity: decimal("0.5"),
                average_cost: Some(decimal("1195")),
                swap_role: Some(SwapRole::Incoming),
                counter_asset: Some("SOL".into()),
            },
        ],
    );
    assert_eq!(dto.trades[0].swap_role, Some(SwapRoleDto::Outgoing));
    assert_eq!(dto.trades[0].counter_asset.as_deref(), Some("BTC"));
    assert_eq!(dto.trades[1].swap_role, Some(SwapRoleDto::Incoming));
    assert_eq!(dto.trades[1].counter_asset.as_deref(), Some("SOL"));
    let json = serde_json::to_value(&dto).unwrap();
    assert_eq!(json["trades"][0]["swap_role"], "outgoing");
    assert_eq!(json["trades"][0]["counter_asset"], "BTC");
    assert_eq!(json["trades"][1]["swap_role"], "incoming");
    assert_eq!(json["trades"][1]["counter_asset"], "SOL");

    block_on(async {
        let store = InMemoryLedgerStore::default();
        let prices = InMemoryPriceStore::default();
        for event in [
            draft(EventType::Deposit, None, None, "1000"),
            draft(EventType::Buy, Some("ETH"), Some(("1", "1000")), "1000"),
            EventDraft {
                event_type: EventType::Swap,
                asset: Some("ETH".into()),
                quantity: Some(decimal("1")),
                price_usd: None,
                amount_usd: decimal("1200"),
                fee_usd: decimal("2.4"),
                note: None,
                reverses_seq: None,
                occurred_at: at("2026-01-03T10:00:00Z"),
                source: "manual".into(),
                to_asset: Some("BTC".into()),
                to_quantity: Some(decimal("0.02")),
            },
        ] {
            record_event(&store, &FixedClock, &FixedSalt, event)
                .await
                .unwrap();
        }
        let eth = asset_chart_view(
            &store,
            &prices,
            &FixedClock,
            "ETH".into(),
            AssetChartPeriod::All,
        )
        .await
        .unwrap();
        let eth_swap = eth.trades.last().unwrap();
        assert_eq!(eth_swap.event_type, "SWAP");
        assert_eq!(eth_swap.swap_role, Some(SwapRoleDto::Outgoing));
        assert_eq!(eth_swap.counter_asset.as_deref(), Some("BTC"));

        let btc = asset_chart_view(
            &store,
            &prices,
            &FixedClock,
            "BTC".into(),
            AssetChartPeriod::All,
        )
        .await
        .unwrap();
        let btc_swap = btc.trades.last().unwrap();
        assert_eq!(btc_swap.event_type, "SWAP");
        assert_eq!(btc_swap.swap_role, Some(SwapRoleDto::Incoming));
        assert_eq!(btc_swap.counter_asset.as_deref(), Some("ETH"));
    });
}
