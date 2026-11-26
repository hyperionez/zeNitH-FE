use std::collections::BTreeSet;

use chrono::{DateTime, SecondsFormat, TimeDelta, Utc};
use ledger_app::{
    AppError, EventDraft, EventFilter, EventPage, EventPreview, EventView, LedgerSummary,
    MANUAL_SOURCE, PageRequest, PageSize, PositionView, StoredEvent,
};
use ledger_core::EventType;
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use specta_typescript::Number;

use crate::error::{CommandError, CommandErrorKind, RejectionReason};

pub const MAX_NOTE_CHARS: usize = 500;
pub const MAX_NOTE_BYTES: usize = 2000;
const MAX_ASSET_CHARS: usize = 20;
const ALLOWED_SOURCES: [&str; 3] = [MANUAL_SOURCE, "bybit", "legacy"];
const BITCOIN_GENESIS_DAY_UNIX_SECONDS: i64 = 1_230_940_800;

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize, specta::Type)]
pub struct EventDraftInput {
    pub event_type: String,
    pub asset: Option<String>,
    pub quantity: Option<String>,
    pub price_usd: Option<String>,
    pub amount_usd: String,
    pub fee_usd: String,
    pub note: Option<String>,
    pub occurred_at: String,
    pub source: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct PreviewDto {
    pub before: SummaryDto,
    pub after: SummaryDto,
    pub delta: SummaryDeltaDto,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct SummaryDeltaDto {
    pub cash: String,
    pub capital: String,
    pub realized_pnl: String,
    pub positions: Vec<PositionDeltaDto>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct PositionDeltaDto {
    pub asset: String,
    pub quantity: String,
    pub cost: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct PositionDto {
    pub asset: String,
    pub quantity: String,
    pub cost: String,
    pub average_cost: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct SummaryDto {
    pub cash: String,
    pub capital: String,
    pub realized_pnl: String,
    pub positions: Vec<PositionDto>,
    #[specta(type = Number)]
    pub event_count: u64,
    #[specta(type = Option<Number>)]
    pub head_seq: Option<u64>,
    pub head_chain_hash: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct EventDto {
    #[specta(type = Number)]
    pub seq: u64,
    pub event_type: String,
    pub asset: Option<String>,
    pub quantity: Option<String>,
    pub price_usd: Option<String>,
    pub amount_usd: String,
    pub fee_usd: String,
    pub note: Option<String>,
    #[specta(type = Option<Number>)]
    pub reverses_seq: Option<u64>,
    #[specta(type = Option<Number>)]
    pub reversed_by: Option<u64>,
    pub event_id: Option<String>,
    pub occurred_at: Option<String>,
    pub recorded_at: Option<String>,
    pub source: Option<String>,
    pub leaf_hash: String,
    pub chain_hash: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct EventPageDto {
    pub items: Vec<EventDto>,
    #[specta(type = Number)]
    pub total: u64,
    pub page: u32,
    pub size: u32,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize, specta::Type)]
pub struct EventFilterInput {
    pub event_types: Vec<String>,
    pub asset: Option<String>,
    pub occurred_from: Option<String>,
    pub occurred_to: Option<String>,
    pub note_contains: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum HealthStatus {
    Connected,
    NotConfigured,
    Unreachable,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct HealthDto {
    pub status: HealthStatus,
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum VerificationStatus {
    Ok,
    Tampered,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct VerificationDto {
    pub status: VerificationStatus,
    #[specta(type = Option<Number>)]
    pub head_seq: Option<u64>,
    pub head_chain_hash: Option<String>,
    pub checked_at: String,
    #[specta(type = Option<Number>)]
    pub tampered_seq: Option<u64>,
    pub reason: Option<String>,
}

pub fn decimal_text(value: Decimal) -> String {
    value.normalize().to_string()
}

pub fn hash_hex(hash: &[u8; 32]) -> String {
    hash.iter().map(|byte| format!("{byte:02x}")).collect()
}

pub fn timestamp_text(value: DateTime<Utc>) -> String {
    value.to_rfc3339_opts(SecondsFormat::Micros, true)
}

pub fn event_type_name(event_type: EventType) -> String {
    serde_json::to_value(event_type)
        .ok()
        .and_then(|value| value.as_str().map(str::to_owned))
        .unwrap_or_default()
}

pub fn position_dto(position: PositionView) -> PositionDto {
    PositionDto {
        asset: position.asset,
        quantity: decimal_text(position.quantity),
        cost: decimal_text(position.cost),
        average_cost: position.average_cost.map(decimal_text),
    }
}

pub fn summary_dto(summary: LedgerSummary) -> SummaryDto {
    SummaryDto {
        cash: decimal_text(summary.cash),
        capital: decimal_text(summary.capital),
        realized_pnl: decimal_text(summary.realized_pnl),
        positions: summary.positions.into_iter().map(position_dto).collect(),
        event_count: summary.event_count,
        head_seq: summary.head.map(|(seq, _)| seq),
        head_chain_hash: summary.head.map(|(_, hash)| hash_hex(&hash)),
    }
}

pub fn event_dto(view: EventView) -> EventDto {
    let stored = view.stored_event;
    let event = stored.event;
    EventDto {
        seq: event.seq,
        event_type: event_type_name(event.event_type),
        asset: event.asset,
        quantity: event.quantity.map(decimal_text),
        price_usd: event.price_usd.map(decimal_text),
        amount_usd: decimal_text(event.amount_usd),
        fee_usd: decimal_text(event.fee_usd),
        note: event.note,
        reverses_seq: event.reverses_seq,
        reversed_by: view.reversed_by,
        event_id: event.event_id.map(|id| id.to_string()),
        occurred_at: event.occurred_at.map(timestamp_text),
        recorded_at: event.recorded_at.map(timestamp_text),
        source: event.source,
        leaf_hash: hash_hex(&stored.leaf_hash),
        chain_hash: hash_hex(&stored.chain_hash),
    }
}

pub fn stored_event_dto(stored_event: StoredEvent) -> EventDto {
    event_dto(EventView {
        stored_event,
        reversed_by: None,
    })
}

fn difference(after: Decimal, before: Decimal) -> Result<Decimal, CommandError> {
    after.checked_sub(before).ok_or_else(|| {
        CommandError::rejected(
            "preview difference is out of range",
            RejectionReason::AmountOverflow,
            None,
        )
    })
}

fn held(positions: &[PositionView], asset: &str) -> (Decimal, Decimal) {
    positions
        .iter()
        .find(|position| position.asset == asset)
        .map_or((Decimal::ZERO, Decimal::ZERO), |position| {
            (position.quantity, position.cost)
        })
}

pub fn summary_delta(
    before: &LedgerSummary,
    after: &LedgerSummary,
) -> Result<SummaryDeltaDto, CommandError> {
    let assets: BTreeSet<&str> = before
        .positions
        .iter()
        .chain(&after.positions)
        .map(|position| position.asset.as_str())
        .collect();
    let mut positions = Vec::new();
    for asset in assets {
        let (quantity_before, cost_before) = held(&before.positions, asset);
        let (quantity_after, cost_after) = held(&after.positions, asset);
        let quantity = difference(quantity_after, quantity_before)?;
        let cost = difference(cost_after, cost_before)?;
        if !quantity.is_zero() || !cost.is_zero() {
            positions.push(PositionDeltaDto {
                asset: asset.to_owned(),
                quantity: decimal_text(quantity),
                cost: decimal_text(cost),
            });
        }
    }
    Ok(SummaryDeltaDto {
        cash: decimal_text(difference(after.cash, before.cash)?),
        capital: decimal_text(difference(after.capital, before.capital)?),
        realized_pnl: decimal_text(difference(after.realized_pnl, before.realized_pnl)?),
        positions,
    })
}

pub fn preview_dto(preview: EventPreview) -> Result<PreviewDto, CommandError> {
    let delta = summary_delta(&preview.before, &preview.after)?;
    Ok(PreviewDto {
        before: summary_dto(preview.before),
        after: summary_dto(preview.after),
        delta,
    })
}

pub fn event_page_dto(page: EventPage, request: PageRequest) -> EventPageDto {
    EventPageDto {
        items: page.items.into_iter().map(event_dto).collect(),
        total: page.total,
        page: request.page,
        size: request.size.rows(),
    }
}

fn invalid_query(message: impl Into<String>) -> CommandError {
    CommandError::new(CommandErrorKind::InvalidQuery, message)
}

fn parse_event_type(name: String) -> Result<EventType, CommandError> {
    serde_json::from_value(serde_json::Value::String(name))
        .map_err(|_| invalid_query("event_type is not a known event type"))
}

fn parse_draft_type(name: String) -> Result<EventType, CommandError> {
    match parse_event_type(name)? {
        EventType::Reversal => Err(invalid_query(
            "event_type REVERSAL is recorded only through reverse_event",
        )),
        event_type => Ok(event_type),
    }
}

pub fn plain_decimal(text: &str) -> Option<Decimal> {
    let plain = text
        .bytes()
        .all(|byte| byte.is_ascii_digit() || byte == b'.' || byte == b'-');
    plain.then(|| Decimal::from_str_exact(text).ok()).flatten()
}

pub fn parse_decimal(field: &str, text: &str) -> Result<Decimal, CommandError> {
    plain_decimal(text).ok_or_else(|| invalid_query(format!("{field} must be a decimal number")))
}

fn parse_optional_decimal(
    field: &str,
    value: Option<String>,
) -> Result<Option<Decimal>, CommandError> {
    non_blank(value)
        .map(|text| parse_decimal(field, &text))
        .transpose()
}

fn is_hidden_or_control(character: char) -> bool {
    matches!(
        character,
        '\u{00AD}'
            | '\u{034F}'
            | '\u{061C}'
            | '\u{180E}'
            | '\u{200B}'..='\u{200F}'
            | '\u{2028}'..='\u{2029}'
            | '\u{202A}'..='\u{202E}'
            | '\u{2060}'..='\u{2064}'
            | '\u{2066}'..='\u{2069}'
            | '\u{FE00}'..='\u{FE0F}'
            | '\u{FEFF}'
            | '\u{FFF9}'..='\u{FFFB}'
            | '\u{E0000}'..='\u{E007F}'
    ) || (character.is_control() && !matches!(character, '\n' | '\t'))
}

pub fn parse_note(note: Option<String>) -> Result<Option<String>, CommandError> {
    let Some(note) = non_blank(note).map(|text| text.trim().to_owned()) else {
        return Ok(None);
    };
    if note.len() > MAX_NOTE_BYTES {
        return Err(invalid_query(format!(
            "note must be at most {MAX_NOTE_BYTES} bytes"
        )));
    }
    if note.chars().count() > MAX_NOTE_CHARS {
        return Err(invalid_query(format!(
            "note must be at most {MAX_NOTE_CHARS} characters"
        )));
    }
    if note.replace("\r\n", "\n").chars().any(is_hidden_or_control) {
        return Err(invalid_query(
            "note contains a control or invisible character",
        ));
    }
    Ok(Some(note))
}

pub fn reversal_note(note: String) -> Result<String, CommandError> {
    parse_note(Some(note))?.ok_or_else(|| invalid_query("note is required for a reversal"))
}

pub fn parse_source(source: String) -> Result<String, CommandError> {
    if ALLOWED_SOURCES.contains(&source.as_str()) {
        Ok(source)
    } else {
        Err(invalid_query("source is not an allowed source"))
    }
}

pub fn event_draft(input: EventDraftInput, now: DateTime<Utc>) -> Result<EventDraft, CommandError> {
    Ok(EventDraft {
        event_type: parse_draft_type(input.event_type)?,
        asset: asset_symbol(input.asset)?,
        quantity: parse_optional_decimal("quantity", input.quantity)?,
        price_usd: parse_optional_decimal("price_usd", input.price_usd)?,
        amount_usd: parse_decimal("amount_usd", &input.amount_usd)?,
        fee_usd: parse_decimal("fee_usd", &input.fee_usd)?,
        note: parse_note(input.note)?,
        reverses_seq: None,
        occurred_at: parse_occurred_at(input.occurred_at, now)?,
        source: parse_source(input.source)?,
    })
}

fn parse_occurred_at(text: String, now: DateTime<Utc>) -> Result<DateTime<Utc>, CommandError> {
    let occurred_at = parse_timestamp("occurred_at", Some(text))?
        .ok_or_else(|| invalid_query("occurred_at must be an RFC 3339 timestamp"))?;
    let latest = now
        .checked_add_signed(TimeDelta::days(1))
        .unwrap_or(DateTime::<Utc>::MAX_UTC);
    if occurred_at.timestamp() < BITCOIN_GENESIS_DAY_UNIX_SECONDS || occurred_at > latest {
        return Err(invalid_query("occurred_at is out of range"));
    }
    Ok(occurred_at)
}

pub fn parse_timestamp(
    field: &str,
    value: Option<String>,
) -> Result<Option<DateTime<Utc>>, CommandError> {
    value
        .map(|text| {
            DateTime::parse_from_rfc3339(&text)
                .map(|parsed| parsed.with_timezone(&Utc))
                .map_err(|_| invalid_query(format!("{field} must be an RFC 3339 timestamp")))
        })
        .transpose()
}

fn non_blank(value: Option<String>) -> Option<String> {
    value.filter(|text| !text.trim().is_empty())
}

fn asset_symbol(value: Option<String>) -> Result<Option<String>, CommandError> {
    let Some(text) = non_blank(value) else {
        return Ok(None);
    };
    let symbol = text.trim();
    if symbol.len() <= MAX_ASSET_CHARS && symbol.bytes().all(|byte| byte.is_ascii_alphanumeric()) {
        Ok(Some(symbol.to_ascii_uppercase()))
    } else {
        Err(invalid_query(
            "asset must be 1 to 20 ASCII letters or digits",
        ))
    }
}

pub fn event_filter(input: EventFilterInput) -> Result<EventFilter, CommandError> {
    Ok(EventFilter {
        event_types: input
            .event_types
            .into_iter()
            .map(parse_event_type)
            .collect::<Result<_, _>>()?,
        asset: asset_symbol(input.asset)?,
        occurred_from: parse_timestamp("occurred_from", non_blank(input.occurred_from))?,
        occurred_to: parse_timestamp("occurred_to", non_blank(input.occurred_to))?,
        note_contains: non_blank(input.note_contains),
    })
}

pub fn page_request(page: u32, size: u32) -> Result<PageRequest, CommandError> {
    let request = PageRequest {
        page,
        size: PageSize::try_from(size)?,
    };
    request.offset()?;
    Ok(request)
}

pub fn health_from_result(result: Result<(), CommandError>) -> Result<HealthDto, CommandError> {
    let health = |status, detail| Ok(HealthDto { status, detail });
    match result {
        Ok(()) => health(HealthStatus::Connected, None),
        Err(error) if error.kind == CommandErrorKind::NotConfigured => {
            health(HealthStatus::NotConfigured, None)
        }
        Err(error) if error.kind == CommandErrorKind::DbUnavailable => {
            health(HealthStatus::Unreachable, Some(error.message))
        }
        Err(error) => Err(error),
    }
}

pub fn verification_dto(
    verified: Result<Option<(u64, [u8; 32])>, AppError>,
    checked_at: DateTime<Utc>,
) -> Result<VerificationDto, CommandError> {
    let tampered = |tampered_seq, reason| VerificationDto {
        status: VerificationStatus::Tampered,
        head_seq: None,
        head_chain_hash: None,
        checked_at: timestamp_text(checked_at),
        tampered_seq,
        reason: Some(reason),
    };
    match verified {
        Ok(head) => Ok(VerificationDto {
            status: VerificationStatus::Ok,
            head_seq: head.map(|(seq, _)| seq),
            head_chain_hash: head.map(|(_, hash)| hash_hex(&hash)),
            checked_at: timestamp_text(checked_at),
            tampered_seq: None,
            reason: None,
        }),
        Err(AppError::Tampered { seq, reason }) => Ok(tampered(Some(seq), reason)),
        Err(error) => {
            let error = CommandError::from(error);
            if error.kind == CommandErrorKind::Tampered {
                Ok(tampered(None, error.message))
            } else {
                Err(error)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use std::str::FromStr;

    use ledger_app::StoredEvent;
    use ledger_core::{Event, LedgerError};

    use super::*;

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
                },
                salt: [9; 32],
                leaf_hash: [0xab; 32],
                chain_hash,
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
        let json = serde_json::to_value(&dto).unwrap();
        assert!(json.get("salt").is_none());
        assert!(!json.to_string().contains(&"09".repeat(32)));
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
                moved("AAA", "2.5", "122.35"),
                moved("CCC", "-2", "-20"),
                moved("DDD", "0.000000000000000001", "0.01"),
            ]
        );
    }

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
    fn health_maps_connection_outcomes() {
        assert_eq!(
            health_from_result(Ok(())).unwrap().status,
            HealthStatus::Connected
        );
        let not_configured =
            health_from_result(Err(CommandError::new(CommandErrorKind::NotConfigured, "x")))
                .unwrap();
        assert_eq!(not_configured.status, HealthStatus::NotConfigured);
        let unreachable = health_from_result(Err(CommandError::new(
            CommandErrorKind::DbUnavailable,
            "connection timed out",
        )))
        .unwrap();
        assert_eq!(unreachable.status, HealthStatus::Unreachable);
        assert_eq!(unreachable.detail.as_deref(), Some("connection timed out"));
        assert!(
            health_from_result(Err(CommandError::new(CommandErrorKind::Credential, "x"))).is_err()
        );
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
        }
    }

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
}
