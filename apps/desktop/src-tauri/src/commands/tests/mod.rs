use std::{
    cell::{Cell, RefCell},
    str::FromStr,
};

use adapter_secrets::SecretError;
use ledger_app::{
    AppError, Clock, EventDraft, InMemoryLedgerStore, SaltSource, StoredEvent, record_event,
};
use ledger_core::EventType;
use rust_decimal::Decimal;
use tauri::async_runtime::block_on;

use super::*;
use crate::{
    dto::{PositionDeltaDto, SummaryDeltaDto, VerificationStatus},
    error::RejectionReason,
};

mod cache;
mod connection;
mod writes;

struct FixedClock;

impl Clock for FixedClock {
    fn now(&self) -> DateTime<Utc> {
        at("2026-02-01T00:00:00Z")
    }
}

struct FixedSalt;

impl SaltSource for FixedSalt {
    fn next_salt(&self) -> Result<[u8; 32], AppError> {
        Ok([7; 32])
    }
}

fn at(text: &str) -> DateTime<Utc> {
    DateTime::parse_from_rfc3339(text)
        .unwrap()
        .with_timezone(&Utc)
}

fn decimal(text: &str) -> Decimal {
    Decimal::from_str(text).unwrap()
}

fn draft(
    event_type: EventType,
    asset: Option<&str>,
    quantity: Option<&str>,
    price: Option<&str>,
    amount: &str,
    day: u32,
) -> EventDraft {
    EventDraft {
        event_type,
        asset: asset.map(str::to_owned),
        quantity: quantity.map(decimal),
        price_usd: price.map(decimal),
        amount_usd: decimal(amount),
        fee_usd: Decimal::ZERO,
        note: None,
        reverses_seq: None,
        occurred_at: at(&format!("2026-01-{day:02}T10:00:00Z")),
        source: "test".into(),
        to_asset: None,
        to_quantity: None,
    }
}

async fn sample_store() -> InMemoryLedgerStore {
    let store = InMemoryLedgerStore::default();
    for event_draft in [
        draft(EventType::Deposit, None, None, None, "1000", 1),
        draft(
            EventType::Buy,
            Some("ETH"),
            Some("0.5"),
            Some("1200"),
            "600",
            2,
        ),
        draft(
            EventType::Buy,
            Some("BTC"),
            Some("0.001"),
            Some("100000"),
            "100",
            3,
        ),
    ] {
        record_event(&store, &FixedClock, &FixedSalt, event_draft)
            .await
            .unwrap();
    }
    store
}

#[test]
fn summary_over_in_memory_store_uses_string_decimals() {
    block_on(async {
        let store = sample_store().await;
        let dto = summary(&store).await.unwrap();
        assert_eq!(dto.cash, "300");
        assert_eq!(dto.capital, "1000");
        assert_eq!(dto.realized_pnl, "0");
        assert_eq!(dto.event_count, 3);
        assert_eq!(dto.head_seq, Some(3));
        let head = store.load_all().await.unwrap().pop().unwrap();
        assert_eq!(dto.head_chain_hash, Some(dto::hash_hex(&head.chain_hash)));
        let btc = dto.positions.iter().find(|p| p.asset == "BTC").unwrap();
        assert_eq!(btc.quantity, "0.001");
        assert_eq!(btc.cost, "100");
        assert_eq!(btc.average_cost.as_deref(), Some("100000"));
    });
}

#[test]
fn empty_store_summary_has_no_head() {
    block_on(async {
        let dto = summary(&InMemoryLedgerStore::default()).await.unwrap();
        assert_eq!(dto.event_count, 0);
        assert_eq!((dto.head_seq, dto.head_chain_hash), (None, None));
        assert!(dto.positions.is_empty());
    });
}

#[test]
fn list_over_in_memory_store_filters_and_pages_newest_first() {
    block_on(async {
        let store = sample_store().await;
        let all = event_page(&store, EventFilterInput::default(), 1, 10)
            .await
            .unwrap();
        assert_eq!(all.total, 3);
        assert_eq!((all.page, all.size), (1, 10));
        let seqs: Vec<u64> = all.items.iter().map(|item| item.seq).collect();
        assert_eq!(seqs, vec![3, 2, 1]);

        let buys = event_page(
            &store,
            EventFilterInput {
                event_types: vec!["BUY".into()],
                asset: Some("eth".into()),
                ..Default::default()
            },
            1,
            25,
        )
        .await
        .unwrap();
        assert_eq!(buys.total, 1);
        assert_eq!(buys.items[0].event_type, "BUY");
        assert_eq!(buys.items[0].quantity.as_deref(), Some("0.5"));

        let invalid = event_page(&store, EventFilterInput::default(), 1, 7).await;
        assert_eq!(invalid.unwrap_err().kind, CommandErrorKind::InvalidQuery);
    });
}

