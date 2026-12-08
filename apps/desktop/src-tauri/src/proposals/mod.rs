use std::{
    fs::File,
    io::Read,
    path::{Path, PathBuf},
};

use ledger_app::{
    CsvPreset, DraftInput, LlmAccess, MAX_CSV_BYTES, MAX_IMAGE_BYTES, MAX_PROPOSAL_BATCH_PAGE,
    OsSaltSource, ProposalBatch, ProposalStore, ProposalWarning, ProposalWarningCode, SystemClock,
};
use ledger_core::EventType;
use rust_decimal::Decimal;
use tauri::{
    AppHandle, State,
    async_runtime::{Mutex, spawn_blocking},
};
use tauri_plugin_dialog::DialogExt;

use crate::{
    ai::{self, AiSession},
    commands::AppState,
    dto::{self as ledger_dto, hash_hex},
    error::{CommandError, CommandErrorKind},
};

pub(crate) mod dto;

#[cfg(test)]
mod tests;

use dto::{
    ApproveProposalBatchDto, CsvPresetDto, ImportCsvInput, ImportFileKindDto, ImportOutcomeDto,
    ImportScreenshotInput, ListProposalsInput, ProposalBatchDto, ProposalBatchPageDto,
    ProposalBatchPreviewDto, ProposalItemDto, UpdateProposalDraftInput, cursor, import_outcome,
    parse_id,
};

fn invalid_query(message: &str) -> CommandError {
    CommandError::new(CommandErrorKind::InvalidQuery, message)
}

pub struct ImportServices {
    chosen_file: Mutex<Option<(ImportFileKindDto, PathBuf)>>,
}

impl ImportServices {
    pub fn new() -> Self {
        Self {
            chosen_file: Mutex::new(None),
        }
    }

    pub async fn remember(&self, kind: ImportFileKindDto, path: Option<PathBuf>) -> Option<String> {
        let name = path
            .as_deref()
            .and_then(Path::file_name)
            .map(|name| name.to_string_lossy().into_owned());
        *self.chosen_file.lock().await = path.map(|path| (kind, path));
        name
    }

    pub async fn take(&self, kind: ImportFileKindDto) -> Result<PathBuf, CommandError> {
        let mut slot = self.chosen_file.lock().await;
        match slot.as_ref() {
            None => Err(invalid_query("no import file is chosen")),
            Some((chosen, _)) if *chosen != kind => {
                Err(invalid_query("chosen file is of another kind"))
            }
            Some(_) => slot
                .take()
                .map(|(_, path)| path)
                .ok_or_else(|| invalid_query("no import file is chosen")),
        }
    }
}

pub fn read_limited(path: &Path, limit: usize) -> Result<Vec<u8>, CommandError> {
    let unreadable = |_| invalid_query("import file cannot be read");
    let file = File::open(path).map_err(unreadable)?;
    let mut bytes = Vec::new();
    file.take(u64::try_from(limit).unwrap_or(u64::MAX).saturating_add(1))
        .read_to_end(&mut bytes)
        .map_err(unreadable)?;
    Ok(bytes)
}

async fn read_chosen(path: PathBuf, limit: usize) -> Result<Vec<u8>, CommandError> {
    spawn_blocking(move || read_limited(&path, limit))
        .await
        .map_err(|_| CommandError::new(CommandErrorKind::Internal, "import file read failed"))?
}

pub fn import_gate(access: LlmAccess, confirmed: Option<bool>) -> Result<(), CommandError> {
    access.check()?;
    ai::require_demo_data_confirmation(access.billing_tier, confirmed)
}

pub fn uses_llm_mapping(input: &ImportCsvInput) -> bool {
    input.allow_llm_mapping && input.preset.unwrap_or_default() == CsvPresetDto::Auto
}

fn optional_decimal(field: &str, value: Option<String>) -> Result<Option<Decimal>, CommandError> {
    value
        .filter(|text| !text.trim().is_empty())
        .map(|text| ledger_dto::parse_decimal(field, text.trim()))
        .transpose()
}

