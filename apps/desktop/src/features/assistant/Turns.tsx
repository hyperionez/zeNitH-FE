import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { CircleAlert, Database, RotateCcw } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ConversationTurn } from "@/app/conversation";
import { announce } from "@/app/notifications";
import { setAmountsHidden, useAmountsHidden } from "@/app/privacy";
import { Skeleton } from "@/components/Skeleton";
import { Button } from "@/components/ui/button";
import { formatCount } from "@/lib/format";
import type { AssistantReplyDto, QuickPromptIdDto } from "./api";
import { SafeMarkdown } from "./SafeMarkdown";
import { turnErrorView, type TurnErrorAction } from "./turn-errors";

export const quickPromptIds = [
  "portfolio_summary",
  "risk_90d",
  "allocation_drift",
  "rebalance_to_target",
  "events_this_month",
  "data_quality",
] as const satisfies readonly QuickPromptIdDto[];

const toolNames = new Set([
  "get_summary",
  "get_positions",
  "get_risk_report",
  "get_events",
  "simulate_rebalance",
  "propose_events",
] as const);

type ToolName = typeof toolNames extends Set<infer Name> ? Name : never;

function isToolName(value: string): value is ToolName {
  return toolNames.has(value as ToolName);
}

function isQuickPrompt(value: string | null): value is QuickPromptIdDto {
  return quickPromptIds.some((id) => id === value);
}

export const slowAfter = 10_000;

function formatTime(at: number, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    hour: "2-digit",
    minute: "2-digit",
  }).format(at);
}

function formatSeconds(milliseconds: number, locale: string) {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(
    milliseconds / 1000,
  );
}

export function answerHeadingId(prefix: string, turnId: number) {
  return `${prefix}-answer-${String(turnId)}`;
}

function OwnerMessage({ question }: { question: string }) {
  const { t } = useTranslation();
  return (
    <div className="assistant-owner">
      <p className="assistant-speaker">{t("assistant.you")}</p>
      <p className="whitespace-pre-wrap">{question}</p>
    </div>
  );
}

function Pending() {
  const { t } = useTranslation();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSlow(true);
    }, slowAfter);
    return () => {
      window.clearTimeout(timer);
    };
  }, []);
  return (
    <div aria-busy="true" className="flex flex-col gap-2">
      <p className="assistant-speaker">{t("assistant.assistantLabel")}</p>
      <Skeleton className="w-11/12" />
      <Skeleton className="w-10/12" />
      <Skeleton className="w-7/12" />
      <p className="text-muted-foreground">
        {t(slow ? "assistant.slow" : "assistant.thinking")}
      </p>
    </div>
  );
}

function Sources({ reply }: { reply: AssistantReplyDto }) {
  const { t } = useTranslation();
  if (reply.tool_sources.length === 0) {
    return (
      <p className="flex items-center gap-1">
        <Database aria-hidden="true" className="size-3.5 shrink-0" />
        {t("assistant.noSources")}
      </p>
    );
  }
  const names = Array.from(
    new Set(
      reply.tool_sources.map((source) =>
        t(
          isToolName(source.tool_name)
            ? `assistant.tools.${source.tool_name}`
            : "assistant.tools.unknown",
        ),
      ),
    ),
  );
  const heads = reply.tool_sources.flatMap((source) =>
    source.head_seq === null ? [] : [source.head_seq],
  );
  const head = heads.length === 0 ? null : Math.max(...heads);
  return (
    <p className="flex flex-wrap items-center gap-1">
      <Database aria-hidden="true" className="size-3.5 shrink-0" />
      <span>{`${t("assistant.sources")} ${names.join(" · ")}`}</span>
      {head === null ? null : (
        <>
          <span aria-hidden="true">—</span>
          <Link
            to="/events/$seq"
            params={{ seq: head }}
            className="text-link underline underline-offset-4"
          >
            {t("assistant.throughEvent", { n: head })}
          </Link>
        </>
      )}
    </p>
  );
}

