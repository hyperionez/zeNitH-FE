use std::{path::Path, sync::Arc};

use adapter_gemini::{DEFAULT_GEMINI_BASE_URL, GeminiClient};
use adapter_postgres::PostgresLedgerStore;
use ledger_app::{
    AskAssistantRequest, CachedLedgerStore, DatabaseClass, LlmAccess, LlmBillingTier, LlmModels,
    LlmRuntime, NoKnowledgeSearch, ProposalSource, SystemClock, SystemSleeper, ToolCapabilities,
    ToolDispatcher,
};
use tauri::{State, async_runtime::RwLock};

use crate::{
    commands::AppState,
    error::{CommandError, CommandErrorKind},
};

pub mod dto;
pub mod settings;

#[cfg(test)]
mod tests;

use dto::{
    AiSettingsDto, AskAssistantInput, AssistantReplyDto, CategoryFallbackDto, LlmTelemetryDto,
    McpLaunchInfoDto, SaveAiSettingsInput,
};
use settings::{AiSettingsFile, ApiKeyStore};

pub const MCP_EXECUTABLE: &str = if cfg!(windows) {
    "ledger-mcp.exe"
} else {
    "ledger-mcp"
};

pub fn database_class(demo: bool, demo_database_verified: bool) -> DatabaseClass {
    if demo && demo_database_verified {
        DatabaseClass::Demo
    } else {
        DatabaseClass::Real
    }
}

pub fn require_demo_data_confirmation(
    billing_tier: LlmBillingTier,
    confirmed: Option<bool>,
) -> Result<(), CommandError> {
    if billing_tier == LlmBillingTier::Free && confirmed != Some(true) {
        return Err(CommandError::new(
            CommandErrorKind::InvalidSettings,
            "confirm that the file holds no real account data",
        ));
    }
    Ok(())
}

pub fn mcp_executable(executable_dir: Option<&Path>, debug_build: bool) -> Option<String> {
    if debug_build {
        return None;
    }
    let path = executable_dir?.join(MCP_EXECUTABLE);
    path.is_file().then(|| path.display().to_string())
}

pub struct AiServices {
    client: RwLock<Option<Arc<GeminiClient>>>,
}

impl AiServices {
    pub fn new() -> Self {
        Self {
            client: RwLock::new(None),
        }
    }

    pub async fn forget_client(&self) {
        *self.client.write().await = None;
    }

    pub async fn client(&self, keys: &impl ApiKeyStore) -> Result<Arc<GeminiClient>, CommandError> {
        if let Some(client) = self.client.read().await.as_ref() {
            return Ok(Arc::clone(client));
        }
        let mut slot = self.client.write().await;
        if let Some(client) = slot.as_ref() {
            return Ok(Arc::clone(client));
        }
        let key = keys
            .read_api_key()?
            .ok_or_else(CommandError::ai_not_configured)?;
        let client = GeminiClient::new(DEFAULT_GEMINI_BASE_URL, key).map_err(|_| {
            CommandError::new(CommandErrorKind::Internal, "AI client cannot be created")
        })?;
        let client = Arc::new(client);
        *slot = Some(Arc::clone(&client));
        Ok(client)
    }
}

pub struct AiSession {
    pub store: CachedLedgerStore<PostgresLedgerStore>,
    pub settings: AiSettingsFile,
    pub access: LlmAccess,
    pub client: Arc<GeminiClient>,
}

impl AiSession {
    pub async fn open(state: &AppState) -> Result<Self, CommandError> {
        let (store, database_class) = state.classified_store().await?;
        let settings = settings::load(state.config_dir())?;
        let access = LlmAccess {
            database_class,
            billing_tier: settings.billing_tier,
        };
        access.check()?;
        let client = state.ai.client(&state.credentials).await?;
        Ok(Self {
            store,
            settings,
            access,
            client,
        })
    }

    pub fn runtime(
        &self,
    ) -> LlmRuntime<
        '_,
        GeminiClient,
        SystemSleeper,
        SystemClock,
        CachedLedgerStore<PostgresLedgerStore>,
    > {
        LlmRuntime {
            client: &self.client,
            sleeper: &SystemSleeper,
            clock: &SystemClock,
            calls: &self.store,
            access: self.access,
            models: LlmModels {
                model: self.settings.model.clone(),
                fast_model: self.settings.fast_model.clone(),
                effort: None,
            },
        }
    }
}

