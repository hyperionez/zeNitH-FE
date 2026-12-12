import { useEffect, useId, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { ArrowDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  clearConversation,
  useConversation,
  type ConversationTurn,
} from "@/app/conversation";
import type { AiSettingsDto } from "@/app/types";
import { AssistantSetupCard } from "@/components/AssistantSetupCard";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { PrivacyGuard } from "@/components/PrivacyGuard";
import { Skeleton } from "@/components/Skeleton";
import { QueryState } from "@/components/StateCards";
import { Button } from "@/components/ui/button";
import { formatPercent } from "@/lib/format";
import { aiSettingsQueryOptions, llmTelemetryQueryOptions } from "./api";
import { useAsk } from "./ask";
import { Composer } from "./Composer";
import { answerHeadingId, quickPromptIds, Turn } from "./Turns";
import { turnErrorView } from "./turn-errors";

const assistantRoute = getRouteApi("/assistant");

const nearBottom = 80;

function isNearBottom(container: HTMLElement) {
  return (
    container.scrollTop + container.clientHeight >=
    container.scrollHeight - nearBottom
  );
}

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function PageSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <Skeleton className="w-64" />
      <div className="grid gap-2 sm:grid-cols-3">
        {quickPromptIds.map((id) => (
          <Skeleton key={id} className="h-9" />
        ))}
      </div>
      <Skeleton className="h-20" />
    </div>
  );
}

function StatusLine({ settings }: { settings: AiSettingsDto }) {
  const { t } = useTranslation();
  return (
    <div className="assistant-status text-sm">
      <p className="flex flex-wrap items-center gap-2">
        <span aria-hidden="true" className="assistant-status-dot" />
        {t(
          `assistant.statusLine.${settings.database_class}_${settings.billing_tier}`,
        )}
        <Link
          to="/settings"
          search={{ section: "ai" }}
          className="text-link underline underline-offset-4"
        >
          {t("assistant.settingsLink")}
        </Link>
      </p>
      {settings.database_class === "demo" &&
      settings.billing_tier === "free" ? (
        <p className="text-muted-foreground">{t("assistant.freeNotice")}</p>
      ) : null}
    </div>
  );
}