function Details({ reply }: { reply: AssistantReplyDto }) {
  const { t, i18n } = useTranslation();
  const hidden = useAmountsHidden();
  return (
    <details className="text-muted-foreground">
      <summary className="cursor-pointer">{t("assistant.details")}</summary>
      <ul className="mt-1 flex flex-col gap-0.5 ps-4">
        <li>{t("assistant.detailModel", { model: reply.model })}</li>
        <li>
          {t("assistant.detailTokens", {
            input: formatCount(reply.input_tokens),
            output: formatCount(reply.output_tokens),
          })}
        </li>
        <li>
          {t("assistant.detailLatency", {
            seconds: formatSeconds(reply.latency_ms, i18n.language),
          })}
        </li>
        {isQuickPrompt(reply.intent) ? (
          <li>
            {t("assistant.detailIntent", {
              intent: t(`assistant.quick.${reply.intent}`),
            })}
          </li>
        ) : null}
        {reply.tool_sources.map((source, index) => (
          <li key={`${source.tool_name}-${String(index)}`}>
            {t(
              isToolName(source.tool_name)
                ? `assistant.tools.${source.tool_name}`
                : "assistant.tools.unknown",
            )}
            :{" "}
            {hidden ? (
              <span className="italic">{t("privacy.hidden")}</span>
            ) : (
              <code className="break-all">{source.arguments_summary}</code>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

function Answer({
  turn,
  reply,
  number,
  headingId,
}: {
  turn: ConversationTurn;
  reply: AssistantReplyDto;
  number: number;
  headingId: string;
}) {
  const { t, i18n } = useTranslation();
  const hidden = useAmountsHidden();
  const at = turn.settledAt ?? turn.askedAt;
  return (
    <article aria-labelledby={headingId} className="assistant-answer">
      <h3 id={headingId} tabIndex={-1} className="sr-only">
        {t("assistant.answerHeading", { n: number })}
      </h3>
      <p className="assistant-speaker flex items-center justify-between gap-2">
        {t("assistant.assistantLabel")}
        <time dateTime={new Date(at).toISOString()}>
          {formatTime(at, i18n.language)}
        </time>
      </p>
      {hidden ? (
        <div className="flex flex-col items-start gap-2">
          <p className="text-muted-foreground italic">
            {t("assistant.hiddenAnswer")}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setAmountsHidden(false);
            }}
          >
            {t("privacy.showAmounts")}
          </Button>
        </div>
      ) : (
        <SafeMarkdown text={reply.answer_markdown} />
      )}
      <div className="flex flex-col gap-1 text-[13px] text-muted-foreground">
        {reply.from_cache ? (
          <p className="flex items-center gap-1">
            <RotateCcw aria-hidden="true" className="size-3.5 shrink-0" />
            {t("assistant.fromCache")}
          </p>
        ) : null}
        <Sources reply={reply} />
        <Details reply={reply} />
      </div>
      {reply.created_proposal_batch_id === null ? null : (
        <div className="assistant-callout">
          <p>{t("assistant.proposalCreated")}</p>
          <Link
            to="/proposals/$batchId"
            params={{ batchId: reply.created_proposal_batch_id }}
            className="text-link underline underline-offset-4"
          >
            {t("assistant.reviewProposal")}
          </Link>
        </div>
      )}
    </article>
  );
}

function RetryButton({
  afterSeconds,
  onRetry,
}: {
  afterSeconds: number;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  const [left, setLeft] = useState(afterSeconds);
  useEffect(() => {
    if (afterSeconds <= 0) {
      return;
    }
    const until = Date.now() + afterSeconds * 1000;
    const timer = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setLeft(remaining);
      if (remaining === 0) {
        window.clearInterval(timer);
      }
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [afterSeconds]);
  useEffect(() => {
    if (afterSeconds > 0 && left === 0) {
      announce(t("assistant.retryReady"));
    }
  }, [afterSeconds, left, t]);
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={left > 0}
      onClick={onRetry}
    >
      {left > 0
        ? t("assistant.retryIn", { seconds: left })
        : t("assistant.retry")}
    </Button>
  );
}

function ErrorAction({
  action,
  onRetry,
}: {
  action: TurnErrorAction;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  if (action.kind === "retry") {
    return <RetryButton afterSeconds={action.afterSeconds} onRetry={onRetry} />;
  }
  if (action.kind === "summary") {
    return (
      <Link to="/summary" className="text-link underline underline-offset-4">
        {t("assistant.errors.tamperedLink")}
      </Link>
    );
  }
  return (
    <Link
      to="/settings"
      search={{ section: action.section }}
      className="text-link underline underline-offset-4"
    >
      {t(action.label)}
    </Link>
  );
}

function TurnError({
  error,
  latest,
  onRetry,
}: {
  error: unknown;
  latest: boolean;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  const view = turnErrorView(error);
  return (
    <div role={latest ? "alert" : undefined} className="assistant-error">
      <p className="flex items-center gap-1 font-medium">
        <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
        {t(view.title)}
      </p>
      <p>{t(view.body, { seconds: view.seconds ?? 0 })}</p>
      <div className="flex flex-wrap items-center gap-3">
        {view.actions.map((action, index) => (
          <ErrorAction
            key={`${action.kind}-${String(index)}`}
            action={action}
            onRetry={onRetry}
          />
        ))}
      </div>
    </div>
  );
}

export function Turn({
  turn,
  number,
  latest,
  headingPrefix,
  onRetry,
}: {
  turn: ConversationTurn;
  number: number;
  latest: boolean;
  headingPrefix: string;
  onRetry: (turn: ConversationTurn) => void;
}) {
  return (
    <li className="flex flex-col gap-3">
      <OwnerMessage question={turn.question} />
      {!turn.settled ? (
        <Pending />
      ) : turn.reply === null ? (
        <TurnError
          error={turn.error}
          latest={latest}
          onRetry={() => {
            onRetry(turn);
          }}
        />
      ) : (
        <Answer
          turn={turn}
          reply={turn.reply}
          number={number}
          headingId={answerHeadingId(headingPrefix, turn.id)}
        />
      )}
    </li>
  );
}
