import { useTranslation } from "react-i18next";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatDay, formatIndex } from "@/lib/format";
import { useChartEntryMotion } from "@/lib/motion";
import {
  ChartLegend,
  ChartTooltip,
  DataDetails,
  Swatch,
  tooltipRow,
} from "./charts";

export type IndexRow = { day: string } & Partial<Record<string, string | null>>;

interface BacktestPoints {
  points: {
    day: string;
    target_index: string | null;
    actual_index: string | null;
  }[];
}

export function mergeBacktests(
  sources: { key: string; backtest?: BacktestPoints; actual?: boolean }[],
): IndexRow[] {
  const days = new Map<string, IndexRow>();
  for (const { key, backtest, actual } of sources) {
    for (const point of backtest?.points ?? []) {
      const row = days.get(point.day) ?? { day: point.day };
      row[key] = point.target_index;
      if (actual === true) {
        row.actual = point.actual_index;
      }
      days.set(point.day, row);
    }
  }
  return [...days.values()].sort((left, right) =>
    left.day < right.day ? -1 : left.day > right.day ? 1 : 0,
  );
}

export interface IndexSeries {
  key: string;
  label: string;
  color: string;
}

function indexOrDash(value: string | null | undefined) {
  return value === null || value === undefined ? "—" : formatIndex(value);
}

export function BacktestChart({
  title,
  rows,
  series,
  partialDays,
}: {
  title: string;
  rows: IndexRow[];
  series: IndexSeries[];
  partialDays: number;
}) {
  const { t } = useTranslation();
  const motion = useChartEntryMotion();
  const data = rows.map((row) => ({
    row,
    day: row.day,
    ...Object.fromEntries(
      series.map(({ key }) => {
        const value = row[key];
        return [key, typeof value === "string" ? Number(value) : null];
      }),
    ),
  }));
  const last = rows
    .slice()
    .reverse()
    .find((row) => series.every(({ key }) => typeof row[key] === "string"));
  const summary =
    last === undefined
      ? t("summary.allocation.backtest.noData")
      : t("summary.allocation.backtest.summary", {
          day: formatDay(last.day),
          values: series
            .map(({ key, label }) => `${label} ${indexOrDash(last[key])}`)
            .join(" · "),
        });

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">{summary}</p>
      {partialDays > 0 ? (
        <p className="text-sm text-muted-foreground">
          {t("summary.allocation.backtest.partial", { count: partialDays })}
        </p>
      ) : null}
      <ChartLegend items={series} line />
      <LineChart
        responsive
        data={data}
        title={title}
        margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
        style={{ width: "100%", height: 280 }}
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
          width={48}
          domain={["auto", "auto"]}
          stroke="var(--chart-axis)"
          tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
        />
        <ReferenceLine
          y={100}
          stroke="var(--chart-axis)"
          strokeDasharray="4 4"
        />
        <Tooltip
          isAnimationActive={false}
          cursor={{ stroke: "var(--chart-axis)" }}
          content={(props) => {
            const point = tooltipRow(props) as
              (typeof data)[number] | undefined;
            if (point === undefined) {
              return null;
            }
            const { row } = point;
            return (
              <ChartTooltip>
                <span className="flex flex-col gap-0.5">
                  <span className="font-medium">{formatDay(row.day)}</span>
                  {series.map(({ key, label, color }) => (
                    <span
                      key={key}
                      className="inline-flex items-center gap-1.5"
                    >
                      <Swatch color={color} line />
                      {label}: {indexOrDash(row[key])}
                    </span>
                  ))}
                </span>
              </ChartTooltip>
            );
          }}
        />
        {series.map(({ key, label, color }) => (
          <Line
            key={key}
            dataKey={key}
            name={label}
            stroke={color}
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4, stroke: "var(--background)", strokeWidth: 2 }}
            isAnimationActive={motion}
          />
        ))}
      </LineChart>
      <DataDetails caption={title}>
        {() => (
          <>
            <thead>
              <tr>
                <th scope="col">{t("summary.allocation.backtest.day")}</th>
                {series.map(({ key, label }) => (
                  <th key={key} scope="col" className="text-end">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="[&_td]:text-end [&_td]:tabular-nums">
              {rows.map((row) => (
                <tr key={row.day}>
                  <th scope="row" className="font-normal">
                    {formatDay(row.day)}
                  </th>
                  {series.map(({ key }) => (
                    <td key={key}>{indexOrDash(row[key])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </>
        )}
      </DataDetails>
    </div>
  );
}