function QuickPrompts({
  disabled,
  onAsk,
}: {
  disabled: boolean;
  onAsk: (question: string, id: (typeof quickPromptIds)[number]) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-2">
      <h2 id={`${id}-title`} className="text-sm font-medium">
        {t("assistant.quickTitle")}
      </h2>
      <ul className="assistant-quick">
        {quickPromptIds.map((prompt) => (
          <li key={prompt}>
            <Button
              type="button"
              variant="outline"
              disabled={disabled}
              className="h-auto min-h-9 w-full justify-start py-1.5 text-start whitespace-normal"
              onClick={() => {
                onAsk(t(`assistant.quick.${prompt}`), prompt);
              }}
            >
              {t(`assistant.quick.${prompt}`)}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function UsageSummary() {
  const { t } = useTranslation();
  const usage = useQuery(llmTelemetryQueryOptions(7)).data;
  if (usage === undefined || usage.total_calls === 0) {
    return null;
  }
  return (
    <p className="text-sm text-muted-foreground">
      {usage.cache_hit_rate === null
        ? t("assistant.usageNoRate", { count: usage.total_calls })
        : t("assistant.usage", {
            count: usage.total_calls,
            rate: formatPercent(usage.cache_hit_rate),
          })}{" "}
      <Link
        to="/settings"
        search={{ section: "ai" }}
        className="text-link underline underline-offset-4"
      >
        {t("assistant.usageLink")}
      </Link>
    </p>
  );
}

function Conversation({
  turns,
  headingPrefix,
  onRetry,
}: {
  turns: readonly ConversationTurn[];
  headingPrefix: string;
  onRetry: (turn: ConversationTurn) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const latestSettled = turns.filter((turn) => turn.settled).at(-1)?.id;
  const numbers = new Map(
    turns
      .filter((turn) => turn.reply !== null)
      .map((turn, index) => [turn.id, index + 1]),
  );
  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-4">
      <h2 id={`${id}-title`} className="sr-only">
        {t("assistant.logLabel")}
      </h2>
      <ol className="flex flex-col gap-6">
        {turns.map((turn) => (
          <Turn
            key={turn.id}
            turn={turn}
            number={numbers.get(turn.id) ?? 0}
            latest={turn.id === latestSettled}
            headingPrefix={headingPrefix}
            onRetry={onRetry}
          />
        ))}
      </ol>
    </section>
  );
}

function ReadyAssistant({ settings }: { settings: AiSettingsDto }) {
  const { t } = useTranslation();
  const headingPrefix = useId();
  const { ask: prefill } = assistantRoute.useSearch();
  const turns = useConversation();
  const { ask, retry } = useAsk();
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const clearRef = useRef<HTMLDialogElement>(null);
  const layoutRef = useRef<HTMLDivElement>(null);
  const followUp = useRef(false);
  const atBottom = useRef(true);
  const seen = useRef<number | null>(null);
  const [unseen, setUnseen] = useState<number | null>(null);
  const busy = turns.some((turn) => !turn.settled);
  const last = turns.at(-1);
  const halted =
    last?.settled === true &&
    last.reply === null &&
    turnErrorView(last.error).halts;

  useEffect(() => {
    const container = layoutRef.current?.closest("main");
    if (container === null || container === undefined) {
      return;
    }
    const track = () => {
      atBottom.current = isNearBottom(container);
      if (atBottom.current) {
        setUnseen(null);
      }
    };
    container.addEventListener("scroll", track, { passive: true });
    return () => {
      container.removeEventListener("scroll", track);
    };
  }, []);

  useEffect(() => {
    const answered = turns.filter((turn) => turn.reply !== null).at(-1);
    if (answered === undefined || answered.id === seen.current) {
      return;
    }
    seen.current = answered.id;
    if (followUp.current) {
      followUp.current = false;
      composerRef.current?.focus();
    }
    const heading = document.getElementById(
      answerHeadingId(headingPrefix, answered.id),
    );
    const article = heading?.closest("article");
    if (article === null || article === undefined) {
      return;
    }
    if (atBottom.current) {
      article.scrollIntoView({
        block: "start",
        behavior: prefersReducedMotion() ? "instant" : "smooth",
      });
    } else {
      setUnseen(answered.id);
    }
  }, [turns, headingPrefix]);

  return (
    <div ref={layoutRef} className="assistant-layout">
      <StatusLine settings={settings} />
      <div className="assistant-main">
        {turns.length === 0 ? (
          <div className="flex flex-col gap-1">
            <h2 className="text-base font-medium">
              {t("assistant.greetingTitle")}
            </h2>
            <p className="text-muted-foreground">
              {t("assistant.greetingBody")}
            </p>
          </div>
        ) : (
          <Conversation
            turns={turns}
            headingPrefix={headingPrefix}
            onRetry={retry}
          />
        )}
      </div>
      <aside className="assistant-side">
        <QuickPrompts
          disabled={busy || halted}
          onAsk={(question, prompt) => {
            followUp.current = true;
            ask(question, prompt);
          }}
        />
        <UsageSummary />
      </aside>
      <Composer
        ref={composerRef}
        busy={busy}
        halted={halted}
        initialText={
          prefill === undefined ? "" : t(`assistant.prefill.${prefill}`)
        }
        onAsk={(question) => {
          ask(question, null);
        }}
        onNewConversation={() => {
          if (turns.length <= 1) {
            clearConversation();
            return;
          }
          clearRef.current?.showModal();
        }}
      />
      {unseen === null ? null : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="assistant-latest"
          onClick={() => {
            const heading = document.getElementById(
              answerHeadingId(headingPrefix, unseen),
            );
            heading?.focus();
            setUnseen(null);
          }}
        >
          <ArrowDown aria-hidden="true" />
          {t("assistant.latest")}
        </Button>
      )}
      <ConfirmDialog
        ref={clearRef}
        title={t("assistant.clearTitle")}
        body={t("assistant.clearBody")}
        confirmLabel={t("assistant.clearConfirm")}
        busy={false}
        onConfirm={clearConversation}
      />
    </div>
  );
}

function BlockedAssistant() {
  const { t } = useTranslation();
  useEffect(() => {
    clearConversation();
  }, []);
  return (
    <div className="flex flex-col gap-3">
      <PrivacyGuard />
      <p className="text-sm text-muted-foreground">{t("guard.cacheNote")}</p>
    </div>
  );
}

function SetupNeeded({ settings }: { settings: AiSettingsDto }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-2">
      <AssistantSetupCard />
      {settings.database_class === "real" ? (
        <p className="text-sm text-muted-foreground">
          {t("assistant.realNeedsPaid")}
        </p>
      ) : null}
    </div>
  );
}

export function AssistantPage() {
  const settings = useQuery(aiSettingsQueryOptions);
  return (
    <QueryState
      data={settings.data}
      isPending={settings.isPending}
      error={settings.error}
      failureReason={settings.failureReason}
      failureCount={settings.failureCount}
      skeleton={<PageSkeleton />}
    >
      {(data) =>
        !data.has_api_key ? (
          <SetupNeeded settings={data} />
        ) : !data.allowed_on_active_db ? (
          <BlockedAssistant />
        ) : (
          <ReadyAssistant settings={data} />
        )
      }
    </QueryState>
  );
}
