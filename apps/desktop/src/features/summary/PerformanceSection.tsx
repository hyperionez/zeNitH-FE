import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  ReferenceArea,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { cn } from "cn";
import { errorMessageKey } from "@/app/errors";
import { Skeleton } from "@/components/Skeleton";
import { Button } from "@/components/ui/button";
import { formatDay, formatSignedPercent, signOf } from "@/lib/format";
import { readStorage, writeStorage } from "@/lib/storage";
import { useChartEntryMotion } from "@/lib/motion";
import {
  ChartLegend,
  ChartTooltip,
  DataDetails,
  SegmentedChoice,
  tooltipRow,
} from "@/components/charts";
import { sectionIds } from "./OverviewKpis";
import { CauseList, PartialAssetSummary } from "./PartialAssets";
import { causesOf, summarizeByAsset } from "./partialCauses";
import { compoundReturns } from "./returns";
import { performancePeriods, readStoredPeriod, storePeriod } from "./period";
import type {
  PerformanceOverviewDto,
  PerformancePeriodDto,
  PeriodPerformanceDto,
} from "./types";

const gainColor = "var(--accent-text)";
const lossColor = "var(--loss)";
const partialColor = "var(--series-other)";
const modeKey = "overview-performance-mode";
const signColors = {
  positive: "text-gain",
  negative: "text-loss",
  zero: undefined,
};

type ChartMode = "daily" | "cumulative";

interface Selection {
  from: string;
  to: string;
  open: boolean;
}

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
          <dd
            className={cn(
              "text-2xl font-medium tabular-nums",
              figure.value === null
                ? undefined
                : signColors[signOf(figure.value)],
            )}
          >
            {percentOrDash(figure.value)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function useRangeMeasure() {
  const [selection, setSelection] = useState<Selection | null>(null);
  const pressed = useRef(false);
  useEffect(() => {
    const release = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSelection(null);
      }
    };
    const stop = () => {
      pressed.current = false;
    };
    document.addEventListener("keydown", release);
    window.addEventListener("pointerup", stop);
    return () => {
      document.removeEventListener("keydown", release);
      window.removeEventListener("pointerup", stop);
    };
  }, []);
  return {
    selection,
    clear: () => {
      setSelection(null);
    },
    press: (day: string | undefined) => {
      if (day === undefined) {
        return;
      }
      pressed.current = true;
      setSelection((current) =>
        current?.open === true
          ? { from: current.from, to: day, open: false }
          : { from: day, to: day, open: true },
      );
    },
    drag: (day: string | undefined) => {
      if (day === undefined || !pressed.current) {
        return;
      }
      setSelection((current) =>
        current === null
          ? null
          : { from: current.from, to: day, open: current.from === day },
      );
    },
  };
}

function dayOf(label: unknown) {
  return typeof label === "string" ? label : undefined;
}

