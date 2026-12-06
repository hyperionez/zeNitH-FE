import { commands } from "@/bindings";
import type { AskAssistantInput_Deserialize } from "@/bindings";

export type {
  AssistantReplyDto,
  ChatTurnDto,
  QuickPromptIdDto,
} from "@/app/api";

export { aiSettingsQueryOptions, llmTelemetryQueryOptions } from "@/app/api";

export function askAssistant(input: AskAssistantInput_Deserialize) {
  return commands.askAssistant(input);
}
