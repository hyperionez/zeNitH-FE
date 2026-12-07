use super::*;

#[test]
fn draft_keeps_decimal_strings_exact_and_trims_the_note() {
    let draft = parse_draft(buy_input()).unwrap();
    assert_eq!(draft.event_type, EventType::Buy);
    assert_eq!(draft.quantity, Some(decimal("0.000000000000000001")));
    assert_eq!(draft.quantity.map(|q| q.scale()), Some(18));
    assert_eq!(
        draft.price_usd.map(|p| p.to_string()).as_deref(),
        Some("1500.50000000")
    );
    assert_eq!(
        draft.amount_usd.to_string(),
        "79228162514264337593543950335"
    );
    assert_eq!(draft.fee_usd, decimal("0.00000001"));
    assert_eq!(draft.note.as_deref(), Some("made up"));
    assert_eq!(draft.reverses_seq, None);
    assert_eq!(draft.source, "manual");
}

#[test]
fn draft_converts_rfc3339_offsets_to_utc() {
    let draft = parse_draft(buy_input()).unwrap();
    assert_eq!(
        timestamp_text(draft.occurred_at),
        "2025-12-31T23:30:00.000000Z"
    );
    for bad in ["2026-01-01", "2026-01-01 06:30:00", "", "tomorrow"] {
        let error = parse_draft(EventDraftInput {
            occurred_at: bad.into(),
            ..buy_input()
        })
        .unwrap_err();
        assert_eq!(error.kind, CommandErrorKind::InvalidQuery);
        assert_eq!(error.message, "occurred_at must be an RFC 3339 timestamp");
    }
}

#[test]
fn draft_occurred_at_runs_from_the_bitcoin_genesis_day_to_one_day_ahead() {
    let occurred = |text: &str| {
        parse_draft(EventDraftInput {
            occurred_at: text.into(),
            ..buy_input()
        })
    };
    let latest = checked_at() + TimeDelta::days(1);
    let latest_text = timestamp_text(latest);
    for accepted in [
        "2009-01-03T00:00:00Z",
        "2009-01-03T07:00:00+07:00",
        latest_text.as_str(),
    ] {
        assert!(occurred(accepted).is_ok(), "{accepted}");
    }
    let past_latest = timestamp_text(latest + TimeDelta::seconds(1));
    for rejected in [
        "2009-01-02T23:59:59Z",
        "2009-01-02T23:59:59.999999Z",
        "2009-01-03T06:59:59+07:00",
        "0001-01-01T00:00:00Z",
        "9999-12-31T23:59:59Z",
        past_latest.as_str(),
    ] {
        let error = occurred(rejected).unwrap_err();
        assert_eq!(error.kind, CommandErrorKind::InvalidQuery, "{rejected}");
        assert_eq!(error.message, "occurred_at is out of range");
    }
}

#[test]
fn draft_treats_blank_optionals_as_none() {
    let draft = parse_draft(EventDraftInput {
        event_type: "DEPOSIT".into(),
        asset: Some(" ".into()),
        quantity: Some(String::new()),
        price_usd: Some("  ".into()),
        note: Some("   ".into()),
        amount_usd: "10".into(),
        fee_usd: "0".into(),
        ..buy_input()
    })
    .unwrap();
    assert_eq!(
        (draft.asset, draft.quantity, draft.price_usd, draft.note),
        (None, None, None, None)
    );
}

#[test]
fn draft_trims_and_uppercases_the_asset_symbol() {
    for (asset, expected) in [
        (Some(" btc "), Some("BTC")),
        (Some("Eth"), Some("ETH")),
        (Some("	 "), None),
        (Some(""), None),
        (None, None),
    ] {
        let draft = parse_draft(EventDraftInput {
            asset: asset.map(str::to_owned),
            ..buy_input()
        })
        .unwrap();
        assert_eq!(draft.asset.as_deref(), expected);
    }
}

#[test]
fn draft_rejects_bad_decimals_without_echoing_them() {
    for (field, input) in [
        (
            "amount_usd",
            EventDraftInput {
                amount_usd: "12,5".into(),
                ..buy_input()
            },
        ),
        (
            "amount_usd",
            EventDraftInput {
                amount_usd: "1e3".into(),
                ..buy_input()
            },
        ),
        (
            "amount_usd",
            EventDraftInput {
                amount_usd: "1_000".into(),
                ..buy_input()
            },
        ),
        (
            "amount_usd",
            EventDraftInput {
                amount_usd: " 7".into(),
                ..buy_input()
            },
        ),
        (
            "amount_usd",
            EventDraftInput {
                amount_usd: String::new(),
                ..buy_input()
            },
        ),
        (
            "fee_usd",
            EventDraftInput {
                fee_usd: "NaN".into(),
                ..buy_input()
            },
        ),
        (
            "quantity",
            EventDraftInput {
                quantity: Some("0.0000000000000000000000000000001".into()),
                ..buy_input()
            },
        ),
        (
            "price_usd",
            EventDraftInput {
                price_usd: Some("792281625142643375935439503351".into()),
                ..buy_input()
            },
        ),
    ] {
        let error = parse_draft(input).unwrap_err();
        assert_eq!(error.kind, CommandErrorKind::InvalidQuery);
        assert_eq!(error.message, format!("{field} must be a decimal number"));
    }
}

