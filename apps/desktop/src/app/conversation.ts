import { useSyncExternalStore } from "react";
import type { AssistantReplyDto, QuickPromptIdDto } from "./api";

export const maxTurns = 50;

export interface ConversationTurn {
  id: number;
  question: string;
  quickPrompt: QuickPromptIdDto | null;
  askedAt: number;
  settledAt: number | null;
  reply: AssistantReplyDto | null;
  error: unknown;
  settled: boolean;
}

const listeners = new Set<() => void>();
let turns: readonly ConversationTurn[] = [];
let nextId = 0;

function update(next: readonly ConversationTurn[]) {
  turns = next;
  listeners.forEach((listener) => {
    listener();
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useConversation() {
  return useSyncExternalStore(subscribe, () => turns);
}

export function conversationTurns() {
  return turns;
}

export function startTurn(
  question: string,
  quickPrompt: QuickPromptIdDto | null,
) {
  nextId += 1;
  const id = nextId;
  update(
    [
      ...turns,
      {
        id,
        question,
        quickPrompt,
        askedAt: Date.now(),
        settledAt: null,
        reply: null,
        error: null,
        settled: false,
      },
    ].slice(-maxTurns),
  );
  return id;
}

export function settleTurn(
  id: number,
  outcome: { reply: AssistantReplyDto } | { error: unknown },
) {
  update(
    turns.map((turn) =>
      turn.id === id
        ? {
            ...turn,
            settled: true,
            settledAt: Date.now(),
            reply: "reply" in outcome ? outcome.reply : null,
            error: "error" in outcome ? outcome.error : null,
          }
        : turn,
    ),
  );
}

export function removeTurn(id: number) {
  update(turns.filter((turn) => turn.id !== id));
}

export function clearConversation() {
  update([]);
}
