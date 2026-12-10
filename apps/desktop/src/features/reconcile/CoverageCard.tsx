import { useId } from "react";
import { useTranslation } from "react-i18next";
import { formatCount } from "@/lib/format";
import type { ReconciliationCoverageDto } from "./api";

export function CoverageCard({
  coverage,
}: {
  coverage: ReconciliationCoverageDto;
}) {
  const { t } = useTranslation();
  const titleId = useId();
  const rows = [
    { key: "fills", value: formatCount(coverage.fill_count) },
    {
      key: "aggregated",
      value: formatCount(coverage.aggregated_order_count),
    },
    {
      key: "internalTransfers",
      value: formatCount(coverage.internal_transfer_count),
    },
    {
      key: "activeEvents",
      value:
        coverage.head_seq === null
          ? formatCount(coverage.active_event_count)
          : t("reconcile.coverage.activeEventsUntil", {
              count: coverage.active_event_count,
              seq: coverage.head_seq,
            }),
    },
    {
      key: "outside",
      value: formatCount(coverage.outside_coverage_count),
    },
  ] as const;
  return (
    <article
      aria-labelledby={titleId}
      className="coverage-card flex min-w-0 flex-col gap-3 rounded-xl bg-card p-4 text-sm text-card-foreground ring-1 ring-foreground/10"
    >
      <h2 id={titleId} className="text-base font-medium text-balance">
        {t("reconcile.coverage.title")}
      </h2>
      <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2">
        {rows.map(({ key, value }) => (
          <div key={key} className="contents">
            <dt className="text-muted-foreground">
              {t(`reconcile.coverage.${key}`)}
            </dt>
            <dd className="text-end tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-muted-foreground">
        {t("reconcile.coverage.outsideHint")}
      </p>
    </article>
  );
}
