use chrono::{DateTime, SecondsFormat, Utc};
use ledger_app::{
    AppError, EventFilter, EventPage, EventView, LedgerSummary, PageRequest, PageSize, PositionView,
};
use ledger_core::EventType;
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use specta_typescript::Number;

use crate::error::{CommandError, CommandErrorKind};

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

pub fn event_page_dto(page: EventPage, request: PageRequest) -> EventPageDto {
    EventPageDto {
        items: page.items.into_iter().map(event_dto).collect(),
        total: page.total,
        page: request.page,
        size: request.size.rows(),
    }
}

fn invalid_query(message: String) -> CommandError {
    CommandError::new(CommandErrorKind::InvalidQuery, message)
}

fn parse_event_type(name: String) -> Result<EventType, CommandError> {
    serde_json::from_value(serde_json::Value::String(name.clone()))
        .map_err(|_| invalid_query(format!("unknown event type: {name}")))
}

fn parse_timestamp(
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

pub fn event_filter(input: EventFilterInput) -> Result<EventFilter, CommandError> {
    Ok(EventFilter {
        event_types: input
            .event_types
            .into_iter()
            .map(parse_event_type)
            .collect::<Result<_, _>>()?,
        asset: non_blank(input.asset),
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
    verified: Result<Option<[u8; 32]>, AppError>,
    head: Option<&EventView>,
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
        Ok(head_chain_hash) => Ok(VerificationDto {
            status: VerificationStatus::Ok,
            head_seq: head
                .filter(|view| Some(view.stored_event.chain_hash) == head_chain_hash)
                .map(|view| view.stored_event.event.seq),
            head_chain_hash: head_chain_hash.map(|hash| hash_hex(&hash)),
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
        assert_eq!(filter.asset.as_deref(), Some("btc"));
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
        let head = view(4, [1; 32]);
        let ok = verification_dto(Ok(Some([1; 32])), Some(&head), checked_at()).unwrap();
        assert_eq!(ok.status, VerificationStatus::Ok);
        assert_eq!(ok.head_seq, Some(4));
        assert_eq!(ok.head_chain_hash, Some("01".repeat(32)));
        assert_eq!(ok.checked_at, "2026-03-04T05:06:07.000000Z");
        let raced = verification_dto(Ok(Some([2; 32])), Some(&head), checked_at()).unwrap();
        assert_eq!(raced.head_seq, None);
        let empty = verification_dto(Ok(None), None, checked_at()).unwrap();
        assert_eq!((empty.head_seq, empty.head_chain_hash), (None, None));
    }

    #[test]
    fn verification_reports_tampering_and_propagates_other_errors() {
        let tampered = verification_dto(
            Err(AppError::Tampered {
                seq: 3,
                reason: "leaf".into(),
            }),
            None,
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
            None,
            checked_at(),
        )
        .unwrap();
        assert_eq!(replay.status, VerificationStatus::Tampered);
        let unavailable =
            verification_dto(Err(AppError::Store("down".into())), None, checked_at()).unwrap_err();
        assert_eq!(unavailable.kind, CommandErrorKind::DbUnavailable);
    }
}
