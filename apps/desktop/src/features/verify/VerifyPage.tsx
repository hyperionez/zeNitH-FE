import { useId, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  Anchor,
  CircleAlert,
  Clock3,
  CircleCheck,
  CircleX,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { errorKind, errorMessageKey } from "@/app/errors";
import { notify } from "@/app/notifications";
import { KpiSkeleton, TableSkeleton } from "@/components/Skeleton";
import { ErrorCard, QueryState } from "@/components/StateCards";
import { TableRegion } from "@/components/TableRegion";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatCount, formatDateTime } from "@/lib/format";
import { AnchorAlarmBanner } from "./AnchorAlarm";
import {
  anchorBatchesQueryOptions,
  useAnchorStatus,
  type AnchorBatchDto,
  type AnchorBatchStatus,
  type AnchorStatusDto,
} from "@/app/api";
import { EventAnchorState, ExplorerLink } from "@/components/EventProof";
import { useRunAnchorNow } from "./api";

const linkClass = "text-link underline underline-offset-4";

const statusIdentities = {
  pending: { icon: Clock3, className: "text-caution" },
  submitted: { icon: Clock3, className: "text-caution" },
  confirmed: { icon: CircleCheck, className: "text-gain" },
  failed: { icon: CircleX, className: "text-destructive" },
} as const satisfies Record<AnchorBatchStatus, unknown>;

function BatchStatus({ status }: { status: AnchorBatchStatus }) {
  const { t } = useTranslation();
  const { icon: Icon, className } = statusIdentities[status];
  return (
    <span className="inline-flex items-center gap-1 font-medium whitespace-nowrap">
      <Icon aria-hidden="true" className={`size-4 shrink-0 ${className}`} />
      {t(`verify.batches.status.${status}`)}
    </span>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="zenith-card flex flex-col gap-1 p-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-lg font-medium tabular-nums">{children}</dd>
    </div>
  );
}

function NextAnchor({ status }: { status: AnchorStatusDto }) {
  const { t } = useTranslation();
  if (status.settings === null) {
    return <>—</>;
  }
  if (status.unanchored_events === 0) {
    return <>{t("verify.summary.upToDate")}</>;
  }
  if (status.due !== null) {
    return <>{t("verify.summary.dueNow")}</>;
  }
  return status.next_due_at === null ? (
    <>—</>
  ) : (
    <>{formatDateTime(status.next_due_at)}</>
  );
}

function LastRun({ status }: { status: AnchorStatusDto }) {
  const { t } = useTranslation();
  const run = status.last_run;
  if (status.running) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {t("verify.run.running")}
      </p>
    );
  }
  if (run === null) {
    return null;
  }
  const at = formatDateTime(run.at);
  return (
    <p
      role={run.result === "failed" ? "alert" : "status"}
      className={`text-sm ${run.result === "failed" ? "text-destructive" : "text-muted-foreground"}`}
    >
      {run.result === "failed"
        ? t("verify.run.failed", {
            at,
            reason: t(errorMessageKey(run.error)),
          })
        : t(`verify.run.${run.result}`, { at, batch: run.batch_id ?? 0 })}
    </p>
  );
}

function StatusSummary({ status }: { status: AnchorStatusDto }) {
  const { t } = useTranslation();
  const runNow = useRunAnchorNow();
  const configured = status.settings !== null;
  const signerReady = status.signer.state === "found";
  const batch = status.last_batch;
  const alarmed = status.alarm !== null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("verify.summary.title")}</CardTitle>
        <CardDescription>
          {status.settings === null
            ? t("verify.summary.notConfigured")
            : t("verify.summary.target", {
                chain: status.settings.chain_id,
                contract: status.settings.contract,
              })}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <dl className="verify-facts">
          <Fact label={t("verify.summary.lastBatch")}>
            {batch === null ? (
              "—"
            ) : (
              <span className="flex flex-col gap-1">
                <span>
                  {t("verify.summary.batchRange", {
                    batch: batch.batch_id,
                    from: batch.from_seq,
                    to: batch.to_seq,
                  })}
                </span>
                <span className="text-sm">
                  <BatchStatus status={batch.status} />
                </span>
              </span>
            )}
          </Fact>
          <Fact label={t("verify.summary.anchoredTo")}>
            {status.anchored_to_seq === 0
              ? "—"
              : `#${String(status.anchored_to_seq)}`}
          </Fact>
          <Fact label={t("verify.summary.unanchored")}>
            {formatCount(status.unanchored_events)}
          </Fact>
          <Fact label={t("verify.summary.next")}>
            <NextAnchor status={status} />
          </Fact>
        </dl>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            disabled={
              !configured ||
              !signerReady ||
              status.running ||
              runNow.isPending ||
              alarmed
            }
            onClick={() => {
              runNow.mutate(undefined, {
                onError: (error) => {
                  notify({
                    tone: "error",
                    title: t("verify.run.startFailed"),
                    description: t(errorMessageKey(error)),
                  });
                },
              });
            }}
          >
            <Anchor aria-hidden="true" />
            {t("verify.run.now")}
          </Button>
          {configured && signerReady ? null : (
            <Link
              to="/settings"
              search={{ section: "anchor" }}
              className={linkClass}
            >
              {t(
                configured
                  ? "verify.summary.setSigner"
                  : "verify.summary.openSettings",
              )}
            </Link>
          )}
        </div>
        <LastRun status={status} />
        <p className="text-sm text-muted-foreground">
          {t("verify.summary.schedule")}
        </p>
      </CardContent>
    </Card>
  );
}

