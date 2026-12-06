use std::sync::{
    Mutex,
    atomic::{AtomicUsize, Ordering},
};

use ledger_app::{CachedLedgerStore, LedgerHead};
use sqlx::postgres::PgConnectOptions;

use super::*;

#[derive(Default)]
struct TamperableStore {
    stored_events: Mutex<Vec<StoredEvent>>,
}

impl TamperableStore {
    async fn sample() -> Self {
        Self {
            stored_events: Mutex::new(sample_store().await.load_all().await.unwrap()),
        }
    }

    fn rewrite_note_of_first_event(&self) {
        let mut stored_events = self.stored_events.lock().unwrap();
        stored_events[0].event.note = Some("made-up silent edit".into());
    }
}

impl LedgerStore for TamperableStore {
    async fn load_all(&self) -> Result<Vec<StoredEvent>, AppError> {
        Ok(self.stored_events.lock().unwrap().clone())
    }

    async fn head(&self) -> Result<Option<LedgerHead>, AppError> {
        Ok(self
            .stored_events
            .lock()
            .unwrap()
            .last()
            .map(|stored_event| LedgerHead {
                seq: stored_event.event.seq,
                chain_hash: stored_event.chain_hash,
            }))
    }

    async fn append_with<F>(&self, build_next: F) -> Result<StoredEvent, AppError>
    where
        F: FnOnce(&[StoredEvent]) -> Result<StoredEvent, AppError> + Send,
    {
        let mut stored_events = self.stored_events.lock().unwrap();
        let next_event = build_next(&stored_events)?;
        stored_events.push(next_event.clone());
        Ok(next_event)
    }
}

async fn warm_then_tampered() -> CachedLedgerStore<TamperableStore> {
    let cached = CachedLedgerStore::new(TamperableStore::sample().await);
    cached.projection().await.unwrap();
    cached.inner().rewrite_note_of_first_event();
    assert!(cached.projection().await.is_ok());
    cached
}

async fn assert_cache_now_fails_closed(cached: &CachedLedgerStore<TamperableStore>) {
    assert!(matches!(
        cached.projection().await,
        Err(AppError::Tampered { seq: 1, .. })
    ));
}

#[test]
fn a_verification_that_finds_tampering_drops_the_projection_cache() {
    block_on(async {
        let cached = warm_then_tampered().await;
        let remembered = empty_cache();

        let result = verify_through_cache(&cached, &remembered, at("2026-02-02T00:00:00Z"))
            .await
            .unwrap();

        assert_eq!(result.status, VerificationStatus::Tampered);
        assert_eq!(*remembered.read().await, Some(result));
        assert_cache_now_fails_closed(&cached).await;
    });
}

#[test]
fn a_clean_verification_keeps_the_projection_cache() {
    block_on(async {
        let cached = CachedLedgerStore::new(TamperableStore::sample().await);
        cached.projection().await.unwrap();
        let remembered = empty_cache();

        let result = verify_through_cache(&cached, &remembered, at("2026-02-02T00:00:00Z"))
            .await
            .unwrap();

        assert_eq!(result.status, VerificationStatus::Ok);
        cached.projection().await.unwrap();
        assert_eq!(cached.stats().misses, 1);
    });
}

#[test]
fn previews_that_find_tampering_drop_the_projection_and_the_verification() {
    block_on(async {
        for reversal in [false, true] {
            let cached = warm_then_tampered().await;
            let clean = verification(&TamperableStore::sample().await, at("2026-02-02T00:00:00Z"))
                .await
                .unwrap();
            let remembered = RwLock::new(Some(clean));

            let previewed = if reversal {
                reversal_preview(&cached, &FixedClock, 2, "made-up".into()).await
            } else {
                preview(
                    &cached,
                    &FixedClock,
                    input("DEPOSIT", None, None, None, "10"),
                )
                .await
            };
            let error = forget_cache_after_tampering(&cached, &remembered, previewed)
                .await
                .unwrap_err();

            assert_eq!(error.kind, CommandErrorKind::Tampered, "{reversal}");
            assert_eq!(*remembered.read().await, None);
            assert_cache_now_fails_closed(&cached).await;
        }
    });
}

#[test]
fn previews_rejected_for_rules_keep_the_projection_and_the_verification() {
    block_on(async {
        let cached = CachedLedgerStore::new(TamperableStore::sample().await);
        cached.projection().await.unwrap();
        let clean = verification(cached.inner(), at("2026-02-02T00:00:00Z"))
            .await
            .unwrap();
        let remembered = RwLock::new(Some(clean.clone()));

        let previewed = preview(
            &cached,
            &FixedClock,
            input("WITHDRAW", None, None, None, "400"),
        )
        .await;
        let error = forget_cache_after_tampering(&cached, &remembered, previewed)
            .await
            .unwrap_err();

        assert_eq!(error.kind, CommandErrorKind::Rejected);
        assert_eq!(*remembered.read().await, Some(clean));
        cached.projection().await.unwrap();
        assert_eq!(cached.stats().misses, 1);
    });
}

struct HeadOnlyStore {
    head: Option<LedgerHead>,
    head_fails: bool,
    loads: AtomicUsize,
}

impl HeadOnlyStore {
    fn at(seq: Option<u64>) -> Self {
        Self {
            head: seq.map(|seq| LedgerHead {
                seq,
                chain_hash: [3; 32],
            }),
            head_fails: false,
            loads: AtomicUsize::new(0),
        }
    }

