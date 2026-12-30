use analytics::risk_attribution::{BtcAssetBeta, BtcFactorDecomposition, DiversificationBets};
use chrono::{Duration, NaiveDate};
use ledger_app::{
    AnchorConfig, AnchorKey, AnchorRecord, AnchorStatus, AnchorStore, AnchorTiming, AnomalyReport,
    AssetForecast, AssetRiskAttribution, AssetTrackRecord, CorrelationSource, CoverageSummary,
    EcodFeatureKind, FORECAST_STREAM, ForecastRiskAttributionReport, ForecastRiskReport,
    ForecastStore, InMemoryAnchorStore, InMemoryForecastStore, LevelForecast, MarketAnomaly,
    MarketAnomalyDirection, MarketAnomalySignal, MarketRegimeSummary, MultivariateFhsMode,
    PortfolioForecast, PortfolioRiskAttribution, RegimeLabel, RegimeSnapshot, StoredForecast,
    TailCount, TrackDay, TransactionAnomaly, TransactionAnomalyCode,
    TransactionAnomalyConfirmation, TransactionAnomalyLayer, TransactionAnomalyStatus, Undefined,
};
use ledger_hash::{
    FORECAST_HASH_VERSION_V1, ForecastRecord, ForecastValue, GENESIS_HASH,
    canonical_forecast_payload, chain_hash, leaf_hash,
};
use uuid::Uuid;

use super::*;
use crate::market::forecast::{forecast_anchor_records, forecast_view};

fn day(text: &str) -> NaiveDate {
    NaiveDate::parse_from_str(text, "%Y-%m-%d").unwrap()
}

#[test]
fn forecast_risk_dto_maps_all_anchor_states_levels_track_record_and_non_finite_values() {
    let generated = at("2026-12-16T10:00:00Z");
    let valid_from = at("2026-12-16T00:00:00Z");
    let valid_to = at("2026-12-17T00:00:00Z");
    let block_before = at("2026-12-16T06:00:00Z");
    let block_after = at("2026-12-17T02:00:00Z");

    let report = ForecastRiskReport {
        generated_at: generated,
        forecast_count: 12,
        assets: vec![
            AssetForecast {
                asset: "BTC".into(),
                model: "har_rv".into(),
                valid_from,
                valid_to,
                volatility_1d: 0.032,
                volatility_7d: Some(f64::NAN),
                levels: vec![LevelForecast {
                    level: 95,
                    value_at_risk: Some(0.05),
                    expected_shortfall: Some(f64::INFINITY),
                }],
                weight: Some(0.6),
                anchor: AnchorTiming::BeforeEnd {
                    block_time: block_before,
                },
            },
            AssetForecast {
                asset: "ETH".into(),
                model: "ewma".into(),
                valid_from,
                valid_to,
                volatility_1d: 0.045,
                volatility_7d: Some(0.11),
                levels: vec![],
                weight: None,
                anchor: AnchorTiming::AfterEnd {
                    block_time: block_after,
                },
            },
        ],
        missing_assets: vec!["SOL".into()],
        portfolio: Ok(PortfolioForecast {
            volatility_1d: 0.028,
            levels: vec![LevelForecast {
                level: 95,
                value_at_risk: Some(0.044),
                expected_shortfall: Some(0.058),
            }],
            covered_weight: 0.6,
            uncovered_assets: vec!["SOL".into()],
        }),
        track_record: vec![AssetTrackRecord {
            asset: "BTC".into(),
            verified_days: 1,
            days: vec![TrackDay {
                day: day("2026-12-15"),
                forecast_volatility: 0.03,
                realized_volatility: Some(0.025),
                realized_return: Some(-0.02),
                value_at_risk: vec![(95, 0.048)],
                breaches: vec![(95, false)],
                anchor: AnchorTiming::Pending,
            }],
            coverage: vec![CoverageSummary {
                level: 95,
                observations: 10,
                violations: 1,
                kupiec_p_value: 0.42,
                christoffersen_p_value: f64::NAN,
                mean_fz0: Some(-2.75),
                fz0_observations: 8,
            }],
        }],
    };

    let dto = forecast_risk_dto(&report);
    assert_eq!(dto.generated_at, "2026-12-16T10:00:00.000000Z");
    assert_eq!(dto.forecast_count, 12);
    assert_eq!(dto.missing_assets, vec!["SOL"]);
    assert_eq!(dto.portfolio_unavailable, None);
    let portfolio = dto.portfolio.unwrap();
    assert_eq!(portfolio.volatility_1d.as_deref(), Some("0.028"));
    assert_eq!(portfolio.covered_weight.as_deref(), Some("0.6"));
    assert_eq!(portfolio.uncovered_assets, vec!["SOL"]);
    assert_eq!(portfolio.levels[0].value_at_risk.as_deref(), Some("0.044"));
    assert_eq!(
        portfolio.levels[0].expected_shortfall.as_deref(),
        Some("0.058")
    );

    assert_eq!(dto.assets[0].volatility_1d.as_deref(), Some("0.032"));
    assert_eq!(dto.assets[0].volatility_7d, None);
    assert_eq!(dto.assets[0].levels[0].expected_shortfall, None);
    assert_eq!(
        dto.assets[0].anchor,
        ForecastAnchorDto::BeforeEnd {
            block_time: "2026-12-16T06:00:00.000000Z".into(),
        }
    );
    assert_eq!(
        dto.assets[1].anchor,
        ForecastAnchorDto::AfterEnd {
            block_time: "2026-12-17T02:00:00.000000Z".into(),
        }
    );

    assert_eq!(dto.track_record.len(), 1);
    assert_eq!(dto.track_record[0].verified_days, 1);
    assert_eq!(dto.track_record[0].days[0].day, "2026-12-15");
    assert_eq!(
        dto.track_record[0].days[0].anchor,
        ForecastAnchorDto::Pending
    );
    assert_eq!(
        dto.track_record[0].coverage[0].kupiec_p_value.as_deref(),
        Some("0.42")
    );
    assert_eq!(dto.track_record[0].coverage[0].christoffersen_p_value, None);
    assert_eq!(
        dto.track_record[0].coverage[0].mean_fz0.as_deref(),
        Some("-2.75")
    );
    assert_eq!(dto.track_record[0].coverage[0].fz0_observations, 8);

    let unavailable = ForecastRiskReport {
        portfolio: Err(Undefined::NotComputable),
        ..report
    };
    let unavailable_dto = forecast_risk_dto(&unavailable);
    assert_eq!(unavailable_dto.portfolio, None);
    assert_eq!(
        unavailable_dto.portfolio_unavailable,
        Some(UndefinedReasonDto::NotComputable)
    );
}

