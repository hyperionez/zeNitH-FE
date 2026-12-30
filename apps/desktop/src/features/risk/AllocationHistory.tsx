import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { errorMessageKey } from "@/app/errors";
import { BacktestChart, mergeBacktests } from "@/components/BacktestChart";
import {
  seriesColors,
  WindowChoice,
  type BacktestSpan,
} from "@/components/charts";
import { Skeleton } from "@/components/Skeleton";
import {
  allocationBacktestQueryOptions,
  marketSettingsQueryOptions,
  valuationQueryOptions,
} from "./api";
import { DriftChart } from "./DriftChart";

function StoredBacktest({
  target,
  span,
}: {
  target: Record<string, string>;
  span: BacktestSpan;
}) {
  const { t } = useTranslation();
  const backtest = useQuery(allocationBacktestQueryOptions(target, span));
  if (backtest.error) {
    return (
      <p className="text-sm text-muted-foreground">
        {t(errorMessageKey(backtest.error))}
      </p>
    );
  }
  if (backtest.data === undefined) {
    return <Skeleton className="h-72 w-full" />;
  }
  return (
    <BacktestChart
      title={t("summary.allocation.backtest.title")}
      rows={mergeBacktests([
        { key: "target", backtest: backtest.data, actual: true },
      ])}
      series={[
        {
          key: "actual",
          label: t("summary.allocation.actual"),
          color: seriesColors[0],
        },
        {
          key: "target",
          label: t("summary.allocation.target"),
          color: seriesColors[1],
        },
      ]}
      partialDays={backtest.data.partial_days}
    />
  );
}

export function AllocationHistory() {
  const { t } = useTranslation();
  const id = useId();
  const [span, setSpan] = useState<BacktestSpan>("days90");
  const valuation = useQuery(valuationQueryOptions);
  const settings = useQuery(marketSettingsQueryOptions);
  const target = settings.data?.target_allocation;
  const hasTarget = target !== undefined && Object.keys(target).length > 0;
  return (
    <section aria-labelledby={id} className="chart-section flex flex-col gap-4">
      <h2 id={id} className="text-lg font-medium">
        {t("risk.history.allocationTitle")}
      </h2>
      {valuation.data === undefined ? (
        <Skeleton className="h-72 w-full" />
      ) : (
        <div className="zenith-card p-4">
          <DriftChart drift={valuation.data.drift} />
        </div>
      )}
      <section
        aria-labelledby={`${id}-backtest`}
        className="zenith-card flex flex-col gap-3 p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 id={`${id}-backtest`} className="text-base font-medium">
            {t("summary.allocation.backtest.title")}
          </h3>
          {hasTarget ? <WindowChoice value={span} onChange={setSpan} /> : null}
        </div>
        {target === undefined ? (
          <Skeleton className="h-72 w-full" />
        ) : hasTarget ? (
          <StoredBacktest target={target} span={span} />
        ) : (
          <p className="text-sm text-muted-foreground">
            {t("summary.allocation.noTarget")}
          </p>
        )}
      </section>
    </section>
  );
}
