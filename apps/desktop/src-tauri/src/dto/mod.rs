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
    pub to_asset: Option<String>,
    pub to_quantity: Option<String>,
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
    pub to_asset: Option<String>,
    pub to_quantity: Option<String>,
    pub hash_version: u32,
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
        to_asset: event.to_asset,
        to_quantity: event.to_quantity.map(decimal_text),
        hash_version: stored.hash_version,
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
            positions.push((quantity, asset, cost));
        }
    }
    positions.sort_by_key(|(quantity, _, _)| *quantity >= Decimal::ZERO);
    let positions = positions
        .into_iter()
        .map(|(quantity, asset, cost)| PositionDeltaDto {
            asset: asset.to_owned(),
            quantity: decimal_text(quantity),
            cost: decimal_text(cost),
        })
        .collect();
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

pub fn parse_event_type(name: String) -> Result<EventType, CommandError> {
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
        to_asset: asset_symbol(input.to_asset)?,
        to_quantity: parse_optional_decimal("to_quantity", input.to_quantity)?,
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
mod tests;
