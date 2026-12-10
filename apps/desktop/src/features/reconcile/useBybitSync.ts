import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  errorKind,
  errorMessageKey,
  exchangeReasonKey,
  retryAfterSeconds,
} from "@/app/errors";
import { announce, notify } from "@/app/notifications";
import {
  exchangeStatusQueryOptions,
  invalidateReconciliation,
  runBybitSync,
  type SyncProgressDto,
} from "./api";
import type { SyncRange } from "./sync-range";

export const recoveryPollInterval = 2000;
export const bybitSyncMutationKey = ["bybit-sync"] as const;

interface SyncSession {
  live: { progress: SyncProgressDto | null } | null;
  retryAt: number | null;
}

const listeners = new Set<() => void>();
let session: SyncSession = { live: null, retryAt: null };

function update(next: Partial<SyncSession>) {
  session = { ...session, ...next };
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

export function resetSyncSession() {
  update({ live: null, retryAt: null });
}

export function cleanProgress(progress: unknown): SyncProgressDto | null {
  if (typeof progress !== "object" || progress === null) {
    return null;
  }
  const {
    stream,
    slice_index: index,
    slice_total: total,
  } = progress as Partial<Record<keyof SyncProgressDto, unknown>>;
  if (
    typeof stream !== "string" ||
    typeof index !== "number" ||
    typeof total !== "number" ||
    !Number.isSafeInteger(index) ||
    !Number.isSafeInteger(total) ||
    index < 1 ||
    total < 1 ||
    index > total
  ) {
    return null;
  }
  return {
    stream: stream as SyncProgressDto["stream"],
    slice_index: index,
    slice_total: total,
  };
}

export function useSecondsUntil(deadline: number | null) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (deadline === null) {
      return;
    }
    const tick = () => {
      const current = Date.now();
      setNow(current);
      if (current >= deadline) {
        window.clearInterval(timer);
        if (session.retryAt === deadline) {
          update({ retryAt: null });
        }
      }
    };
    const timer = window.setInterval(tick, 1000);
    const first = window.setTimeout(tick, 0);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [deadline]);

  if (deadline === null || now >= deadline) {
    return null;
  }
  return Math.ceil((deadline - now) / 1000);
}

export function useBybitSync() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { live, retryAt } = useSyncExternalStore(subscribe, () => session);
  const status = useQuery({
    ...exchangeStatusQueryOptions,
    refetchInterval: (query) =>
      live === null &&
      query.state.data?.demo_blocked !== true &&
      query.state.data?.sync_in_progress === true
        ? recoveryPollInterval
        : false,
  });
  const demo = status.data?.demo_blocked === true;
  const recovering =
    !demo && live === null && status.data?.sync_in_progress === true;
  const wasRecovering = useRef(false);

  useEffect(() => {
    if (wasRecovering.current && !recovering) {
      void invalidateReconciliation(queryClient);
    }
    wasRecovering.current = recovering;
  }, [recovering, queryClient]);

  const sync = useMutation({
    mutationKey: bybitSyncMutationKey,
    mutationFn: (range: SyncRange) => {
      update({ live: { progress: null }, retryAt: null });
      return runBybitSync(range.from, range.to, (message) => {
        const progress = cleanProgress(message);
        if (progress !== null && session.live !== null) {
          update({ live: { progress } });
        }
      });
    },
    onSuccess: (report) => {
      notify({
        tone: "success",
        title: t("reconcile.sync.done", {
          inserted: report.fills_inserted,
          skipped: report.fills_skipped_duplicate,
        }),
      });
      if (report.key_expires_soon) {
        notify({
          tone: "info",
          title: t("reconcile.sync.keyExpiresSoon"),
        });
      }
    },
    onError: (error) => {
      const kind = errorKind(error);
      if (kind === "sync_in_progress") {
        return;
      }
      const seconds =
        kind === "exchange_rate_limited" ? retryAfterSeconds(error) : null;
      if (seconds !== null) {
        update({ retryAt: Date.now() + seconds * 1000 });
      }
      const reason = exchangeReasonKey(error);
      notify({
        tone: "error",
        title: t("reconcile.sync.failed"),
        description: [
          seconds === null
            ? t(errorMessageKey(error))
            : t("errors.exchangeRateLimitedIn", { seconds }),
          reason === null ? null : t(reason),
          t("reconcile.sync.partialKept"),
        ]
          .filter((sentence) => sentence !== null)
          .join(" "),
      });
    },
    onSettled: () => {
      update({ live: null });
      return invalidateReconciliation(queryClient);
    },
  });

  const running =
    !demo && (live !== null || status.data?.sync_in_progress === true);
  const recoveredProgress = demo
    ? null
    : cleanProgress(status.data?.sync_progress);

  return {
    status,
    running,
    progress: demo ? null : live === null ? recoveredProgress : live.progress,
    retryAt,
    start: (range: SyncRange) => {
      if (demo || running || session.live !== null) {
        return;
      }
      announce(t("reconcile.sync.started"));
      sync.mutate(range);
    },
  };
}
