use std::str::FromStr;

use ledger_app::StoredEvent;
use ledger_core::{Event, LedgerError};

use super::*;

mod delta;
mod draft;

fn decimal(text: &str) -> Decimal {
    Decimal::from_str(text).unwrap()
}

fn checked_at() -> DateTime<Utc> {
    DateTime::parse_from_rfc3339("2026-03-04T05:06:07Z")
        .unwrap()
        .with_timezone(&Utc)
}

fn parse_draft(input: EventDraftInput) -> Result<EventDraft, CommandError> {
    event_draft(input, checked_at())
}

fn view(seq: u64, chain_hash: [u8; 32]) -> EventView {
    EventView {
        stored_event: StoredEvent {
            event: Event {
                seq,
                event_type: EventType::FiatBuy,
                asset: Some("ETH".into()),
                quantity: Some(decimal("0.000000000000000001")),
                price_usd: Some(decimal("1500.50000000")),
                amount_usd: decimal("12.34000000"),
                fee_usd: decimal("0.00000000"),
                note: Some("made up".into()),
                reverses_seq: Some(2),
                event_id: None,
                occurred_at: Some(checked_at()),
                recorded_at: None,
                source: Some("test".into()),
                to_asset: None,
                to_quantity: None,
            },
            salt: [9; 32],
            leaf_hash: [0xab; 32],
            chain_hash,
            hash_version: 1,
        },
        reversed_by: Some(5),
    }
}

#[test]
fn decimals_become_plain_strings_without_precision_loss() {
    assert_eq!(
        decimal_text(decimal("0.000000000000000001")),
        "0.000000000000000001"
    );
    assert_eq!(decimal_text(decimal("1500.50000000")), "1500.5");
    assert_eq!(
        decimal_text(Decimal::from_scientific("1e3").unwrap()),
        "1000"
    );
    assert_eq!(decimal_text(decimal("-0.00")), "0");
    assert_eq!(
        decimal_text(decimal("79228162514264337593543950335")),
        "79228162514264337593543950335"
    );
}

#[test]
fn hash_hex_is_lowercase_and_64_chars() {
    let mut hash = [0u8; 32];
    hash[0] = 0xAB;
    hash[31] = 0x0f;
    let text = hash_hex(&hash);
    assert_eq!(text.len(), 64);
    assert!(text.starts_with("ab00"));
    assert!(text.ends_with("000f"));
}

#[test]
fn average_cost_none_serializes_as_null() {
    let dto = position_dto(PositionView {
        asset: "BTC".into(),
        quantity: decimal("0"),
        cost: decimal("0"),
        average_cost: None,
    });
    let json = serde_json::to_value(&dto).unwrap();
    assert!(json["average_cost"].is_null());
}

#[test]
fn event_dto_maps_every_field_and_omits_salt() {
    let dto = event_dto(view(3, [0xcd; 32]));
    assert_eq!(dto.event_type, "FIAT_BUY");
    assert_eq!(dto.quantity.as_deref(), Some("0.000000000000000001"));
    assert_eq!(dto.price_usd.as_deref(), Some("1500.5"));
    assert_eq!(dto.amount_usd, "12.34");
    assert_eq!(dto.fee_usd, "0");
    assert_eq!(dto.reverses_seq, Some(2));
    assert_eq!(dto.reversed_by, Some(5));
    assert_eq!(
        dto.occurred_at.as_deref(),
        Some("2026-03-04T05:06:07.000000Z")
    );
    assert_eq!(dto.leaf_hash, "ab".repeat(32));
    assert_eq!(dto.chain_hash, "cd".repeat(32));
    assert_eq!(dto.to_asset, None);
    assert_eq!(dto.to_quantity, None);
    assert_eq!(dto.hash_version, 1);
    let json = serde_json::to_value(&dto).unwrap();
    assert!(json.get("salt").is_none());
    assert!(!json.to_string().contains(&"09".repeat(32)));
}

