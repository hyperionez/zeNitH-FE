import type { ParseKeys } from "i18next";
import { errorKind, errorMessageKey } from "@/app/errors";

export type TurnErrorAction =
  | { kind: "retry"; afterSeconds: number }
  | { kind: "settings"; section: "ai" | "mcp"; label: ParseKeys }
  | { kind: "summary" };

export interface TurnErrorView {
  title: ParseKeys;
  body: ParseKeys;
  seconds: number | null;
  actions: TurnErrorAction[];
  halts: boolean;
}

function retryAfter(error: unknown) {
  if (typeof error !== "object" || error === null) {
    return null;
  }
  const value: unknown = (error as { retry_after_seconds?: unknown })
    .retry_after_seconds;
  return typeof value === "number" && value > 0 ? Math.ceil(value) : null;
}

const settingsLink = {
  kind: "settings",
  section: "ai",
  label: "assistant.settingsLink",
} as const;

export function turnErrorView(error: unknown): TurnErrorView {
  const kind = errorKind(error);
  const plain = { seconds: null, halts: false };
  switch (kind) {
    case "llm_rate_limited": {
      const seconds = retryAfter(error);
      return {
        title: "assistant.errors.rateTitle",
        body:
          seconds === null
            ? "assistant.errors.rateBodySoon"
            : "assistant.errors.rateBody",
        seconds,
        actions: [{ kind: "retry", afterSeconds: seconds ?? 0 }],
        halts: false,
      };
    }
    case "llm_quota_exhausted":
      return {
        ...plain,
        title: "assistant.errors.quotaTitle",
        body: "assistant.errors.quotaBody",
        actions: [
          {
            kind: "settings",
            section: "ai",
            label: "assistant.errors.quotaPaid",
          },
          {
            kind: "settings",
            section: "mcp",
            label: "assistant.errors.quotaMcp",
          },
        ],
      };
    case "ai_not_configured":
      return {
        ...plain,
        title: "assistantSetup.title",
        body: "assistantSetup.body",
        actions: [settingsLink],
      };
    case "llm_auth":
      return {
        ...plain,
        title: "assistant.errors.authTitle",
        body: "assistant.errors.authBody",
        actions: [settingsLink],
      };
    case "tampered":
      return {
        title: "assistant.errors.tamperedTitle",
        body: errorMessageKey(error),
        seconds: null,
        actions: [{ kind: "summary" }],
        halts: true,
      };
    case "db_unavailable":
      return {
        ...plain,
        title: "assistant.errors.dbTitle",
        body: errorMessageKey(error),
        actions: [{ kind: "retry", afterSeconds: 0 }],
      };
    case "llm_unavailable":
      return {
        ...plain,
        title: "assistant.errors.unavailableTitle",
        body: "assistant.errors.unavailableBody",
        actions: [{ kind: "retry", afterSeconds: 0 }],
      };
    default:
      return {
        ...plain,
        title: "assistant.errors.unavailableTitle",
        body: errorMessageKey(error),
        actions: [{ kind: "retry", afterSeconds: 0 }],
      };
  }
}
