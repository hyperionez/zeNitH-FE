use chrono::NaiveDate;
use ledger_app::{
    AssetShock, ExcludedAsset, ExclusionReason, ForwardRisk, HistoricalRisk, PerformanceMetrics,
    RiskReport, RiskWindow, ShockMethod, StressReport, StressResult, StressScenario, Undefined,
};

use super::*;

fn day(text: &str) -> NaiveDate {
    NaiveDate::parse_from_str(text, "%Y-%m-%d").unwrap()
}

fn metrics(value_at_risk: Option<f64>) -> PerformanceMetrics {
    PerformanceMetrics {
        days: 90,
        total_return: 0.125,
        annualized_return: Some(f64::INFINITY),
        annualized_volatility: Some(0.61),
        max_drawdown: -0.2,
        sharpe_ratio: Some(f64::NAN),
        sortino_ratio: None,
        calmar_ratio: None,
        value_at_risk,
        conditional_value_at_risk: Some(-0.07),
        best_day: None,
        worst_day: None,
        positive_day_ratio: None,
    }
}

#[test]
fn risk_free_rate_is_entered_as_percent_and_stored_as_an_exact_fraction() {
    block_on(async {
        let store = settings_with(&[]).await;
        let lock = Mutex::new(());
        let saved = replace_risk_free_rate(&store, &lock, "4.5".into())
            .await
            .unwrap();
        assert_eq!(saved.risk_free_rate_percent, "4.5");
        assert_eq!(
            store.load_settings().await.unwrap().risk_free_rate,
            decimal("0.045")
        );
        let before = store.load_settings().await.unwrap();
        for (percent, kind) in [
            ("abc", CommandErrorKind::InvalidQuery),
            ("", CommandErrorKind::InvalidQuery),
            ("150", CommandErrorKind::InvalidSettings),
            ("-101", CommandErrorKind::InvalidSettings),
            ("0.0000001", CommandErrorKind::InvalidSettings),
        ] {
            let error = replace_risk_free_rate(&store, &lock, percent.into())
                .await
                .unwrap_err();
            assert_eq!(error.kind, kind, "{percent}");
        }
        assert_eq!(store.load_settings().await.unwrap(), before);
    });
}

#[test]
fn risk_statistics_cross_as_text_and_non_finite_values_become_null() {
    let dto = risk_report_dto(RiskReport {
        window: RiskWindow::NinetyDays,
        through_day: day("2026-02-01"),
        risk_free_rate: decimal("0.04"),
        benchmark_asset: "BTC".into(),
        forward: Ok(ForwardRisk {
            first_day: day("2025-11-03"),
            excluded_assets: vec![ExcludedAsset {
                asset: "NEW".into(),
                reason: ExclusionReason::ShortHistory { days: 12 },
            }],
            assets: Vec::new(),
            metrics: metrics(Some(-0.05)),
            benchmark: Err(Undefined::NoHistory),
            diversification_ratio: None,
            herfindahl_index: Some(0.3),
            effective_position_count: None,
            largest_weight: None,
        }),
        historical: HistoricalRisk {
            daily_returns: Vec::new(),
            partial_days: 3,
            metrics: Err(Undefined::NoHistory),
            equity_curve: Vec::new(),
            benchmark: Err(Undefined::NoHistory),
        },
    });
    assert_eq!(dto.risk_free_rate, "0.04");
    let forward = dto.forward.unwrap();
    assert_eq!(forward.metrics.value_at_risk.as_deref(), Some("-0.05"));
    assert_eq!(forward.metrics.total_return.as_deref(), Some("0.125"));
    assert_eq!(forward.metrics.annualized_return, None);
    assert_eq!(forward.metrics.sharpe_ratio, None);
    assert_eq!(forward.benchmark, None);
    assert_eq!(
        forward.excluded_assets,
        vec![ExclusionDto::ShortHistory {
            asset: "NEW".into(),
            days: 12
        }]
    );
    assert_eq!(dto.forward_undefined, None);
    assert_eq!(dto.historical, None);
    assert_eq!(dto.historical_partial_days, 3);
}

#[test]
fn stress_report_passes_money_as_unchanged_strings() {
    let result = StressResult {
        scenario: StressScenario::BenchmarkAndAltcoinShock {
            benchmark_shock: -0.2,
            altcoin_shock: -0.4,
        },
        impact_usd: decimal("-321.0987"),
        impact_ratio: Some(decimal("-0.2601")),
        assets: vec![AssetShock {
            asset: "ETH".into(),
            value: decimal("1234.5678"),
            weight: Some(decimal("0.5")),
            beta: Some(1.25),
            shock: -0.25,
            impact_usd: decimal("-308.64195"),
            method: ShockMethod::Beta,
        }],
    };
    let dto = stress_report_dto(StressReport {
        through_day: day("2026-02-01"),
        benchmark_asset: "BTC".into(),
        priced_value: decimal("2469.1356"),
        unpriced_assets: vec!["ARX".into()],
        scenarios: vec![result],
        historical_replay: Err(Undefined::NoHistory),
    });
    assert_eq!(dto.priced_value, "2469.1356");
    assert_eq!(dto.unpriced_assets, vec!["ARX".to_owned()]);
    let scenario = &dto.scenarios[0];
    assert_eq!(scenario.impact_usd, "-321.0987");
    assert_eq!(scenario.impact_ratio.as_deref(), Some("-0.2601"));
    assert_eq!(
        scenario.scenario,
        StressScenarioDto::BenchmarkAndAltcoinShock {
            benchmark_shock: Some("-0.2".into()),
            altcoin_shock: Some("-0.4".into()),
        }
    );
    let asset = &scenario.assets[0];
    assert_eq!(asset.value, "1234.5678");
    assert_eq!(asset.impact_usd, "-308.64195");
    assert_eq!(asset.weight.as_deref(), Some("0.5"));
    assert_eq!(asset.method, ShockMethodDto::Beta);
    assert_eq!(dto.historical_replay, None);
}