#[test]
fn forecast_view_syncs_assets_and_reads_stream1_anchors() {
    block_on(async {
        let store = ledger().await;
        let prices = InMemoryPriceStore::default();
        let now = at("2026-02-01T10:20:30Z");
        let valid_from = at("2026-02-01T00:00:00Z");
        let valid_to = valid_from + Duration::days(1);

        let record = ForecastRecord {
            seq: 1,
            forecast_id: Uuid::from_u128(101),
            created_at: valid_from + Duration::minutes(10),
            model_run_id: Uuid::from_u128(202),
            asset: "BTC".into(),
            target: "vol_1d".into(),
            value: ForecastValue::Decimal(decimal("0.035000000000")),
            valid_from,
            valid_to,
        };
        let payload = canonical_forecast_payload(&record, FORECAST_HASH_VERSION_V1).unwrap();
        let salt = [5_u8; 32];
        let leaf = leaf_hash(&salt, &payload);
        let link = chain_hash(&GENESIS_HASH, &leaf);
        let forecasts = InMemoryForecastStore::with_forecasts(vec![StoredForecast {
            record,
            hash_version: FORECAST_HASH_VERSION_V1,
            salt,
            leaf_hash: leaf,
            chain_hash: link,
            model: "har_rv".into(),
        }]);

        let anchors = InMemoryAnchorStore::default();
        assert!(forecast_anchor_records(&anchors).await.unwrap().is_empty());

        let config = AnchorConfig {
            rpc_url: "https://rpc.example.test/evm".into(),
            chain_id: 998,
            contract: "0x1111111111111111111111111111111111111111"
                .parse()
                .unwrap(),
            perp_indices: vec![],
        };
        anchors.save_anchor_config(&config).await.unwrap();
        let key = AnchorKey {
            chain_id: config.chain_id,
            contract: config.contract,
            stream: FORECAST_STREAM,
            batch_id: 1,
        };
        anchors
            .upsert_pending(&AnchorRecord {
                key,
                from_seq: 1,
                to_seq: 1,
                merkle_root: leaf,
                head_hash: link,
                tx_hash: None,
                block_number: None,
                block_time: None,
                status: AnchorStatus::Pending,
                error: None,
                created_at: now,
            })
            .await
            .unwrap();
        anchors
            .mark_confirmed(
                key,
                ledger_app::ChainConfirmation {
                    from_seq: 1,
                    to_seq: 1,
                    merkle_root: leaf,
                    head_hash: link,
                    block_number: 55,
                    block_time: Some(at("2026-02-01T08:00:00Z")),
                },
            )
            .await
            .unwrap();

        let dto = forecast_view(&store, &prices, &forecasts, &anchors, &FixedClock)
            .await
            .unwrap();
        assert_eq!(
            forecasts.forecast_assets().await.unwrap(),
            vec!["BTC", "ETH", "SOL"]
        );
        assert_eq!(dto.forecast_count, 1);
        assert_eq!(dto.assets.len(), 1);
        assert_eq!(dto.assets[0].asset, "BTC");
        assert_eq!(
            dto.assets[0].anchor,
            ForecastAnchorDto::BeforeEnd {
                block_time: "2026-02-01T08:00:00.000000Z".into(),
            }
        );
        assert_eq!(dto.missing_assets, vec!["ETH", "SOL"]);
        assert_eq!(dto.portfolio, None);
        assert_eq!(
            dto.portfolio_unavailable,
            Some(UndefinedReasonDto::EmptyPortfolio)
        );
    });
}

