use super::*;

#[test]
fn delta_of_an_unchanged_ledger_is_zero_with_no_positions() {
    let same = ledger("10", "10", "-3", vec![holding("AAA", "1", "40")]);
    let delta = summary_delta(&same, &same).unwrap();
    assert_eq!(
        (
            delta.cash.as_str(),
            delta.capital.as_str(),
            delta.realized_pnl.as_str()
        ),
        ("0", "0", "0")
    );
    assert!(delta.positions.is_empty());
    let empty = ledger("0", "0", "0", vec![]);
    assert!(summary_delta(&empty, &empty).unwrap().positions.is_empty());
}

#[test]
fn delta_keeps_18_decimal_quantities_exact() {
    let before = ledger(
        "0",
        "0",
        "0",
        vec![
            holding("AAA", "1.000000000000000001", "1"),
            holding("BBB", "0.1", "1"),
            holding("CCC", "0.000000000000000002", "1"),
        ],
    );
    let after = ledger(
        "0",
        "0",
        "0",
        vec![
            holding("AAA", "0.000000000000000001", "1"),
            holding("BBB", "0.100000000000000001", "1"),
            holding("CCC", "0.000000000000000002", "1"),
        ],
    );
    assert_eq!(
        summary_delta(&before, &after).unwrap().positions,
        vec![
            moved("AAA", "-1", "0"),
            moved("BBB", "0.000000000000000001", "0"),
        ]
    );
}

#[test]
fn delta_that_overflows_is_rejected_instead_of_panicking() {
    let before = ledger("0", "0", "-79228162514264337593543950335", vec![]);
    let after = ledger("0", "0", "79228162514264337593543950335", vec![]);
    let error = summary_delta(&before, &after).unwrap_err();
    assert_eq!(error.kind, CommandErrorKind::Rejected);
    assert_eq!(error.reason, Some(RejectionReason::AmountOverflow));
    assert_eq!((error.seq, error.new_seq), (None, None));
    let before = ledger(
        "0",
        "0",
        "0",
        vec![holding("AAA", "-79228162514264337593543950335", "0")],
    );
    let after = ledger(
        "0",
        "0",
        "0",
        vec![holding("AAA", "79228162514264337593543950335", "0")],
    );
    assert_eq!(
        summary_delta(&before, &after).unwrap_err().reason,
        Some(RejectionReason::AmountOverflow)
    );
}

#[test]
fn preview_dto_carries_the_delta_and_serializes_it_as_strings() {
    let preview = preview_dto(EventPreview {
        before: ledger("100", "100", "0", vec![]),
        after: ledger("40", "100", "0", vec![holding("AAA", "2", "60")]),
    })
    .unwrap();
    assert_eq!(preview.delta.cash, "-60");
    let json = serde_json::to_value(&preview).unwrap();
    assert_eq!(json["delta"]["cash"], "-60");
    assert_eq!(json["delta"]["positions"][0]["quantity"], "2");
    assert_eq!(json["delta"]["positions"][0]["cost"], "60");
}

#[test]
fn page_request_accepts_supported_sizes_only() {
    for size in [10, 25, 50, 100] {
        assert_eq!(page_request(1, size).unwrap().size.rows(), size);
    }
    for (page, size) in [(1, 0), (1, 20), (1, 1000), (0, 10)] {
        assert_eq!(
            page_request(page, size).unwrap_err().kind,
            CommandErrorKind::InvalidQuery
        );
    }
}

#[test]
fn delta_places_outgoing_legs_before_incoming_and_zero_quantity_with_asset_tie_break() {
    let before = ledger(
        "0",
        "1000",
        "0",
        vec![
            holding("ETH", "2", "4000"),
            holding("SOL", "10", "1500"),
            holding("MID", "5", "500"),
        ],
    );
    let after = ledger(
        "0",
        "1000",
        "100",
        vec![
            holding("ADA", "100", "50"),
            holding("BTC", "0.05", "3000"),
            holding("ETH", "1", "2000"),
            holding("MID", "5", "550"),
            holding("SOL", "4", "600"),
        ],
    );
    let delta = summary_delta(&before, &after).unwrap();
    assert_eq!(
        delta.positions,
        vec![
            moved("ETH", "-1", "-2000"),
            moved("SOL", "-6", "-900"),
            moved("ADA", "100", "50"),
            moved("BTC", "0.05", "3000"),
            moved("MID", "0", "50"),
        ]
    );
}
