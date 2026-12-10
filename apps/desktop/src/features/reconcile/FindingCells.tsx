import { Link } from "@tanstack/react-router";
import { CircleCheck, CircleDot, CircleMinus, Clock3 } from "lucide-react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { cn } from "cn";
import { Amount } from "@/components/Amount";
import { isEventType } from "@/components/events/event-types";
import { SwapPair } from "@/components/events/SwapLegs";
import { formatDateTime } from "@/lib/format";
import type { ExchangeFindingValuesDto, ReconciliationFindingDto } from "./api";
import { familyIcons, familyTone, findingFamily } from "./finding-kinds";

export type FindingStatus = "active" | "ignored" | "resolved" | "pending";

const statusIdentities = {
  active: { icon: CircleDot, className: "text-caution" },
  ignored: { icon: CircleMinus, className: "text-muted-foreground" },
  resolved: { icon: CircleCheck, className: "text-gain" },
  pending: { icon: Clock3, className: "text-caution" },
} as const satisfies Record<FindingStatus, unknown>;

export function findingStatus(
  finding: ReconciliationFindingDto,
): FindingStatus {
  if (finding.resolution !== null) {
    return finding.resolution.status;
  }
  return finding.pending_proposal_batch_id === null ? "active" : "pending";
}

export function fillLabel(t: TFunction, values: ExchangeFindingValuesDto) {
  if (values.fill_kind === "trade") {
    return values.side === "SELL"
      ? t("reconcile.fills.sell")
      : t("reconcile.fills.buy");
  }
  return t(`reconcile.fills.${values.fill_kind}`);
}

export function eventLabel(t: TFunction, type: string) {
  return isEventType(type) ? t(`events.types.${type}`) : type;
}

export function findingTime(finding: ReconciliationFindingDto) {
  return finding.occurred_at === null
    ? "—"
    : formatDateTime(finding.occurred_at);
}

function findingTarget(finding: ReconciliationFindingDto) {
  return (
    finding.exchange_values?.to_asset ?? finding.ledger_values?.to_asset ?? null
  );
}

export function findingAsset(
  finding: ReconciliationFindingDto,
  joiner = " → ",
) {
  const to = findingTarget(finding);
  const asset = finding.asset ?? "—";
  return to === null ? asset : `${asset}${joiner}${to}`;
}

export function AssetCell({ finding }: { finding: ReconciliationFindingDto }) {
  const to = findingTarget(finding);
  return to === null ? (
    <span className="[overflow-wrap:anywhere]">{finding.asset ?? "—"}</span>
  ) : (
    <SwapPair from={finding.asset} to={to} />
  );
}

export function KindLabel({ finding }: { finding: ReconciliationFindingDto }) {
  const { t } = useTranslation();
  const family = findingFamily(finding.kind);
  const Icon = familyIcons[family];
  return (
    <span className="inline-flex items-start gap-1.5">
      <Icon
        aria-hidden="true"
        className={cn("mt-0.5 size-4 shrink-0", familyTone(family))}
      />
      <span>
        <span className="sr-only">{t(`reconcile.families.${family}`)}: </span>
        {t(`reconcile.kinds.${finding.kind}.label`)}
      </span>
    </span>
  );
}

export function ExchangeSummary({
  finding,
}: {
  finding: ReconciliationFindingDto;
}) {
  const { t } = useTranslation();
  const values = finding.exchange_values;
  if (values === null) {
    return "—";
  }
  if (values.to_asset !== null) {
    return (
      <span className="finding-summary">
        <Amount value={values.quantity} kind="quantity" /> {finding.asset ?? ""}{" "}
        <span aria-hidden="true">→</span>
        <span className="sr-only">{t("events.table.swapTo")}</span>{" "}
        <Amount value={values.to_quantity} kind="quantity" /> {values.to_asset}
      </span>
    );
  }
  return (
    <span className="finding-summary">
      {fillLabel(t, values)} <Amount value={values.quantity} kind="quantity" />{" "}
      {finding.asset ?? ""}
    </span>
  );
}

export function LedgerSummary({
  finding,
}: {
  finding: ReconciliationFindingDto;
}) {
  const { t } = useTranslation();
  const values = finding.ledger_values;
  if (values === null && finding.ledger_seq === null) {
    return "—";
  }
  return (
    <span className="finding-summary">
      {finding.ledger_seq === null ? null : (
        <>
          <Link
            to="/events/$seq"
            params={{ seq: finding.ledger_seq }}
            className="text-link underline underline-offset-4"
          >
            #{finding.ledger_seq}
          </Link>{" "}
        </>
      )}
      {values === null ? null : (
        <>
          {eventLabel(t, values.event_type)}{" "}
          <Amount value={values.quantity} kind="quantity" />{" "}
          {finding.asset ?? ""}
          {values.to_asset === null ? null : (
            <>
              {" "}
              <span aria-hidden="true">→</span>
              <span className="sr-only">{t("events.table.swapTo")}</span>{" "}
              <Amount value={values.to_quantity} kind="quantity" />{" "}
              {values.to_asset}
            </>
          )}
        </>
      )}
    </span>
  );
}

export function FindingStatusLabel({
  finding,
}: {
  finding: ReconciliationFindingDto;
}) {
  const { t } = useTranslation();
  const status = findingStatus(finding);
  const { icon: Icon, className } = statusIdentities[status];
  return (
    <span className="flex flex-col items-start gap-0.5">
      <span
        data-status={status}
        className="inline-flex items-center gap-1 font-medium whitespace-nowrap"
      >
        <Icon aria-hidden="true" className={cn("size-4 shrink-0", className)} />
        {t(`reconcile.status.${status}`)}
      </span>
      {status === "pending" && finding.pending_proposal_batch_id !== null ? (
        <Link
          to="/proposals/$batchId"
          params={{ batchId: finding.pending_proposal_batch_id }}
          className="text-link underline underline-offset-4"
        >
          {t("reconcile.findings.viewProposal")}
        </Link>
      ) : null}
    </span>
  );
}
