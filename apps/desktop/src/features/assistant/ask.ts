import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  clearConversation,
  conversationTurns,
  removeTurn,
  settleTurn,
  startTurn,
  type ConversationTurn,
} from "@/app/conversation";
import { errorKind } from "@/app/errors";
import { announce } from "@/app/notifications";
import { askAssistant, type ChatTurnDto, type QuickPromptIdDto } from "./api";
import { turnErrorView } from "./turn-errors";

export const historyTurns = 6;

function history(): ChatTurnDto[] {
  return conversationTurns()
    .filter((turn) => turn.reply !== null)
    .slice(-historyTurns)
    .flatMap((turn) => [
      { role: "user" as const, text: turn.question },
      { role: "assistant" as const, text: turn.reply?.answer_markdown ?? "" },
    ]);
}

function isOpen(id: number) {
  return conversationTurns().some((turn) => turn.id === id);
}

export function useAsk() {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();

  function ask(question: string, quickPrompt: QuickPromptIdDto | null) {
    const conversationHistory = history();
    const id = startTurn(question, quickPrompt);
    askAssistant({
      question,
      quick_prompt: quickPrompt,
      locale: i18n.resolvedLanguage === "en" ? "en" : "id",
      conversation_history: conversationHistory,
    }).then(
      (reply) => {
        void queryClient.invalidateQueries({ queryKey: ["llm-telemetry"] });
        if (reply.created_proposal_batch_id !== null) {
          void queryClient.invalidateQueries({ queryKey: ["proposals"] });
        }
        if (!isOpen(id)) {
          return;
        }
        settleTurn(id, { reply });
        announce(t("assistant.ready"));
      },
      (error: unknown) => {
        if (errorKind(error) === "privacy_blocked") {
          clearConversation();
          void queryClient.invalidateQueries({ queryKey: ["ai-settings"] });
          return;
        }
        void queryClient.invalidateQueries({ queryKey: ["llm-telemetry"] });
        if (!isOpen(id)) {
          return;
        }
        settleTurn(id, { error });
        announce(t(turnErrorView(error).title), true);
      },
    );
  }

  function retry(turn: ConversationTurn) {
    removeTurn(turn.id);
    ask(turn.question, turn.quickPrompt);
  }

  return { ask, retry };
}
