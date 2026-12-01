import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from "recharts";
import { errorMessageKey } from "@/app/errors";
import { Skeleton } from "@/components/Skeleton";
import { formatDay, formatSignedPercent } from "@/lib/format";
import { useChartEntryMotion } from "@/lib/motion";
import {
  ChartLegend,
  ChartTooltip,
  DataDetails,
  SegmentedChoice,
  Swatch,
  tooltipRow,
} from "@/components/charts";
import { performancePeriods, readStoredPeriod, storePeriod } from "./period";
import type {
  PerformanceOverviewDto,
  PerformancePeriodDto,
  PeriodPerformanceDto,
} from "./types";

const fullColor = "var(--series-1)";
const partialColor = "var(--series-other)";

function percentOrDash(value: string | null) {
  return value === null ? "—" : formatSignedPercent(value);
}

function ReturnFigures({
  period,
  benchmark,
}: {
  period: PeriodPerformanceDto;
  benchmark: string;
}) {
  const { t } = useTranslation();
  const figures = [
    {
      label: t("summary.performance.portfolio"),
      value: period.time_weighted_return,
    },
    {
      label: t("summary.performance.benchmark", { asset: benchmark }),
      value: period.benchmark_return,
    },
    {
      label: t("summary.performance.excess", { asset: benchmark }),
      value: period.excess_return,
    },
  ];
  return (
    <dl className="grid gap-4 sm:grid-cols-3">
      {figures.map((figure) => (
        <div key={figure.label} className="flex flex-col gap-1">
          <dt className="text-sm text-muted-foreground">{figure.label}</dt>
          <dd className="text-2xl font-medium tabular-nums">
            {percentOrDash(figure.value)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function DailyReturnChart({
  overview,
  period,
}: {
  overview: PerformanceOverviewDto;
  period: PeriodPerformanceDto;
}) {
  const { t } = useTranslation();
  const motion = useChartEntryMotion();
  const title = t("summary.performance.chartTitle");
  const startDay = period.start.slice(0, 10);
  const rows = overview.daily.filter(
    (daily) => daily.day >= startDay && daily.daily_return !== null,
  );
  if (rows.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {t("summary.performance.noData")}
      </p>
    );
  }
  const partialDays = rows.filter((row) => row.partial).length;
  const data = rows.map((row) => ({
    row,
    day: row.day,
    full: row.partial ? null : Number(row.daily_return),
    partial: row.partial ? Number(row.daily_return) : null,
  }));
  const coverage = (partial: boolean) =>
    partial
      ? t("summary.performance.partialDay")
      : t("summary.performance.fullDay");
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        {t("summary.performance.summary", { days: rows.length })}
        {partialDays > 0
          ? ` ${t("summary.performance.partialDays", { count: partialDays })}`
          : null}
      </p>
      <ChartLegend
        items={[
          { key: "full", label: coverage(false), color: fullColor },
          { key: "partial", label: coverage(true), color: partialColor },
        ]}
      />
      <BarChart
        responsive
        data={data}
        title={title}
        margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
        style={{ width: "100%", height: 260 }}
      >
        <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
        <XAxis
          dataKey="day"
          stroke="var(--chart-axis)"
          tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
          tickFormatter={(day: string) => formatDay(day)}
          minTickGap={48}
        />
        <YAxis
          width={56}
          stroke="var(--chart-axis)"
          tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
          tickFormatter={(value: number) => formatSignedPercent(String(value))}
        />
        <Tooltip
          isAnimationActive={false}
          cursor={{ fill: "var(--chart-grid)" }}
          content={(props) => {
            const point = tooltipRow(props) as
              (typeof data)[number] | undefined;
            if (point === undefined) {
              return null;
            }
            return (
              <ChartTooltip>
                <span className="flex flex-col gap-0.5">
                  <span className="font-medium">{formatDay(point.day)}</span>
                  <span className="inline-flex items-center gap-1.5">
                    <Swatch
                      color={point.row.partial ? partialColor : fullColor}
                    />
                    {percentOrDash(point.row.daily_return)} ·{" "}
                    {coverage(point.row.partial)}
                  </span>
                </span>
              </ChartTooltip>
            );
          }}
        />
        <Bar
          dataKey="full"
          stackId="day"
          name={coverage(false)}
          fill={fullColor}
          isAnimationActive={motion}
        />
        <Bar
          dataKey="partial"
          stackId="day"
          name={coverage(true)}
          fill={partialColor}
          isAnimationActive={motion}
        />
      </BarChart>
      <DataDetails caption={title}>
        {() => (
          <>
            <thead>
              <tr>
                <th scope="col">{t("summary.performance.day")}</th>
                <th scope="col" className="text-end">
                  {t("summary.performance.return")}
                </th>
                <th scope="col">{t("summary.performance.coverage")}</th>
              </tr>
            </thead>
            <tbody className="[&_td]:tabular-nums">
              {rows.map((row) => (
                <tr key={row.day}>
                  <th scope="row" className="font-normal">
                    {formatDay(row.day)}
                  </th>
                  <td className="text-end">
                    {percentOrDash(row.daily_return)}
                  </td>
                  <td>{coverage(row.partial)}</td>
                </tr>
              ))}
            </tbody>
          </>
        )}
      </DataDetails>
    </div>
  );
}

export function PerformanceSection({
  overview,
  error,
}: {
  overview?: PerformanceOverviewDto;
  error?: unknown;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [selected, setSelected] =
    useState<PerformancePeriodDto>(readStoredPeriod);
  const period = overview?.periods.find((entry) => entry.period === selected);
  const estimated = new Set([
    ...(period?.held_at_cost ?? []),
    ...(period?.carried_prices ?? []).map((carried) => carried.asset),
  ]);
  return (
    <section
      aria-labelledby={id}
      aria-busy={overview === undefined && !error}
      className="chart-section flex flex-col gap-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={id} className="text-lg font-medium">
          {t("summary.performance.title")}
        </h2>
        <SegmentedChoice
          legend={t("summary.performance.period")}
          value={selected}
          onChange={(next) => {
            setSelected(next);
            storePeriod(next);
          }}
          options={performancePeriods.map((value) => ({
            value,
            label: t(`summary.performance.periods.${value}`),
          }))}
        />
      </div>
      {error ? (
        <p className="text-sm text-muted-foreground">
          {t(errorMessageKey(error))}
        </p>
      ) : overview === undefined || period === undefined ? (
        <div aria-hidden="true" className="flex flex-col gap-4">
          <Skeleton className="h-14 w-full max-w-xl" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : (
        <>
          <ReturnFigures period={period} benchmark={overview.benchmark_asset} />
          {estimated.size > 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("summary.performance.partialPeriod", {
                assets: [...estimated].join(", "),
              })}
            </p>
          ) : null}
          <DailyReturnChart overview={overview} period={period} />
        </>
      )}
    </section>
  );
}
