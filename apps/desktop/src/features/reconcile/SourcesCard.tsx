import { useId } from "react";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import type { ExchangeStatusDto } from "@/app/types";
import { Button } from "@/components/ui/button";
import { formatDate, formatDateTime } from "@/lib/format";
import type {
  AccountScopeDto,
  ExchangeCursorDto,
  SyncProgressDto,
  SyncStreamDto,
} from "./api";
import { useSecondsUntil } from "./useBybitSync";

const streamKeys = {
  spot_executions: "reconcile.sync.streams.spot_executions",
  uta_tx_log: "reconcile.sync.streams.uta_tx_log",
  deposits: "reconcile.sync.streams.deposits",
  internal_deposits: "reconcile.sync.streams.internal_deposits",
  withdrawals: "reconcile.sync.streams.withdrawals",
  convert: "reconcile.sync.streams.convert",
  wallet_balances: "reconcile.sync.streams.wallet_balances",
} as const satisfies Partial<Record<SyncStreamDto, string>>;

export function streamLabelKey(stream: string) {
  return Object.hasOwn(streamKeys, stream)
    ? streamKeys[stream as keyof typeof streamKeys]
    : "reconcile.sync.streams.unknown";
}

interface CoverageLine {
  key: string;
  exchange: ExchangeCursorDto["exchange"];
  channel: ExchangeCursorDto["channel"];
  from: string;
  to: string;
}

function coverageLines(cursors: ExchangeCursorDto[]) {
  const lines = new Map<string, CoverageLine>();
  for (const cursor of cursors) {
    const key = `${cursor.exchange}:${cursor.channel}`;
    const line = lines.get(key);
    if (line === undefined) {
      lines.set(key, {
        key,
        exchange: cursor.exchange,
        channel: cursor.channel,
        from: cursor.synced_from,
        to: cursor.synced_to,
      });
      continue;
    }
    if (Date.parse(cursor.synced_from) < Date.parse(line.from)) {
      line.from = cursor.synced_from;
    }
    if (Date.parse(cursor.synced_to) > Date.parse(line.to)) {
      line.to = cursor.synced_to;
    }
  }
  return [...lines.values()];
}

export function SyncProgress({
  progress,
}: {
  progress: SyncProgressDto | null;
}) {
  const { t } = useTranslation();
  const labelId = useId();
  return (
    <div className="sync-progress flex flex-col gap-1.5">
      <span id={labelId} className="font-medium">
        {t("reconcile.sync.progressLabel")}
      </span>
      {progress === null ? (
        <>
          <progress aria-labelledby={labelId} className="spinner-bar" />
          <span className="text-muted-foreground">
            {t("reconcile.sync.preparing")}
          </span>
        </>
      ) : (
        <>
          <progress
            aria-labelledby={labelId}
            value={progress.slice_index}
            max={progress.slice_total}
            className="spinner-bar"
          />
          <span className="text-muted-foreground tabular-nums">
            {t("reconcile.sync.slice", {
              index: progress.slice_index,
              total: progress.slice_total,
              stream: t(streamLabelKey(progress.stream)),
            })}
          </span>
        </>
      )}
    </div>
  );
}

function SyncAction({
  status,
  running,
  retryAt,
  onSync,
}: {
  status: ExchangeStatusDto;
  running: boolean;
  retryAt: number | null;
  onSync: () => void;
}) {
  const { t } = useTranslation();
  const seconds = useSecondsUntil(retryAt);
  if (status.demo_blocked) {
    return (
      <p className="text-muted-foreground">{t("reconcile.sources.demoNote")}</p>
    );
  }
  if (!status.bybit_configured && !running) {
    return (
      <Link
        to="/settings"
        search={{ section: "exchange" }}
        className="text-link underline underline-offset-4"
      >
        {t("reconcile.sources.connectLink")}
      </Link>
    );
  }
  return (
    <Button
      type="button"
      disabled={running || seconds !== null}
      onClick={onSync}
      className="sources-button"
    >
      {running
        ? t("reconcile.sources.syncing")
        : seconds === null
          ? t("reconcile.sources.sync")
          : t("reconcile.sources.retryIn", { seconds })}
    </Button>
  );
}

export function SourcesCard({
  status,
  walletAccounts,
  running,
  progress,
  retryAt,
  onSync,
  onImport,
}: {
  status: ExchangeStatusDto;
  walletAccounts: AccountScopeDto[];
  running: boolean;
  progress: SyncProgressDto | null;
  retryAt: number | null;
  onSync: () => void;
  onImport: () => void;
}) {
  const { t } = useTranslation();
  const titleId = useId();
  const lines = coverageLines(status.cursors);
  const onlyAccount =
    walletAccounts.length === 1 ? walletAccounts[0] : undefined;
  const snapshotKey =
    onlyAccount === "unified"
      ? "reconcile.sources.snapshotUnified"
      : onlyAccount === "fund"
        ? "reconcile.sources.snapshotFund"
        : "reconcile.sources.snapshot";
  return (
    <article
      aria-labelledby={titleId}
      className="flex flex-col gap-4 rounded-xl bg-card p-4 text-sm text-card-foreground ring-1 ring-foreground/10"
    >
      <h2 id={titleId} className="text-base font-medium text-balance">
        {t("reconcile.sources.title")}
      </h2>
      <ul className="flex flex-col gap-1">
        {lines.length === 0 ? (
          <li className="text-muted-foreground">
            {t("reconcile.sources.noCoverage")}
          </li>
        ) : (
          lines.map((line) => (
            <li key={line.key}>
              {t("reconcile.sources.coverageLine", {
                exchange: t(`reconcile.exchanges.${line.exchange}`),
                channel: t(`reconcile.channels.${line.channel}`),
                from: formatDate(line.from),
                to: formatDate(line.to),
              })}
            </li>
          ))
        )}
        <li>
          {status.wallet_snapshot_at === null
            ? t("reconcile.sources.noSnapshot")
            : t(snapshotKey, {
                time: formatDateTime(status.wallet_snapshot_at),
              })}
        </li>
      </ul>
      <div className="sources-actions">
        <SyncAction
          status={status}
          running={running}
          retryAt={retryAt}
          onSync={onSync}
        />
        <Button
          type="button"
          variant="outline"
          onClick={onImport}
          className="sources-button"
        >
          {t("reconcile.sources.import")}
        </Button>
      </div>
      {running && !status.demo_blocked ? (
        <SyncProgress progress={progress} />
      ) : null}
    </article>
  );
}