    fn failing() -> Self {
        Self {
            head_fails: true,
            ..Self::at(Some(7))
        }
    }
}

impl LedgerStore for HeadOnlyStore {
    async fn load_all(&self) -> Result<Vec<StoredEvent>, AppError> {
        self.loads.fetch_add(1, Ordering::SeqCst);
        Ok(Vec::new())
    }

    async fn head(&self) -> Result<Option<LedgerHead>, AppError> {
        if self.head_fails {
            return Err(AppError::Store("made-up head failure".into()));
        }
        Ok(self.head)
    }

    async fn append_with<F>(&self, _build_next: F) -> Result<StoredEvent, AppError>
    where
        F: FnOnce(&[StoredEvent]) -> Result<StoredEvent, AppError> + Send,
    {
        panic!("a rejected draft must not append")
    }
}

async fn rejected_preview() -> Result<ledger_app::EventPreview, AppError> {
    ledger_app::preview_event(
        &InMemoryLedgerStore::default(),
        &FixedClock,
        draft(
            EventType::Sell,
            Some("BTC"),
            Some("1"),
            Some("100"),
            "100",
            3,
        ),
    )
    .await
}

#[test]
fn rejected_drafts_take_the_next_seq_from_the_head_without_loading_the_ledger() {
    block_on(async {
        for (store, expected) in [
            (HeadOnlyStore::at(None), Some(1)),
            (HeadOnlyStore::at(Some(41)), Some(42)),
            (HeadOnlyStore::at(Some(u64::MAX)), None),
            (HeadOnlyStore::failing(), None),
        ] {
            let rejected = rejected_preview().await;
            assert!(
                matches!(rejected, Err(AppError::Rejected(_))),
                "{rejected:?}"
            );

            let error = with_new_seq(&store, rejected).await.unwrap_err();

            assert_eq!(error.kind, CommandErrorKind::Rejected);
            assert_eq!(error.new_seq, expected);
            assert_eq!(store.loads.load(Ordering::SeqCst), 0);
        }
    });
}

fn unconnected_store() -> CachedLedgerStore<PostgresLedgerStore> {
    let never_reachable = PgConnectOptions::new()
        .host("127.0.0.1")
        .port(1)
        .database("never_connect");
    let pool = PgPoolOptions::new().connect_lazy_with(never_reachable);
    CachedLedgerStore::new(PostgresLedgerStore::from_pool(pool))
}

#[test]
fn resetting_the_connection_drops_the_cached_store_and_the_verification() {
    block_on(async {
        for demo in [false, true] {
            let dir = config_dir_with(&format!("reset-cache-{demo}"), None);
            let state = AppState::new(dir.clone());
            *state.store.write().await = Some(ActiveStore {
                store: unconnected_store(),
                demo,
                database_class: crate::ai::database_class(demo, demo),
            });
            let verified = verification(&sample_store().await, at("2026-02-02T00:00:00Z"))
                .await
                .unwrap();
            *state.last_verification.write().await = Some(verified);

            state.reset_connection().await;

            assert!(state.store.read().await.is_none());
            assert!(state.last_verification.read().await.is_none());
            let _ = std::fs::remove_dir_all(&dir);
        }
    });
}

fn function_body(source: &str, name: &str) -> String {
    let start = source
        .find(&format!("pub async fn {name}("))
        .unwrap_or_else(|| panic!("{name} not found"));
    let body: Vec<&str> = source[start..]
        .lines()
        .take_while(|line| line.trim_end() != "}")
        .collect();
    assert!(body.len() > 1, "{name} has no body");
    body.join("\n")
}

#[test]
fn every_change_of_database_resets_the_whole_connection_before_probing() {
    let commands = include_str!("../mod.rs");
    let demo = include_str!("../../demo/mod.rs");
    for (source, name, change) in [
        (
            commands,
            "save_connection_settings",
            "apply_connection_settings(",
        ),
        (demo, "set_demo_mode", "switch_demo("),
        (demo, "reset_demo_data", "reset_demo("),
    ] {
        let body = function_body(source, name);
        let positions: Vec<usize> = [
            change,
            "state.reset_connection().await",
            "state.probe().await",
        ]
        .iter()
        .map(|step| {
            body.find(step)
                .unwrap_or_else(|| panic!("{name} is missing {step}"))
        })
        .collect();
        assert!(positions.windows(2).all(|pair| pair[0] < pair[1]), "{name}");
    }
    assert!(!commands.contains("*state.store.write().await = None"));
}

#[test]
fn the_database_class_comes_from_the_active_store_and_is_real_when_unconnected() {
    use ledger_app::DatabaseClass;
    block_on(async {
        let dir = config_dir_with("class-unconnected", None);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("config.json"), b"{not json").unwrap();
        let state = AppState::new(dir);
        assert_eq!(state.active_database_class().await, DatabaseClass::Real);
        for (demo, verified, expected) in [
            (true, true, DatabaseClass::Demo),
            (true, false, DatabaseClass::Real),
            (false, false, DatabaseClass::Real),
        ] {
            *state.store.write().await = Some(ActiveStore {
                store: unconnected_store(),
                demo,
                database_class: crate::ai::database_class(demo, verified),
            });
            assert_eq!(state.active_database_class().await, expected);
            assert_eq!(state.classified_store().await.unwrap().1, expected);
        }
    });
}
