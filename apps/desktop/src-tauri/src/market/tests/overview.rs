use chrono::NaiveDate;
use ledger_app::{
    AssetCoverage, AssetMarketStats, CarriedPrice, CoveredDailyReturn, PerformanceOverview,
    PerformancePeriod, PeriodPerformance, RebalanceLeg, RebalancePlan, RebalanceSkip, Undefined,
};

use super::*;

fn day(text: &str) -> NaiveDate {
    NaiveDate::parse_from_str(text, "%Y-%m-%d").unwrap()
}

#[test]
fn performance_overview_passes_money_as_unchanged_strings() {
    let dto = performance_overview_dto(PerformanceOverview {
        as_of: at("2026-02-01T10:20:30Z"),
        benchmark_asset: "BTC".into(),
        value_now: decimal("1234.5678"),
        held_at_cost: vec!["ETH".into()],
        periods: vec![PeriodPerformance {
            period: PerformancePeriod::YearToDate,
            start: at("2026-01-01T00:00:00Z"),
            starts_at_inception: false,
            start_value: Ok(decimal("1000.1")),
            change_usd: Ok(decimal("-12.34")),
            change_ratio: Ok(decimal("0.0123")),
            net_flow_usd: Ok(decimal("50.5")),
            time_weighted_return: Ok(decimal("0.0456")),
            benchmark_return: Err(Undefined::NoHistory),
            excess_return: Err(Undefined::NotComputable),
            held_at_cost: vec!["ETH".into()],
            carried_prices: vec![CarriedPrice {
                asset: "SOL".into(),
                close_day: day("2025-12-30"),
                age_days: 2,
            }],
        }],
        daily: vec![CoveredDailyReturn {
            day: day("2026-01-31"),
            value: Ok(decimal("1200.0001")),
            flow: Ok(Decimal::ZERO),
            daily_return: Ok(decimal("-0.0007")),
            held_at_cost: Vec::new(),
            carried_prices: Vec::new(),
        }],
    });
    assert_eq!(dto.value_now, "1234.5678");
    let period = &dto.periods[0];
    assert_eq!(period.period, PerformancePeriodDto::YearToDate);
    assert_eq!(period.start_value.as_deref(), Some("1000.1"));
    assert_eq!(period.change_usd.as_deref(), Some("-12.34"));
    assert_eq!(period.net_flow_usd.as_deref(), Some("50.5"));
    assert_eq!(period.time_weighted_return.as_deref(), Some("0.0456"));
    assert_eq!(period.benchmark_return, None);
    assert!(period.partial);
    assert_eq!(period.carried_prices[0].close_day, "2025-12-30");
    assert_eq!(dto.daily[0].value.as_deref(), Some("1200.0001"));
    assert_eq!(dto.daily[0].daily_return.as_deref(), Some("-0.0007"));
    assert!(!dto.daily[0].partial);
}

#[test]
fn market_stats_pass_money_as_unchanged_strings() {
    let dto = market_stats_dto(AssetMarketStats {
        asset: "BTC".into(),
        held: true,
        targeted: false,
        is_benchmark: true,
        last_price: Some(decimal("43210.12345678")),
        priced_at: Some(at("2026-02-01T10:00:00Z")),
        change_24h: Some(decimal("-0.0321")),
        change_7d: Some(decimal("0.1")),
        change_30d: None,
        pnl_24h_usd: Some(decimal("-12.3")),
        pnl_24h_bps: Some(decimal("-4.56")),
    });
    assert_eq!(dto.last_price.as_deref(), Some("43210.12345678"));
    assert_eq!(dto.change_24h.as_deref(), Some("-0.0321"));
    assert_eq!(dto.change_30d, None);
    assert_eq!(dto.pnl_24h_usd.as_deref(), Some("-12.3"));
    assert_eq!(dto.pnl_24h_bps.as_deref(), Some("-4.56"));
}

fn leg(asset: &str, delta: &str, scaled_to_cash: bool) -> RebalanceLeg {
    RebalanceLeg {
        asset: asset.into(),
        price: Some(decimal("25.50")),
        priced_at: Some(at("2026-02-01T10:00:00Z")),
        stale: false,
        current_value: Some(decimal("100.00")),
        current_weight: Some(decimal("0.25")),
        target_weight: decimal("0.3"),
        target_value: Some(decimal("120.00")),
        value_delta: Some(decimal(delta)),
        quantity_delta: Some(decimal("0.78431373")),
        skipped: None,
        scaled_to_cash,
    }
}

#[test]
fn rebalance_plan_passes_money_as_unchanged_strings_and_flags_cash_short() {
    let skipped = RebalanceLeg {
        skipped: Some(RebalanceSkip::BelowThreshold),
        ..leg("SOL", "0.40", false)
    };
    let dto = rebalance_plan_dto(RebalancePlan {
        priced_value: decimal("400.25"),
        legs: vec![leg("ETH", "20.5", true), skipped],
        cash_after: decimal("0.75"),
        unpriced_assets: vec!["XYZ".into()],
    });
    assert!(dto.cash_short);
    assert_eq!(dto.priced_value, "400.25");
    assert_eq!(dto.cash_after, "0.75");
    let eth = &dto.legs[0];
    assert_eq!(eth.value_delta.as_deref(), Some("20.5"));
    assert_eq!(eth.quantity_delta.as_deref(), Some("0.78431373"));
    assert_eq!(eth.target_weight, "0.3");
    assert_eq!(dto.legs[1].skipped, Some(RebalanceSkipDto::BelowThreshold));
}

#[test]
fn price_coverage_passes_closes_as_unchanged_strings_with_route_and_status() {
    let coverage = |asset: &str, coin_id: Option<&str>, missing_days| AssetCoverage {
        asset: asset.into(),
        held: true,
        targeted: false,
        is_benchmark: false,
        symbol_valid: true,
        coin_id: coin_id.map(str::to_owned),
        latest_close: Some(HourlyClose {
            hour_start: at("2026-02-01T09:00:00Z"),
            close: decimal("0.00001234"),
        }),
        has_stored_closes: true,
        last_stored_hour: Some(at("2026-02-01T09:00:00Z")),
        first_close_day: Some(day("2025-12-01")),
        last_close_day: Some(day("2026-01-31")),
        missing_days,
    };
    let now = at("2026-02-01T10:20:30Z");
    let listed = coverage_dto(coverage("BTC", None, 0), now);
    assert_eq!(listed.stored_close.as_deref(), Some("0.00001234"));
    assert_eq!(listed.source, PriceRouteDto::Binance);
    assert_eq!(listed.status, CoverageStatusDto::Ok);
    let routed = coverage_dto(coverage("BTC", Some("made-up-coin"), 3), now);
    assert_eq!(routed.source, PriceRouteDto::Coingecko);
    assert_eq!(routed.status, CoverageStatusDto::Gaps);
}