#[test]
fn event_detail_maps_found_and_missing() {
    block_on(async {
        let store = sample_store().await;
        assert_eq!(
            event(&store, 2).await.unwrap().asset.as_deref(),
            Some("ETH")
        );
        assert_eq!(
            event(&store, 99).await.unwrap_err().kind,
            CommandErrorKind::NotFound
        );
    });
}

#[derive(Default)]
struct FakeCredentials {
    reads: Cell<u32>,
    writes: Cell<u32>,
    stored: RefCell<Option<String>>,
}

impl FakeCredentials {
    fn holding(password: &str) -> Self {
        Self {
            stored: RefCell::new(Some(password.to_owned())),
            ..Self::default()
        }
    }
}

impl Credentials for FakeCredentials {
    fn read_password(&self) -> Result<Option<SecretString>, CommandError> {
        self.reads.set(self.reads.get() + 1);
        Ok(self.stored.borrow().clone().map(SecretString::from))
    }

    fn write_password(&self, password: &SecretString) -> Result<(), CommandError> {
        self.writes.set(self.writes.get() + 1);
        *self.stored.borrow_mut() = Some(password.expose_secret().to_owned());
        Ok(())
    }

    fn delete_password(&self) -> Result<(), CommandError> {
        *self.stored.borrow_mut() = None;
        Ok(())
    }
}

fn config_dir_with(name: &str, saved: Option<&ConnectionSettingsInput>) -> PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "zenith-desktop-commands-{}-{name}",
        std::process::id()
    ));
    let _ = std::fs::remove_dir_all(&dir);
    if let Some(saved) = saved {
        settings::save(&dir, saved).unwrap();
    }
    dir
}

fn target(host: &str) -> ConnectionSettingsInput {
    ConnectionSettingsInput {
        host: host.into(),
        port: 6543,
        database: "made_up".into(),
        user: "reader".into(),
        allow_remote: true,
    }
}

fn config_dir_that_cannot_be_written(name: &str) -> PathBuf {
    let dir = config_dir_with(name, None);
    std::fs::create_dir_all(dir.join("config.json")).unwrap();
    dir
}

fn assert_config_untouched(dir: &Path) {
    assert!(dir.join("config.json").is_dir());
    assert_eq!(std::fs::read_dir(dir).unwrap().count(), 1);
}

fn input(
    event_type: &str,
    asset: Option<&str>,
    quantity: Option<&str>,
    price: Option<&str>,
    amount: &str,
) -> EventDraftInput {
    EventDraftInput {
        event_type: event_type.into(),
        asset: asset.map(str::to_owned),
        quantity: quantity.map(str::to_owned),
        price_usd: price.map(str::to_owned),
        amount_usd: amount.into(),
        fee_usd: "0".into(),
        note: None,
        occurred_at: "2026-01-04T10:00:00Z".into(),
        source: "manual".into(),
        to_asset: None,
        to_quantity: None,
    }
}

fn empty_cache() -> VerificationCache {
    RwLock::new(None)
}

async fn record_input(
    store: &InMemoryLedgerStore,
    draft: EventDraftInput,
) -> Result<EventDto, CommandError> {
    record(store, &FixedClock, &FixedSalt, &empty_cache(), draft).await
}

async fn reverse_with(
    store: &InMemoryLedgerStore,
    seq: u64,
    source: &str,
) -> Result<EventDto, CommandError> {
    reverse(
        store,
        &FixedClock,
        &FixedSalt,
        &empty_cache(),
        seq,
        "made-up mistake".into(),
        source.into(),
    )
    .await
}

fn assert_rejected<T: std::fmt::Debug>(
    result: Result<T, CommandError>,
    reason: RejectionReason,
    seq: u64,
    new_seq: u64,
) {
    let error = result.unwrap_err();
    assert_eq!(error.kind, CommandErrorKind::Rejected);
    assert_eq!(error.reason, Some(reason));
    assert_eq!(error.seq, Some(seq));
    assert_eq!(error.new_seq, Some(new_seq));
}

struct FailingCredentials(String);

impl FailingCredentials {
    fn failure(&self) -> CommandError {
        CommandError::from(SecretError::Store(self.0.clone()))
    }
}

impl Credentials for FailingCredentials {
    fn read_password(&self) -> Result<Option<SecretString>, CommandError> {
        Err(self.failure())
    }

    fn write_password(&self, _password: &SecretString) -> Result<(), CommandError> {
        Err(self.failure())
    }

    fn delete_password(&self) -> Result<(), CommandError> {
        Err(self.failure())
    }
}

async fn event_count(store: &InMemoryLedgerStore) -> usize {
    store.load_all().await.unwrap().len()
}