#[test]
fn event_dto_maps_swap_legs_and_hash_version_v2() {
    let mut swap_view = view(8, [0xef; 32]);
    swap_view.stored_event.event.event_type = EventType::Swap;
    swap_view.stored_event.event.asset = Some("ETH".into());
    swap_view.stored_event.event.quantity = Some(decimal("1.250000000000000000"));
    swap_view.stored_event.event.price_usd = None;
    swap_view.stored_event.event.to_asset = Some("BTC".into());
    swap_view.stored_event.event.to_quantity = Some(decimal("0.019960000000000001"));
    swap_view.stored_event.event.reverses_seq = None;
    swap_view.stored_event.hash_version = 2;
    swap_view.reversed_by = None;

    let dto = event_dto(swap_view);
    assert_eq!(dto.event_type, "SWAP");
    assert_eq!(dto.asset.as_deref(), Some("ETH"));
    assert_eq!(dto.quantity.as_deref(), Some("1.25"));
    assert_eq!(dto.price_usd, None);
    assert_eq!(dto.to_asset.as_deref(), Some("BTC"));
    assert_eq!(dto.to_quantity.as_deref(), Some("0.019960000000000001"));
    assert_eq!(dto.hash_version, 2);
}

#[test]
fn filter_parses_known_types_and_rfc3339_dates() {
    let filter = event_filter(EventFilterInput {
        event_types: vec!["BUY".into(), "FIAT_SELL".into()],
        asset: Some("btc".into()),
        occurred_from: Some("2026-01-01T00:00:00+07:00".into()),
        occurred_to: Some(String::new()),
        note_contains: Some("  ".into()),
    })
    .unwrap();
    assert_eq!(
        filter.event_types,
        vec![EventType::Buy, EventType::FiatSell]
    );
    assert_eq!(filter.asset.as_deref(), Some("BTC"));
    assert_eq!(
        filter.occurred_from.map(timestamp_text).as_deref(),
        Some("2025-12-31T17:00:00.000000Z")
    );
    assert_eq!(filter.occurred_to, None);
    assert_eq!(filter.note_contains, None);
}

#[test]
fn filter_rejects_unknown_types_and_bad_dates() {
    for input in [
        EventFilterInput {
            event_types: vec!["BURN".into()],
            ..Default::default()
        },
        EventFilterInput {
            event_types: vec!["buy".into()],
            ..Default::default()
        },
        EventFilterInput {
            occurred_from: Some("2026-01-01".into()),
            ..Default::default()
        },
        EventFilterInput {
            occurred_to: Some("yesterday".into()),
            ..Default::default()
        },
    ] {
        assert_eq!(
            event_filter(input).unwrap_err().kind,
            CommandErrorKind::InvalidQuery
        );
    }
}

#[test]
fn filter_trims_and_uppercases_the_asset_like_a_draft() {
    for (asset, expected) in [
        (Some(" btc "), Some("BTC")),
        (Some("Eth"), Some("ETH")),
        (Some("SOL"), Some("SOL")),
        (Some("\t "), None),
        (Some(""), None),
        (None, None),
    ] {
        let filter = event_filter(EventFilterInput {
            asset: asset.map(str::to_owned),
            ..Default::default()
        })
        .unwrap();
        let draft = parse_draft(EventDraftInput {
            asset: asset.map(str::to_owned),
            ..buy_input()
        })
        .unwrap();
        assert_eq!(filter.asset.as_deref(), expected);
        assert_eq!(filter.asset, draft.asset);
    }
}

fn holding(asset: &str, quantity: &str, cost: &str) -> PositionView {
    PositionView {
        asset: asset.into(),
        quantity: decimal(quantity),
        cost: decimal(cost),
        average_cost: None,
    }
}

fn ledger(
    cash: &str,
    capital: &str,
    realized_pnl: &str,
    positions: Vec<PositionView>,
) -> LedgerSummary {
    LedgerSummary {
        cash: decimal(cash),
        capital: decimal(capital),
        realized_pnl: decimal(realized_pnl),
        positions,
        event_count: 4,
        head: None,
    }
}

fn moved(asset: &str, quantity: &str, cost: &str) -> PositionDeltaDto {
    PositionDeltaDto {
        asset: asset.into(),
        quantity: quantity.into(),
        cost: cost.into(),
    }
}

