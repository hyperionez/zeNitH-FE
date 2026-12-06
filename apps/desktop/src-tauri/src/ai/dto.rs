use ledger_app::{
    AssetCategory, AssistantLocale, AssistantReply, CategoryFallbackReport, ChatTurn,
    DatabaseClass, LlmBillingTier, LlmRole, LlmTelemetry, PrivacyBlockReason, QuickPromptId,
    ToolCitation, check_llm_privacy,
};
use serde::{Deserialize, Serialize};
use specta_typescript::Number;

use super::settings::{AiSettingsFile, DEFAULT_FAST_MODEL, DEFAULT_MODEL};
use crate::dto::decimal_text;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum LlmBillingTierDto {
    Free,
    Paid,
}

impl From<LlmBillingTierDto> for LlmBillingTier {
    fn from(tier: LlmBillingTierDto) -> Self {
        match tier {
            LlmBillingTierDto::Free => Self::Free,
            LlmBillingTierDto::Paid => Self::Paid,
        }
    }
}

impl From<LlmBillingTier> for LlmBillingTierDto {
    fn from(tier: LlmBillingTier) -> Self {
        match tier {
            LlmBillingTier::Free => Self::Free,
            LlmBillingTier::Paid => Self::Paid,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum DatabaseClassDto {
    Demo,
    Real,
}

impl From<DatabaseClass> for DatabaseClassDto {
    fn from(class: DatabaseClass) -> Self {
        match class {
            DatabaseClass::Demo => Self::Demo,
            DatabaseClass::Real => Self::Real,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum PrivacyBlockReasonDto {
    FreeTierOnRealDatabase,
}

impl From<PrivacyBlockReason> for PrivacyBlockReasonDto {
    fn from(reason: PrivacyBlockReason) -> Self {
        match reason {
            PrivacyBlockReason::FreeTierOnRealDatabase => Self::FreeTierOnRealDatabase,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct AiSettingsDto {
    pub provider: String,
    pub model: String,
    pub fast_model: String,
    pub default_model: String,
    pub default_fast_model: String,
    pub billing_tier: LlmBillingTierDto,
    pub has_api_key: bool,
    pub rpm_saver: bool,
    pub database_class: DatabaseClassDto,
    pub allowed_on_active_db: bool,
    pub privacy_block_reason: Option<PrivacyBlockReasonDto>,
}

impl AiSettingsDto {
    pub fn new(
        settings: &AiSettingsFile,
        has_api_key: bool,
        database_class: DatabaseClass,
    ) -> Self {
        let blocked = check_llm_privacy(database_class, settings.billing_tier).err();
        Self {
            provider: "gemini".to_owned(),
            model: settings.model.clone(),
            fast_model: settings.fast_model.clone(),
            default_model: DEFAULT_MODEL.to_owned(),
            default_fast_model: DEFAULT_FAST_MODEL.to_owned(),
            billing_tier: settings.billing_tier.into(),
            has_api_key,
            rpm_saver: settings.rpm_saver,
            database_class: database_class.into(),
            allowed_on_active_db: blocked.is_none(),
            privacy_block_reason: blocked.map(PrivacyBlockReasonDto::from),
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize, specta::Type)]
pub struct SaveAiSettingsInput {
    pub model: Option<String>,
    pub fast_model: Option<String>,
    pub billing_tier: Option<LlmBillingTierDto>,
    pub paid_tier_confirmed: Option<bool>,
    pub rpm_saver: Option<bool>,
    pub api_key: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum QuickPromptIdDto {
    PortfolioSummary,
    #[serde(rename = "risk_90d")]
    Risk90d,
    AllocationDrift,
    RebalanceToTarget,
    EventsThisMonth,
    DataQuality,
}

impl From<QuickPromptIdDto> for QuickPromptId {
    fn from(prompt: QuickPromptIdDto) -> Self {
        match prompt {
            QuickPromptIdDto::PortfolioSummary => Self::PortfolioSummary,
            QuickPromptIdDto::Risk90d => Self::Risk90d,
            QuickPromptIdDto::AllocationDrift => Self::AllocationDrift,
            QuickPromptIdDto::RebalanceToTarget => Self::RebalanceToTarget,
            QuickPromptIdDto::EventsThisMonth => Self::EventsThisMonth,
            QuickPromptIdDto::DataQuality => Self::DataQuality,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum AssistantLocaleDto {
    Id,
    En,
}

impl From<AssistantLocaleDto> for AssistantLocale {
    fn from(locale: AssistantLocaleDto) -> Self {
        match locale {
            AssistantLocaleDto::Id => Self::Id,
            AssistantLocaleDto::En => Self::En,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum ChatRoleDto {
    User,
    Assistant,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, specta::Type)]
pub struct ChatTurnDto {
    pub role: ChatRoleDto,
    pub text: String,
}

impl From<ChatTurnDto> for ChatTurn {
    fn from(turn: ChatTurnDto) -> Self {
        Self {
            role: match turn.role {
                ChatRoleDto::User => LlmRole::User,
                ChatRoleDto::Assistant => LlmRole::Model,
            },
            text: turn.text,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, specta::Type)]
pub struct AskAssistantInput {
    pub question: String,
    pub quick_prompt: Option<QuickPromptIdDto>,
    pub locale: AssistantLocaleDto,
    pub conversation_history: Option<Vec<ChatTurnDto>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct ToolSourceDto {
    pub tool_name: String,
    pub arguments_summary: String,
    #[specta(type = Option<Number>)]
    pub head_seq: Option<u64>,
}

impl From<ToolCitation> for ToolSourceDto {
    fn from(citation: ToolCitation) -> Self {
        Self {
            tool_name: citation.tool_name,
            arguments_summary: citation.arguments_summary,
            head_seq: citation.head_seq,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct AssistantReplyDto {
    pub answer_markdown: String,
    pub from_cache: bool,
    pub intent: Option<String>,
    pub tool_sources: Vec<ToolSourceDto>,
    pub created_proposal_batch_id: Option<String>,
    pub model: String,
    pub input_tokens: u32,
    pub output_tokens: u32,
    pub latency_ms: u32,
}

impl From<AssistantReply> for AssistantReplyDto {
    fn from(reply: AssistantReply) -> Self {
        Self {
            answer_markdown: reply.answer_markdown,
            from_cache: reply.from_cache,
            intent: reply.intent,
            tool_sources: reply
                .tool_sources
                .into_iter()
                .map(ToolSourceDto::from)
                .collect(),
            created_proposal_batch_id: reply.created_proposal_batch_id.map(|id| id.to_string()),
            model: reply.model,
            input_tokens: reply.input_tokens,
            output_tokens: reply.output_tokens,
            latency_ms: reply.latency_ms,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct ClassifiedAssetCategoryDto {
    pub asset: String,
    pub category: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct CategoryFallbackDto {
    pub classified: Vec<ClassifiedAssetCategoryDto>,
    pub still_other: Vec<String>,
}

fn category_code(category: AssetCategory) -> String {
    category.as_code().to_owned()
}

impl From<CategoryFallbackReport> for CategoryFallbackDto {
    fn from(report: CategoryFallbackReport) -> Self {
        Self {
            classified: report
                .classified
                .into_iter()
                .map(|entry| ClassifiedAssetCategoryDto {
                    asset: entry.asset,
                    category: category_code(entry.category),
                })
                .collect(),
            still_other: report.still_other,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct LlmTelemetryDto {
    pub days: u32,
    #[specta(type = Number)]
    pub total_calls: u64,
    #[specta(type = Number)]
    pub cache_hits: u64,
    pub cache_hit_rate: Option<String>,
    #[specta(type = Number)]
    pub rate_limited_calls: u64,
    #[specta(type = Number)]
    pub error_calls: u64,
    #[specta(type = Number)]
    pub total_input_tokens: u64,
    #[specta(type = Number)]
    pub total_output_tokens: u64,
    pub avg_latency_ms: Option<u32>,
}

impl LlmTelemetryDto {
    pub fn new(days: u32, telemetry: &LlmTelemetry) -> Self {
        Self {
            days,
            total_calls: telemetry.total_calls,
            cache_hits: telemetry.cache_hits,
            cache_hit_rate: telemetry.cache_hit_rate().map(decimal_text),
            rate_limited_calls: telemetry.rate_limited_calls,
            error_calls: telemetry.error_calls,
            total_input_tokens: telemetry.total_input_tokens,
            total_output_tokens: telemetry.total_output_tokens,
            avg_latency_ms: telemetry.avg_latency_ms,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct McpLaunchInfoDto {
    pub executable_path: Option<String>,
}