function BatchRow({ batch }: { batch: AnchorBatchDto }) {
  const { t } = useTranslation();
  return (
    <tr>
      <td className="tabular-nums">{batch.batch_id}</td>
      <td className="tabular-nums whitespace-nowrap">
        #{batch.from_seq}–#{batch.to_seq}
      </td>
      <td>
        <BatchStatus status={batch.status} />
        {batch.failure === null ? null : (
          <span className="block max-w-80 text-xs text-muted-foreground">
            {t(`verify.batches.failure.${batch.failure}`)}
          </span>
        )}
      </td>
      <td className="tabular-nums">
        {batch.block_number === null ? "—" : formatCount(batch.block_number)}
      </td>
      <td className="whitespace-nowrap">
        {formatDateTime(batch.block_time ?? batch.created_at)}
      </td>
      <td>
        {batch.tx_hash === null ? (
          "—"
        ) : batch.explorer_url === null ? (
          <span className="text-xs break-all tabular-nums">
            {batch.tx_hash}
          </span>
        ) : (
          <ExplorerLink url={batch.explorer_url} txHash={batch.tx_hash} />
        )}
      </td>
    </tr>
  );
}

function BatchTable() {
  const { t } = useTranslation();
  const batches = useQuery(anchorBatchesQueryOptions);
  return (
    <QueryState
      data={batches.data}
      isPending={batches.isPending}
      error={batches.error}
      failureReason={batches.failureReason}
      failureCount={batches.failureCount}
      skeleton={<TableSkeleton columns={6} />}
    >
      {(rows) =>
        rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t("verify.batches.empty")}
          </p>
        ) : (
          <TableRegion caption={t("verify.batches.caption")}>
            <thead>
              <tr>
                <th scope="col" className="text-start">
                  {t("verify.batches.batch")}
                </th>
                <th scope="col" className="text-start">
                  {t("verify.batches.range")}
                </th>
                <th scope="col" className="text-start">
                  {t("verify.batches.statusColumn")}
                </th>
                <th scope="col" className="text-start">
                  {t("verify.batches.block")}
                </th>
                <th scope="col" className="text-start">
                  {t("verify.batches.time")}
                </th>
                <th scope="col" className="text-start">
                  {t("verify.batches.tx")}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((batch) => (
                <BatchRow key={batch.batch_id} batch={batch} />
              ))}
            </tbody>
          </TableRegion>
        )
      }
    </QueryState>
  );
}

function VerifyEventForm({ status }: { status: AnchorStatusDto }) {
  const { t } = useTranslation();
  const id = useId();
  const [seq, setSeq] = useState<number | null>(null);
  const max = Math.max(status.ledger_head_seq, 1);
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("verify.event.title")}</CardTitle>
        <CardDescription>{t("verify.event.description")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <form
          className="flex flex-wrap items-end gap-2 text-sm"
          onSubmit={(event) => {
            event.preventDefault();
            const value = Number(
              new FormData(event.currentTarget).get("seq") ?? "",
            );
            setSeq(Number.isInteger(value) && value > 0 ? value : null);
          }}
        >
          <label htmlFor={`${id}-seq`} className="flex flex-col gap-1">
            <span className="font-medium">{t("verify.event.label")}</span>
            <input
              id={`${id}-seq`}
              name="seq"
              type="number"
              inputMode="numeric"
              min={1}
              max={max}
              step={1}
              required
              className="h-9 w-32 rounded-lg border border-input bg-transparent px-2.5 tabular-nums user-invalid:border-2 user-invalid:border-destructive"
            />
          </label>
          <Button type="submit" variant="outline">
            {t("verify.event.choose")}
          </Button>
        </form>
        {seq === null ? null : (
          <EventAnchorState key={seq} seq={seq} status={status} />
        )}
      </CardContent>
    </Card>
  );
}

export function VerifyPage() {
  const { t } = useTranslation();
  const status = useAnchorStatus();
  if (status.error && errorKind(status.error) !== "not_configured") {
    return <ErrorCard error={status.error} />;
  }
  return (
    <QueryState
      data={status.data}
      isPending={status.isPending}
      error={status.error}
      failureReason={status.failureReason}
      failureCount={status.failureCount}
      skeleton={<KpiSkeleton />}
    >
      {(data) => (
        <div className="flex flex-col gap-6">
          {data.alarm === null ? null : (
            <AnchorAlarmBanner alarm={data.alarm} />
          )}
          {data.demo ? (
            <p className="flex items-center gap-1 text-sm text-muted-foreground">
              <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
              {t("verify.summary.demoHint")}
            </p>
          ) : null}
          <div className="verify-pair">
            <StatusSummary status={data} />
            <VerifyEventForm status={data} />
          </div>
          <Card>
            <CardHeader>
              <CardTitle>{t("verify.batches.title")}</CardTitle>
            </CardHeader>
            <CardContent>
              <BatchTable />
            </CardContent>
          </Card>
        </div>
      )}
    </QueryState>
  );
}
