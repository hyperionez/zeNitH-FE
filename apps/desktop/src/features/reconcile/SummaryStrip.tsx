import { useId } from "react";
import { CircleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Amount } from "@/components/Amount";
import { formatCount } from "@/lib/format";
import type {
  ReconciliationCoverageDto,
  ReconciliationSummaryDto,
} from "./api";

const countMetrics = [
  { key: "matched", field: "matched_count", problem: false },
  { key: "mismatched", field: "mismatch_count", problem: true },
  {
    key: "notInLedger",
    field: "unmatched_exchange_count",
    problem: true,
  },
  { key: "onlyInLedger", field: "unmatched_ledger_count", problem: true },
  { key: "duplicates", field: "duplicate_count", problem: true },
] as const;

export function SummaryStrip({
  summary,
  coverage,
}: {
  summary: ReconciliationSummaryDto;
  coverage: ReconciliationCoverageDto;
}) {
  const { t } = useTranslation();
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-2">
      <h2 id={titleId} className="sr-only">
        {t("reconcile.summary.title")}
      </h2>
      <dl className="summary-strip">
        {countMetrics.map(({ key, field, problem }) => {
          const count = summary[field];
          return (
            <div key={key} className="summary-metric">
              <dt className="text-muted-foreground">
                {t(`reconcile.summary.${key}`)}
              </dt>
              <dd className="flex items-center gap-1.5 text-2xl font-medium tabular-nums">
                {problem && count > 0 ? (
                  <CircleAlert
                    aria-hidden="true"
                    className="size-4 shrink-0 text-caution"
                  />
                ) : null}
                {formatCount(count)}
              </dd>
            </div>
          );
        })}
        <div className="summary-metric">
          <dt className="text-muted-foreground">
            {t("reconcile.summary.unrecordedFees")}
          </dt>
          <dd className="text-2xl font-medium">
            <Amount value={summary.unrecorded_fee_total_usd} kind="usd" />
          </dd>
        </div>
      </dl>
      <p className="text-sm text-muted-foreground">
        {t("reconcile.summary.footnote", {
          resolved: summary.resolved_count,
          outside: coverage.outside_coverage_count,
        })}
      </p>
    </section>
  );
}