#[test]
fn draft_accepts_only_canonical_event_type_names() {
    for name in ["buy", "Buy", "BURN", " BUY", ""] {
        let error = parse_draft(EventDraftInput {
            event_type: name.into(),
            ..buy_input()
        })
        .unwrap_err();
        assert_eq!(error.kind, CommandErrorKind::InvalidQuery);
        assert_eq!(error.message, "event_type is not a known event type");
    }
    let error = parse_draft(EventDraftInput {
        event_type: "REVERSAL".into(),
        ..buy_input()
    })
    .unwrap_err();
    assert_eq!(error.kind, CommandErrorKind::InvalidQuery);
    assert_eq!(
        error.message,
        "event_type REVERSAL is recorded only through reverse_event"
    );
    let filter = event_filter(EventFilterInput {
        event_types: vec!["REVERSAL".into()],
        ..Default::default()
    })
    .unwrap();
    assert_eq!(filter.event_types, vec![EventType::Reversal]);
}

#[test]
fn asset_must_be_ascii_letters_or_digits_in_draft_and_filter() {
    let too_long = "A".repeat(MAX_ASSET_CHARS + 1);
    for bad in [
        "BTC\u{202E}",
        "B\u{200B}TC",
        "ВТС",
        "ß",
        too_long.as_str(),
        "BT-C",
        "A\u{0}B",
        "B TC",
    ] {
        let draft = parse_draft(EventDraftInput {
            asset: Some(bad.into()),
            ..buy_input()
        })
        .unwrap_err();
        let filter = event_filter(EventFilterInput {
            asset: Some(bad.into()),
            ..Default::default()
        })
        .unwrap_err();
        for error in [draft, filter] {
            assert_eq!(error.kind, CommandErrorKind::InvalidQuery, "{bad:?}");
            assert_eq!(
                error.message,
                "asset must be 1 to 20 ASCII letters or digits"
            );
        }
    }
    for (raw, expected) in [(" eth ", "ETH"), ("1inch", "1INCH")] {
        let draft = parse_draft(EventDraftInput {
            asset: Some(raw.into()),
            ..buy_input()
        })
        .unwrap();
        assert_eq!(draft.asset.as_deref(), Some(expected));
    }
    let longest = "a".repeat(MAX_ASSET_CHARS);
    let filter = event_filter(EventFilterInput {
        asset: Some(longest.clone()),
        ..Default::default()
    })
    .unwrap();
    assert_eq!(filter.asset, Some(longest.to_ascii_uppercase()));
}

#[test]
fn note_rejects_control_bidi_and_zero_width_characters() {
    for bad in [
        "a\u{0}b",
        "a\u{7}b",
        "a\u{1B}[31mb",
        "a\rb",
        "a\u{85}b",
        "a\u{202A}b",
        "a\u{202E}b",
        "a\u{2066}b",
        "a\u{2069}b",
        "a\u{200B}b",
        "a\u{200F}b",
        "a\u{FEFF}b",
        "a\u{00AD}b",
        "a\u{034F}b",
        "a\u{061C}b",
        "a\u{180E}b",
        "a\u{2028}b",
        "a\u{2029}b",
        "a\u{2060}b",
        "a\u{2064}b",
        "a\u{FE00}b",
        "a\u{FE0F}b",
        "a\u{FFF9}b",
        "a\u{FFFB}b",
        "a\u{E0000}b",
        "a\u{E007F}b",
    ] {
        let error = parse_note(Some(bad.into())).unwrap_err();
        assert_eq!(error.kind, CommandErrorKind::InvalidQuery, "{bad:?}");
        assert_eq!(
            error.message,
            "note contains a control or invisible character"
        );
    }
    for good in ["line one\nline two", "line one\r\nline two", "col\tcol"] {
        assert_eq!(
            parse_note(Some(good.into())).unwrap().as_deref(),
            Some(good)
        );
    }
}