function DailyReturnChart({
  overview,
  period,
  mode,
  onFix,
}: {
  overview: PerformanceOverviewDto;
  period: PeriodPerformanceDto;
  mode: ChartMode;
  onFix?: (asset: string) => void;
}) {
  const { t } = useTranslation();
  const motion = useChartEntryMotion();
  const measure = useRangeMeasure();
  const title = t(
    mode === "daily"
      ? "summary.performance.chartTitle"
      : "summary.performance.cumulativeTitle",
  );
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
  const cumulative = compoundReturns(rows.map((row) => row.daily_return));
  const data = rows.map((row, position) => {
    const value = Number(row.daily_return);
    return {
      row,
      day: row.day,
      gain: !row.partial && value >= 0 ? value : null,
      loss: !row.partial && value < 0 ? value : null,
      partial: row.partial ? value : null,
      cumulative: cumulative[position],
    };
  });
  const coverage = (partial: boolean) =>
    partial
      ? t("summary.performance.partialDay")
      : t("summary.performance.fullDay");
  const selection = measure.selection;
  const [from, to] =
    selection === null
      ? [undefined, undefined]
      : [selection.from, selection.to].sort();
  const measured = rows.filter(
    (row) =>
      from !== undefined &&
      to !== undefined &&
      row.day >= from &&
      row.day <= to,
  );
  const change = compoundReturns(measured.map((row) => row.daily_return)).at(
    -1,
  );
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        {t("summary.performance.summary", { days: rows.length })}
        {partialDays > 0
          ? ` ${t("summary.performance.partialDays", { count: partialDays })}`
          : null}
      </p>
      {mode === "daily" ? (
        <ChartLegend
          items={[
            {
              key: "gain",
              label: t("summary.performance.gainDay"),
              color: gainColor,
            },
            {
              key: "loss",
              label: t("summary.performance.lossDay"),
              color: lossColor,
            },
            { key: "partial", label: coverage(true), color: partialColor },
          ]}
        />
      ) : null}
      {from !== undefined && to !== undefined && change !== undefined ? (
        <p className="measure-pill">
          <span className="tabular-nums">
            {formatDay(from)} → {formatDay(to)} · Δ{" "}
            {formatSignedPercent(String(change))} ·{" "}
            {t("summary.performance.measureDays", { count: measured.length })}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={measure.clear}
          >
            {t("summary.performance.measureClear")}
          </Button>
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">
          {t("summary.performance.measureHint")}
        </p>
      )}
      <ComposedChart
        responsive
        data={data}
        title={title}
        margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
        style={{ width: "100%", height: 260, userSelect: "none" }}
        onMouseDown={(state) => {
          measure.press(dayOf(state.activeLabel));
        }}
        onMouseMove={(state) => {
          measure.drag(dayOf(state.activeLabel));
        }}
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
        <ReferenceLine y={0} stroke="var(--chart-axis)" />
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
                <div className="flex flex-col gap-0.5">
                  <span className="font-medium">{formatDay(point.day)}</span>
                  <span>
                    {mode === "daily"
                      ? percentOrDash(point.row.daily_return)
                      : formatSignedPercent(String(point.cumulative))}{" "}
                    · {coverage(point.row.partial)}
                  </span>
                  <CauseList causes={causesOf(point.row)} limit={3} />
                </div>
              </ChartTooltip>
            );
          }}
        />
        {mode === "daily" ? (
          <>
            <Bar
              dataKey="gain"
              stackId="day"
              name={t("summary.performance.gainDay")}
              fill={gainColor}
              isAnimationActive={motion}
            />
            <Bar
              dataKey="loss"
              stackId="day"
              name={t("summary.performance.lossDay")}
              fill={lossColor}
              isAnimationActive={motion}
            />
            <Bar
              dataKey="partial"
              stackId="day"
              name={coverage(true)}
              fill={partialColor}
              isAnimationActive={motion}
            />
          </>
        ) : (
          <Area
            dataKey="cumulative"
            name={title}
            stroke={gainColor}
            fill="var(--accent-soft)"
            isAnimationActive={motion}
          />
        )}
        {from === undefined || to === undefined ? null : (
          <ReferenceArea x1={from} x2={to} fill="var(--accent-soft)" />
        )}
      </ComposedChart>
      <PartialAssetSummary
        assets={summarizeByAsset(rows, overview.as_of.slice(0, 10))}
        onFix={onFix}
      />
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
                  <td>
                    {coverage(row.partial)}
                    <CauseList causes={causesOf(row)} />
                  </td>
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
  onFix,
}: {
  overview?: PerformanceOverviewDto;
  error?: unknown;
  onFix?: (asset: string) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [selected, setSelected] =
    useState<PerformancePeriodDto>(readStoredPeriod);
  const [mode, setMode] = useState<ChartMode>(() =>
    readStorage(modeKey) === "cumulative" ? "cumulative" : "daily",
  );
  const period = overview?.periods.find((entry) => entry.period === selected);
  const estimated = new Set([
    ...(period?.held_at_cost ?? []),
    ...(period?.carried_prices ?? []).map((carried) => carried.asset),
  ]);
  return (
    <section
      id={sectionIds.performance}
      tabIndex={-1}
      aria-labelledby={id}
      aria-busy={overview === undefined && !error}
      className="chart-section zenith-card flex flex-col gap-6 p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={id} className="text-lg font-medium">
          {t("summary.performance.title")}
        </h2>
        <SegmentedChoice
          legend={t("summary.performance.mode")}
          value={mode}
          onChange={(next) => {
            setMode(next);
            writeStorage(modeKey, next === "daily" ? null : next);
          }}
          options={[
            { value: "daily", label: t("summary.performance.daily") },
            { value: "cumulative", label: t("summary.performance.cumulative") },
          ]}
        />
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
          <DailyReturnChart
            key={selected}
            overview={overview}
            period={period}
            mode={mode}
            onFix={onFix}
          />
        </>
      )}
    </section>
  );
}