#[test]
fn forecast_risk_attribution_dto_maps_scopes_core_weight_and_fallback() {
    let generated = at("2026-12-20T10:00:00Z");
    let report = ForecastRiskAttributionReport {
        generated_at: generated,
        portfolio: Ok(PortfolioRiskAttribution {
            correlation_source: CorrelationSource::DynamicSnapshot {
                method: "lw_cc".into(),
                as_of_date: day("2026-12-20"),
                fallback_reason: Some("dcc_degenerate_a".into()),
            },
            fhs_mode: MultivariateFhsMode::CholeskyRecolored,
            volatility_covered_weight: 0.9,
            volatility_uncovered_assets: vec!["TINY".into()],
            var_covered_weight: 0.75,
            var_uncovered_assets: vec!["NEW".into(), "TINY".into()],
            tail_counts: vec![TailCount {
                level: 99,
                tail_count: 5,
                sample_count: 400,
            }],
            asset_attributions: vec![
                AssetRiskAttribution {
                    asset: "BTC".into(),
                    short_history: false,
                    weight: 0.5,
                    marginal_volatility: 0.04,
                    component_volatility: 0.02,
                    volatility_share: 0.7,
                    component_es: vec![(95, 0.03), (99, 0.05)],
                    component_es_share: vec![(95, 0.75), (99, 0.8)],
                    btc_beta: Some(1.0),
                    weighted_btc_beta: Some(0.5),
                },
                AssetRiskAttribution {
                    asset: "NEW".into(),
                    short_history: true,
                    weight: 0.15,
                    marginal_volatility: 0.06,
                    component_volatility: 0.009,
                    volatility_share: 0.3,
                    component_es: vec![],
                    component_es_share: vec![],
                    btc_beta: None,
                    weighted_btc_beta: None,
                },
            ],
            effective_bets: Some(DiversificationBets {
                effective_bets: 1.8,
                risky_asset_count: 2,
                efficiency_ratio: 0.9,
                factor_shares: vec![0.6, 0.4],
            }),
            btc_factor: Some(BtcFactorDecomposition {
                portfolio_beta: 0.95,
                systematic_volatility: 0.025,
                idiosyncratic_volatility: 0.01,
                r_squared: 0.86,
                asset_betas: vec![BtcAssetBeta {
                    beta: 1.0,
                    weighted_beta: 0.5,
                }],
            }),
        }),
    };

    let dto = forecast_risk_attribution_dto(&report);
    let portfolio = dto.portfolio.unwrap();
    assert_eq!(
        portfolio.correlation_source,
        CorrelationSourceDto::DynamicSnapshot
    );
    assert_eq!(portfolio.correlation_model.as_deref(), Some("lw_cc"));
    assert_eq!(
        portfolio.correlation_fallback_reason.as_deref(),
        Some("dcc_degenerate_a")
    );
    assert_eq!(portfolio.fhs_mode, FhsModeDto::CholeskyRecolored);
    assert_eq!(portfolio.volatility_core_weight.as_deref(), Some("0.75"));
    assert_eq!(portfolio.uncovered_volatility_assets, vec!["TINY"]);
    assert_eq!(portfolio.vol_only_short_history_assets, vec!["NEW"]);
    assert_eq!(
        portfolio.asset_attributions[0].tier,
        AttributionTierDto::Core
    );
    assert_eq!(
        portfolio.asset_attributions[1].tier,
        AttributionTierDto::ShortHistory
    );
    assert_eq!(portfolio.asset_attributions[1].component_es_95, None);

    let fallback_report = ForecastRiskAttributionReport {
        generated_at: generated,
        portfolio: Ok(PortfolioRiskAttribution {
            correlation_source: CorrelationSource::SampleFallback90d,
            fhs_mode: MultivariateFhsMode::Direct,
            volatility_covered_weight: 0.5,
            volatility_uncovered_assets: vec![],
            var_covered_weight: 0.5,
            var_uncovered_assets: vec![],
            tail_counts: vec![],
            asset_attributions: vec![],
            effective_bets: None,
            btc_factor: None,
        }),
    };
    let fallback_dto = forecast_risk_attribution_dto(&fallback_report)
        .portfolio
        .unwrap();
    assert_eq!(
        fallback_dto.correlation_source,
        CorrelationSourceDto::SampleFallback90d
    );
    assert_eq!(fallback_dto.correlation_model, None);
    assert_eq!(fallback_dto.correlation_as_of_date, None);
}