#[test]
fn delta_is_signed_and_lists_only_changed_appearing_and_disappearing_assets() {
    let before = ledger(
        "500",
        "500",
        "12.5",
        vec![
            holding("AAA", "1", "40"),
            holding("BBB", "3", "30"),
            holding("CCC", "2", "20"),
        ],
    );
    let after = ledger(
        "377.65",
        "500.00",
        "-7.5",
        vec![
            holding("AAA", "3.5", "162.35"),
            holding("BBB", "3.000", "30.0"),
            holding("DDD", "0.000000000000000001", "0.01"),
        ],
    );
    let delta = summary_delta(&before, &after).unwrap();
    assert_eq!(delta.cash, "-122.35");
    assert_eq!(delta.capital, "0");
    assert_eq!(delta.realized_pnl, "-20");
    assert_eq!(
        delta.positions,
        vec![
            moved("CCC", "-2", "-20"),
            moved("AAA", "2.5", "122.35"),
            moved("DDD", "0.000000000000000001", "0.01"),
        ]
    );
}

#[test]
fn health_maps_connection_outcomes() {
    assert_eq!(
        health_from_result(Ok(())).unwrap().status,
        HealthStatus::Connected
    );
    let not_configured =
        health_from_result(Err(CommandError::new(CommandErrorKind::NotConfigured, "x"))).unwrap();
    assert_eq!(not_configured.status, HealthStatus::NotConfigured);
    let unreachable = health_from_result(Err(CommandError::new(
        CommandErrorKind::DbUnavailable,
        "connection timed out",
    )))
    .unwrap();
    assert_eq!(unreachable.status, HealthStatus::Unreachable);
    assert_eq!(unreachable.detail.as_deref(), Some("connection timed out"));
    assert!(health_from_result(Err(CommandError::new(CommandErrorKind::Credential, "x"))).is_err());
    assert_eq!(
        serde_json::to_value(not_configured).unwrap()["status"],
        "not_configured"
    );
}

#[test]
fn verification_pairs_head_seq_only_with_the_verified_hash() {
    let ok = verification_dto(Ok(Some((4, [1; 32]))), checked_at()).unwrap();
    assert_eq!(ok.status, VerificationStatus::Ok);
    assert_eq!(ok.head_seq, Some(4));
    assert_eq!(ok.head_chain_hash, Some("01".repeat(32)));
    assert_eq!(ok.checked_at, "2026-03-04T05:06:07.000000Z");
    let empty = verification_dto(Ok(None), checked_at()).unwrap();
    assert_eq!((empty.head_seq, empty.head_chain_hash), (None, None));
}

#[test]
fn verification_reports_tampering_and_propagates_other_errors() {
    let tampered = verification_dto(
        Err(AppError::Tampered {
            seq: 3,
            reason: "leaf".into(),
        }),
        checked_at(),
    )
    .unwrap();
    assert_eq!(tampered.status, VerificationStatus::Tampered);
    assert_eq!(tampered.tampered_seq, Some(3));
    assert_eq!(tampered.reason.as_deref(), Some("leaf"));
    let replay = verification_dto(
        Err(AppError::Ledger(LedgerError::CannotReverseReversal {
            seq: 2,
        })),
        checked_at(),
    )
    .unwrap();
    assert_eq!(replay.status, VerificationStatus::Tampered);
    let unavailable =
        verification_dto(Err(AppError::Store("down".into())), checked_at()).unwrap_err();
    assert_eq!(unavailable.kind, CommandErrorKind::DbUnavailable);
}

fn buy_input() -> EventDraftInput {
    EventDraftInput {
        event_type: "BUY".into(),
        asset: Some("ETH".into()),
        quantity: Some("0.000000000000000001".into()),
        price_usd: Some("1500.50000000".into()),
        amount_usd: "79228162514264337593543950335".into(),
        fee_usd: "0.00000001".into(),
        note: Some("  made up  ".into()),
        occurred_at: "2026-01-01T06:30:00+07:00".into(),
        source: "manual".into(),
        to_asset: None,
        to_quantity: None,
    }
}