pub fn draft_input(
    input: UpdateProposalDraftInput,
    existing: &[ProposalWarning],
) -> Result<DraftInput, CommandError> {
    let occurred_at = ledger_dto::parse_timestamp("occurred_at", Some(input.occurred_at))?
        .ok_or_else(|| invalid_query("occurred_at must be an RFC 3339 timestamp"))?;
    let event_type = ledger_dto::parse_event_type(input.event_type)?;
    let amount_usd = optional_decimal("amount_usd", input.amount_usd)?;
    Ok(DraftInput {
        event_type,
        asset: input
            .asset
            .map(|asset| asset.trim().to_owned())
            .filter(|asset| !asset.is_empty()),
        quantity: optional_decimal("quantity", input.quantity)?,
        price_usd: optional_decimal("price_usd", input.price_usd)?,
        amount_usd: if event_type == EventType::Reversal {
            Some(amount_usd.unwrap_or(Decimal::ZERO))
        } else {
            amount_usd
        },
        fee_usd: optional_decimal("fee_usd", input.fee_usd)?,
        note: ledger_dto::parse_note(input.note)?,
        reverses_seq: input.reverses_seq.map(u64::from),
        occurred_at,
        warnings: existing
            .iter()
            .filter(|warning| warning.code != ProposalWarningCode::AmountRecomputed)
            .cloned()
            .collect(),
        to_asset: input
            .to_asset
            .map(|asset| asset.trim().to_owned())
            .filter(|asset| !asset.is_empty()),
        to_quantity: optional_decimal("to_quantity", input.to_quantity)?,
    })
}

#[tauri::command]
#[specta::specta]
pub async fn count_pending_proposal_batches(
    state: State<'_, AppState>,
) -> Result<u32, CommandError> {
    let store = state.store().await?;
    Ok(ledger_app::count_pending_batches(&store).await?)
}

#[tauri::command]
#[specta::specta]
pub async fn list_proposals(
    state: State<'_, AppState>,
    input: ListProposalsInput,
) -> Result<ProposalBatchPageDto, CommandError> {
    let before = cursor(input.before_sort_at, input.before_batch_id)?;
    let store = state.store().await?;
    let page = ledger_app::list_proposal_batches(
        &store,
        input.status.map(Into::into),
        input.limit.unwrap_or(MAX_PROPOSAL_BATCH_PAGE),
        before,
    )
    .await?;
    Ok(page.into())
}

#[tauri::command]
#[specta::specta]
pub async fn get_proposal_batch(
    state: State<'_, AppState>,
    batch_id: String,
) -> Result<ProposalBatchDto, CommandError> {
    let batch_id = parse_id(&batch_id)?;
    let store = state.store().await?;
    let items = store.load_batch(batch_id).await?;
    ProposalBatch::from_items(items)
        .map(ProposalBatchDto::from)
        .ok_or_else(|| CommandError::new(CommandErrorKind::NotFound, "proposal batch not found"))
}

#[tauri::command]
#[specta::specta]
pub async fn preview_proposal_batch(
    state: State<'_, AppState>,
    batch_id: String,
) -> Result<ProposalBatchPreviewDto, CommandError> {
    let batch_id = parse_id(&batch_id)?;
    let store = state.store().await?;
    let previewed = ledger_app::preview_proposal_batch(&store, &store, &SystemClock, batch_id)
        .await
        .map(ProposalBatchPreviewDto::from)
        .map_err(CommandError::from);
    state.forget_after_tampering(&store, previewed).await
}

#[tauri::command]
#[specta::specta]
pub async fn update_proposal_draft(
    state: State<'_, AppState>,
    input: UpdateProposalDraftInput,
) -> Result<ProposalItemDto, CommandError> {
    let id = parse_id(&input.id)?;
    let store = state.store().await?;
    let existing = store
        .load_proposal(id)
        .await?
        .ok_or_else(|| CommandError::new(CommandErrorKind::NotFound, "proposal not found"))?;
    let draft = draft_input(input, &existing.warnings)?;
    let updated = ledger_app::update_proposal_draft(&store, &SystemClock, id, draft).await?;
    Ok(updated.into())
}