#[test]
fn note_is_limited_to_2000_bytes() {
    let at_limit = "𝄞".repeat(MAX_NOTE_CHARS);
    assert_eq!(at_limit.len(), MAX_NOTE_BYTES);
    assert_eq!(parse_note(Some(at_limit.clone())).unwrap(), Some(at_limit));
    let over = "𝄞".repeat(MAX_NOTE_CHARS + 1);
    let error = parse_draft(EventDraftInput {
        note: Some(over),
        ..buy_input()
    })
    .unwrap_err();
    assert_eq!(error.kind, CommandErrorKind::InvalidQuery);
    assert_eq!(error.message, "note must be at most 2000 bytes");
}

#[test]
fn reversal_note_must_not_be_blank() {
    for blank in ["", "   ", "\n\t"] {
        let error = reversal_note(blank.into()).unwrap_err();
        assert_eq!(error.kind, CommandErrorKind::InvalidQuery);
        assert_eq!(error.message, "note is required for a reversal");
    }
    assert_eq!(reversal_note(" made up ".into()).unwrap(), "made up");
}

#[test]
fn source_must_be_on_the_allow_list() {
    for source in ["manual", "bybit", "legacy"] {
        assert_eq!(parse_source(source.into()).unwrap(), source);
    }
    for source in ["Manual", "test", "", " manual", "binance"] {
        let error = parse_draft(EventDraftInput {
            source: source.into(),
            ..buy_input()
        })
        .unwrap_err();
        assert_eq!(error.kind, CommandErrorKind::InvalidQuery);
        assert_eq!(error.message, "source is not an allowed source");
    }
}

#[test]
fn note_is_limited_to_500_characters_after_trimming() {
    let at_limit = format!("  {}  ", "é".repeat(MAX_NOTE_CHARS));
    assert_eq!(
        parse_note(Some(at_limit))
            .unwrap()
            .map(|n| n.chars().count()),
        Some(MAX_NOTE_CHARS)
    );
    let error = parse_draft(EventDraftInput {
        note: Some("x".repeat(MAX_NOTE_CHARS + 1)),
        ..buy_input()
    })
    .unwrap_err();
    assert_eq!(error.kind, CommandErrorKind::InvalidQuery);
    assert_eq!(error.message, "note must be at most 500 characters");
}

#[test]
fn swap_draft_parses_to_asset_and_to_quantity_and_rejects_bad_values() {
    let draft = parse_draft(EventDraftInput {
        event_type: "SWAP".into(),
        asset: Some(" eth ".into()),
        quantity: Some("1.500000000000000001".into()),
        price_usd: None,
        amount_usd: "1200.50".into(),
        fee_usd: "2.40".into(),
        note: None,
        occurred_at: "2026-01-01T06:30:00+07:00".into(),
        source: "manual".into(),
        to_asset: Some(" btc ".into()),
        to_quantity: Some("0.019960000000000001".into()),
    })
    .unwrap();
    assert_eq!(draft.event_type, EventType::Swap);
    assert_eq!(draft.asset.as_deref(), Some("ETH"));
    assert_eq!(draft.to_asset.as_deref(), Some("BTC"));
    assert_eq!(draft.to_quantity, Some(decimal("0.019960000000000001")));
    assert_eq!(draft.price_usd, None);

    let blank = parse_draft(EventDraftInput {
        to_asset: Some("  \t ".into()),
        to_quantity: Some("   ".into()),
        ..buy_input()
    })
    .unwrap();
    assert_eq!((blank.to_asset, blank.to_quantity), (None, None));

    let too_long = "B".repeat(MAX_ASSET_CHARS + 1);
    for bad_asset in ["ВТС", "BT-C", "B TC", too_long.as_str()] {
        let error = parse_draft(EventDraftInput {
            event_type: "SWAP".into(),
            to_asset: Some(bad_asset.into()),
            ..buy_input()
        })
        .unwrap_err();
        assert_eq!(error.kind, CommandErrorKind::InvalidQuery, "{bad_asset:?}");
        assert_eq!(
            error.message,
            "asset must be 1 to 20 ASCII letters or digits"
        );
    }

    for bad_quantity in ["1,5", "1e-3", " 1", "792281625142643375935439503351"] {
        let error = parse_draft(EventDraftInput {
            event_type: "SWAP".into(),
            to_asset: Some("BTC".into()),
            to_quantity: Some(bad_quantity.into()),
            ..buy_input()
        })
        .unwrap_err();
        assert_eq!(
            error.kind,
            CommandErrorKind::InvalidQuery,
            "{bad_quantity:?}"
        );
        assert_eq!(error.message, "to_quantity must be a decimal number");
    }

    let filter = event_filter(EventFilterInput {
        event_types: vec!["SWAP".into()],
        ..Default::default()
    })
    .unwrap();
    assert_eq!(filter.event_types, vec![EventType::Swap]);
}
