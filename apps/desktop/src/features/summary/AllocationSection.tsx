import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { errorMessageKey } from "@/app/errors";
import { Skeleton } from "@/components/Skeleton";
import { AllocationDonut } from "./AllocationDonut";
import { mergeBacktests, normalizeTarget, seriesColors } from "./allocation";
import { allocationBacktestQueryOptions } from "./api";
import { BacktestChart } from "./BacktestChart";
import { WindowChoice } from "./charts";
import { DriftChart } from "./DriftChart";
import { TargetEditor } from "./TargetEditor";
import type {
  BacktestWindowInput,
  MarketSettingsDto,
  TargetAllocation,
  ValuationDto,
} from "./types";

function StoredBacktest({
  target,
  span,
}: {
  target: TargetAllocation;
  span: BacktestWindowInput;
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

export function AllocationSection({
  valuation,
  settings,
}: {
  valuation: ValuationDto;
  settings?: MarketSettingsDto;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [span, setSpan] = useState<BacktestWindowInput>("days90");
  const stored =
    settings === undefined
      ? undefined
      : normalizeTarget(settings.target_allocation);
  const hasTarget = stored !== undefined && Object.keys(stored).length > 0;

  return (
    <section
      aria-labelledby={`${id}-title`}
      className="chart-section flex flex-col gap-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={`${id}-title`} className="text-lg font-medium">
          {t("summary.allocation.title")}
        </h2>
        {stored === undefined ? null : (
          <TargetEditor
            stored={stored}
            valuation={valuation}
            span={span}
            onSpanChange={setSpan}
          />
        )}
      </div>
      <div className="grid gap-8 xl:grid-cols-2">
        <AllocationDonut valuation={valuation} />
        <DriftChart drift={valuation.drift} />
      </div>
      <section
        aria-labelledby={`${id}-backtest`}
        className="flex flex-col gap-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 id={`${id}-backtest`} className="text-base font-medium">
            {t("summary.allocation.backtest.title")}
          </h3>
          {hasTarget ? <WindowChoice value={span} onChange={setSpan} /> : null}
        </div>
        {stored === undefined ? (
          <Skeleton className="h-72 w-full" />
        ) : hasTarget ? (
          <StoredBacktest target={stored} span={span} />
        ) : (
          <p className="text-sm text-muted-foreground">
            {t("summary.allocation.noTarget")}
          </p>
        )}
      </section>
    </section>
  );
}
