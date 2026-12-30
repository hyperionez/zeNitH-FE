import type { CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import { CircleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { errorMessageKey } from "@/app/errors";
import { Skeleton } from "@/components/Skeleton";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";
import { anomalyReportQueryOptions, type AnomalyReportDto } from "./api";
import { MarketAnomalyCard } from "./MarketAnomalyCard";
import { TransactionAnomalyCard } from "./TransactionAnomalyCard";

function dot(color: string) {
  return { "--risk-dot": color } as CSSProperties;
}

function SummaryStrip({ report }: { report: AnomalyReportDto }) {
  const { t } = useTranslation();
  const open = report.open_transaction_anomaly_count;
  const correction = report.needs_reversal_count;
  const confirmed = report.confirmed_valid_count;
  const total = report.transaction_anomalies.length;
  const market = report.market_anomalies.length;
  let txText: string;
  let txColor: string;
  if (total === 0) {
    txText = t("risk.anomalies.summary.txClear");
    txColor = "var(--gain)";
  } else if (open > 0) {
    txText = t("risk.anomalies.summary.txPending", { count: open });
    if (confirmed + correction > 0) {
      txText = `${txText} ${t("risk.anomalies.summary.txConfirmedSuffix", { count: confirmed + correction })}`;
    }
    txColor = "var(--caution)";
  } else if (correction > 0) {
    txText = t("risk.anomalies.summary.txNeedsCorrection", {
      count: correction,
    });
    txColor = "var(--loss)";
  } else {
    txText = t("risk.anomalies.summary.txAllConfirmed");
    txColor = "var(--gain)";
  }
  return (
    <div className="anomaly-summary-strip">
      <div className="anomaly-summary-counts">
        <span className="anomaly-summary-item">
          <span aria-hidden="true" className="risk-dot" style={dot(txColor)} />
          {txText}
        </span>
        <span className="anomaly-summary-item">
          <span
            aria-hidden="true"
            className="risk-dot"
            style={dot(market > 0 ? "var(--loss)" : "var(--series-1)")}
          />
          {t("risk.anomalies.summary.marketCount", { count: market })}
        </span>
      </div>
      <span className="text-xs text-muted-foreground tabular-nums">
        {t("risk.anomalies.updatedAt", {
          time: formatDateTime(report.generated_at),
        })}
      </span>
    </div>
  );
}

function AnomalySkeleton() {
  const { t } = useTranslation();
  return (
    <div aria-busy="true" className="flex flex-col gap-5">
      <span className="sr-only">{t("risk.anomalies.loading")}</span>
      <Skeleton className="h-11 w-full" />
      <Skeleton className="h-56 w-full" />
      <Skeleton className="h-48 w-full" />
    </div>
  );
}

export function AnomalyPanel() {
  const { t } = useTranslation();
  const query = useQuery(anomalyReportQueryOptions);
  if (query.isPending) {
    return <AnomalySkeleton />;
  }
  if (query.isError) {
    return (
      <div role="alert" className="risk-card flex flex-wrap items-center gap-3">
        <CircleAlert aria-hidden="true" className="size-4 shrink-0 text-loss" />
        <span className="text-sm">{t(errorMessageKey(query.error))}</span>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            void query.refetch();
          }}
        >
          {t("risk.anomalies.retry")}
        </Button>
      </div>
    );
  }
  const report = query.data;
  return (
    <div className="anomaly-panel-scope flex flex-col gap-5">
      <SummaryStrip report={report} />
      <TransactionAnomalyCard
        items={report.transaction_anomalies}
        ecodActiveGroups={report.ecod_active_groups}
      />
      <MarketAnomalyCard
        anomalies={report.market_anomalies}
        generatedAt={report.generated_at}
      />
    </div>
  );
}