#[test]
fn market_regime_and_anomaly_dtos_map_and_filter_non_finite() {
    assert_eq!(market_regime_dto(None), None);
    let summary = MarketRegimeSummary {
        generated_at: at("2026-12-20T08:00:00Z"),
        current: RegimeSnapshot {
            as_of_date: day("2026-12-20"),
            asset: "BTC".into(),
            method: "jump_model_k2".into(),
            state_count: 2,
            state_label: RegimeLabel::Stress,
            stress_prob: 0.92,
            jump_penalty: Some(10.0),
        },
        history: vec![
            RegimeSnapshot {
                as_of_date: day("2026-12-19"),
                asset: "BTC".into(),
                method: "jump_model_k2".into(),
                state_count: 2,
                state_label: RegimeLabel::Calm,
                stress_prob: f64::NAN,
                jump_penalty: None,
            },
            RegimeSnapshot {
                as_of_date: day("2026-12-20"),
                asset: "BTC".into(),
                method: "jump_model_k2".into(),
                state_count: 2,
                state_label: RegimeLabel::Stress,
                stress_prob: 0.92,
                jump_penalty: Some(10.0),
            },
        ],
    };
    let regime_dto = market_regime_dto(Some(&summary)).unwrap();
    assert_eq!(regime_dto.current.state_label, RegimeStateDto::Stress);
    assert_eq!(regime_dto.current.stress_prob, "0.92");
    assert_eq!(regime_dto.history.len(), 1);

    let report = AnomalyReport {
        generated_at: at("2026-12-20T08:00:00Z"),
        market_anomalies: vec![MarketAnomaly {
            asset: "BTC".into(),
            day: day("2026-12-19"),
            signal: MarketAnomalySignal::AbsReturn,
            method: "dspot".into(),
            observed_value: 0.14,
            threshold_zq: 0.08,
            target_q: 0.01,
            excess_ratio: 1.75,
            direction: Some(MarketAnomalyDirection::Down),
        }],
        transaction_anomalies: vec![TransactionAnomaly {
            seq: 12,
            occurred_at: at("2026-12-18T10:00:00Z"),
            event_type: ledger_core::EventType::Buy,
            asset: Some("BTC".into()),
            layer: TransactionAnomalyLayer::Ecod,
            code: TransactionAnomalyCode::EcodOutlier,
            observed_value: 14.5,
            threshold_value: 8.2,
            top_feature: Some(EcodFeatureKind::NotionalUsd),
            top_feature_percentile: Some(0.005),
            peer_seq: None,
            confirmation: Some(TransactionAnomalyConfirmation {
                seq: 12,
                code: TransactionAnomalyCode::EcodOutlier,
                status: TransactionAnomalyStatus::NeedsReversal,
                note: Some("cek ulang".into()),
                created_at: at("2026-12-19T12:00:00Z"),
                updated_at: at("2026-12-19T12:05:00Z"),
            }),
        }],
        ecod_active_groups: vec!["trade_buy".into()],
        open_transaction_anomaly_count: 0,
        needs_reversal_count: 1,
        confirmed_valid_count: 0,
    };
    let anomaly_dto = AnomalyReportDto::from(&report);
    assert_eq!(anomaly_dto.market_anomalies.len(), 1);
    assert_eq!(
        anomaly_dto.market_anomalies[0].direction,
        Some(MarketAnomalyDirectionDto::Down)
    );
    assert_eq!(anomaly_dto.transaction_anomalies.len(), 1);
    assert_eq!(
        anomaly_dto.transaction_anomalies[0]
            .confirmation
            .as_ref()
            .map(|c| c.status),
        Some(TransactionAnomalyStatusDto::NeedsReversal)
    );
    assert_eq!(anomaly_dto.needs_reversal_count, 1);
}