#[tauri::command]
#[specta::specta]
pub async fn approve_proposal_batch(
    state: State<'_, AppState>,
    batch_id: String,
) -> Result<ApproveProposalBatchDto, CommandError> {
    let batch_id = parse_id(&batch_id)?;
    let store = state.store().await?;
    let approved =
        ledger_app::approve_proposal_batch(&store, &SystemClock, &OsSaltSource, batch_id).await;
    state.forget_verification_after(&approved).await;
    let approved = approved?;
    let head = approved
        .events
        .last()
        .ok_or_else(|| CommandError::new(CommandErrorKind::Internal, "approved batch is empty"))?;
    Ok(ApproveProposalBatchDto {
        batch_id: approved.batch_id.to_string(),
        resulting_seqs: approved
            .events
            .iter()
            .map(|stored| stored.event.seq)
            .collect(),
        head_seq: head.event.seq,
        head_chain_hash: hash_hex(&head.chain_hash),
    })
}

#[tauri::command]
#[specta::specta]
pub async fn reject_proposal_batch(
    state: State<'_, AppState>,
    batch_id: String,
) -> Result<(), CommandError> {
    let batch_id = parse_id(&batch_id)?;
    let store = state.store().await?;
    ledger_app::reject_proposal_batch(&store, &SystemClock, batch_id).await?;
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn choose_import_file(
    app: AppHandle,
    state: State<'_, AppState>,
    kind: ImportFileKindDto,
) -> Result<Option<String>, CommandError> {
    let dialog = match kind {
        ImportFileKindDto::Csv => app.dialog().file().add_filter("CSV", &["csv"]),
        ImportFileKindDto::Screenshot => app
            .dialog()
            .file()
            .add_filter("PNG, JPEG, WebP", &["png", "jpg", "jpeg", "webp"]),
    };
    let picked = spawn_blocking(move || dialog.blocking_pick_file())
        .await
        .map_err(|_| CommandError::new(CommandErrorKind::Internal, "file dialog failed"))?
        .map(|picked| {
            picked
                .into_path()
                .map_err(|_| invalid_query("import file cannot be read"))
        })
        .transpose()?;
    Ok(state.imports.remember(kind, picked).await)
}

#[tauri::command]
#[specta::specta]
pub async fn import_csv_file(
    state: State<'_, AppState>,
    input: ImportCsvInput,
) -> Result<ImportOutcomeDto, CommandError> {
    if uses_llm_mapping(&input) {
        let (_, database_class) = state.classified_store().await?;
        let settings = ai::settings::load(state.config_dir())?;
        import_gate(
            LlmAccess {
                database_class,
                billing_tier: settings.billing_tier,
            },
            input.not_personal_data_confirmed,
        )?;
    }
    if uses_llm_mapping(&input) {
        let session = AiSession::open(&state).await?;
        let bytes = read_chosen(
            state.imports.take(ImportFileKindDto::Csv).await?,
            MAX_CSV_BYTES,
        )
        .await?;
        let runtime = session.runtime();
        return import_outcome(
            ledger_app::import_csv_with_llm_mapping(&session.store, &SystemClock, &runtime, &bytes)
                .await,
        );
    }
    let store = state.store().await?;
    let bytes = read_chosen(
        state.imports.take(ImportFileKindDto::Csv).await?,
        MAX_CSV_BYTES,
    )
    .await?;
    let preset = CsvPreset::from(input.preset.unwrap_or_default());
    import_outcome(ledger_app::import_csv(&store, &SystemClock, &bytes, preset).await)
}

#[tauri::command]
#[specta::specta]
pub async fn import_screenshot_file(
    state: State<'_, AppState>,
    input: ImportScreenshotInput,
) -> Result<ImportOutcomeDto, CommandError> {
    let session = AiSession::open(&state).await?;
    import_gate(session.access, input.not_personal_data_confirmed)?;
    let bytes = read_chosen(
        state.imports.take(ImportFileKindDto::Screenshot).await?,
        MAX_IMAGE_BYTES,
    )
    .await?;
    let runtime = session.runtime();
    import_outcome(
        ledger_app::import_screenshot(&session.store, &SystemClock, &runtime, &bytes).await,
    )
}