async fn settings_dto(state: &AppState) -> Result<AiSettingsDto, CommandError> {
    let settings = settings::load(state.config_dir())?;
    let has_api_key = settings::has_api_key(&state.credentials)?;
    let database_class = state.active_database_class().await;
    Ok(AiSettingsDto::new(&settings, has_api_key, database_class))
}

#[tauri::command]
#[specta::specta]
pub async fn get_ai_settings(state: State<'_, AppState>) -> Result<AiSettingsDto, CommandError> {
    settings_dto(&state).await
}

#[tauri::command]
#[specta::specta]
pub async fn save_ai_settings(
    state: State<'_, AppState>,
    input: SaveAiSettingsInput,
) -> Result<AiSettingsDto, CommandError> {
    let key_changed = input
        .api_key
        .as_ref()
        .is_some_and(|key| !key.trim().is_empty());
    settings::apply_ai_settings(state.config_dir(), &state.credentials, input)?;
    if key_changed {
        state.ai.forget_client().await;
    }
    settings_dto(&state).await
}

#[tauri::command]
#[specta::specta]
pub async fn delete_ai_api_key(state: State<'_, AppState>) -> Result<AiSettingsDto, CommandError> {
    settings::delete_api_key(&state.credentials)?;
    state.ai.forget_client().await;
    settings_dto(&state).await
}

#[tauri::command]
#[specta::specta]
pub async fn ask_assistant(
    state: State<'_, AppState>,
    input: AskAssistantInput,
) -> Result<AssistantReplyDto, CommandError> {
    let session = AiSession::open(&state).await?;
    let dispatcher = ToolDispatcher {
        ledger: &session.store,
        prices: &session.store,
        settings: &session.store,
        categories: &session.store,
        proposals: &session.store,
        clock: &SystemClock,
        reconciliation: &session.store,
        knowledge: &NoKnowledgeSearch,
        capabilities: ToolCapabilities::full(),
        proposal_source: ProposalSource::Assistant,
    };
    let request = AskAssistantRequest {
        question: input.question,
        locale: input.locale.into(),
        quick_prompt: input.quick_prompt.map(Into::into),
        history: input
            .conversation_history
            .unwrap_or_default()
            .into_iter()
            .map(Into::into)
            .collect(),
        rpm_saver: session.settings.rpm_saver,
    };
    let runtime = session.runtime();
    let answered = ledger_app::ask_assistant(&dispatcher, &runtime, &session.store, request)
        .await
        .map(AssistantReplyDto::from)
        .map_err(CommandError::from);
    state.forget_after_tampering(&session.store, answered).await
}

#[tauri::command]
#[specta::specta]
pub async fn classify_other_categories(
    state: State<'_, AppState>,
) -> Result<CategoryFallbackDto, CommandError> {
    let session = AiSession::open(&state).await?;
    let runtime = session.runtime();
    let classified = ledger_app::classify_other_categories_with_llm(
        &session.store,
        &session.store,
        &session.store,
        &runtime,
        &SystemClock,
    )
    .await
    .map(CategoryFallbackDto::from)
    .map_err(CommandError::from);
    state
        .forget_after_tampering(&session.store, classified)
        .await
}

#[tauri::command]
#[specta::specta]
pub async fn get_llm_telemetry(
    state: State<'_, AppState>,
    days: u32,
) -> Result<LlmTelemetryDto, CommandError> {
    let store = state.store().await?;
    let telemetry = ledger_app::llm_telemetry(&store, &SystemClock, days).await?;
    Ok(LlmTelemetryDto::new(days, &telemetry))
}

#[tauri::command]
#[specta::specta]
pub async fn clear_llm_cache(state: State<'_, AppState>) -> Result<u32, CommandError> {
    let store = state.store().await?;
    let removed = ledger_app::clear_llm_cache(&store).await?;
    Ok(u32::try_from(removed).unwrap_or(u32::MAX))
}

#[tauri::command]
#[specta::specta]
pub fn get_mcp_launch_info() -> Result<McpLaunchInfoDto, CommandError> {
    let executable_dir = std::env::current_exe()
        .ok()
        .and_then(|path| path.parent().map(Path::to_path_buf));
    Ok(McpLaunchInfoDto {
        executable_path: mcp_executable(executable_dir.as_deref(), cfg!(debug_assertions)),
    })
}
