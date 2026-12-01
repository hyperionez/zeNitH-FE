import { useTranslation } from "react-i18next";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ChartLegend,
  ChartTooltip,
  DataDetails,
  tooltipRow,
} from "@/components/charts";
import { formatDay } from "@/lib/format";
import { useChartEntryMotion } from "@/lib/motion";
import type { PerformanceHistoryDto } from "./api";
import { percent, signedPercent } from "./figures";

const lineColor = "var(--series-1)";
const varColor = "var(--series-2)";
const binColor = "var(--series-other)";

const axisTick = { fill: "var(--muted-foreground)", fontSize: 12 };

interface DayPoint {
  day: string;
  value: number | null;
  text: string;
}

export function DaySeriesChart({
  title,
  summary,
  valueLabel,
  points,
  signed,
}: {
  title: string;
  summary: string;
  valueLabel: string;
  points: DayPoint[];
  signed: boolean;
}) {
  const { t } = useTranslation();
  const motion = useChartEntryMotion();
  const format = (value: number) =>
    signed ? signedPercent(String(value)) : percent(String(value));
  return (
    <figure className="flex flex-col gap-3">
      <figcaption className="flex flex-col gap-1">
        <span className="text-base font-medium">{title}</span>
        <span className="text-sm text-muted-foreground">{summary}</span>
      </figcaption>
      <AreaChart
        responsive
        data={points}
        title={title}
        margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
        style={{ width: "100%", height: 220 }}
      >
        <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
        <XAxis
          dataKey="day"
          stroke="var(--chart-axis)"
          tick={axisTick}
          tickFormatter={(day: string) => formatDay(day)}
          minTickGap={48}
        />
        <YAxis
          width={56}
          stroke="var(--chart-axis)"
          tick={axisTick}
          tickFormatter={format}
        />
        <Tooltip
          isAnimationActive={false}
          content={(props) => {
            const point = tooltipRow(props) as DayPoint | undefined;
            return point === undefined ? null : (
              <ChartTooltip>
                <p className="font-medium">{formatDay(point.day)}</p>
                <p className="tabular-nums">
                  {valueLabel}: {point.text}
                </p>
              </ChartTooltip>
            );
          }}
        />
        <Area
          dataKey="value"
          type="monotone"
          stroke={lineColor}
          fill={lineColor}
          fillOpacity={0.15}
          connectNulls={false}
          isAnimationActive={motion}
        />
      </AreaChart>
      <DataDetails caption={title}>
        {() => (
          <>
            <thead>
              <tr>
                <th scope="col" className="text-start">
                  {t("risk.history.day")}
                </th>
                <th scope="col" className="text-end">
                  {valueLabel}
                </th>
              </tr>
            </thead>
            <tbody>
              {points.map((point) => (
                <tr key={point.day}>
                  <th scope="row" className="text-start font-normal">
                    {formatDay(point.day)}
                  </th>
                  <td className="text-end tabular-nums">{point.text}</td>
                </tr>
              ))}
            </tbody>
          </>
        )}
      </DataDetails>
    </figure>
  );
}

export function ReturnHistogram({
  history,
}: {
  history: PerformanceHistoryDto;
}) {
  const { t } = useTranslation();
  const motion = useChartEntryMotion();
  const title = t("risk.history.histogramTitle");
  const bins = history.bins.map((bin, index) => ({
    index,
    label: `${signedPercent(bin.lower)} … ${signedPercent(bin.upper)}`,
    count: bin.count,
  }));
  if (bins.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {t("risk.history.noData")}
      </p>
    );
  }
  return (
    <figure className="flex flex-col gap-3">
      <figcaption className="flex flex-col gap-1">
        <span className="text-base font-medium">{title}</span>
        <span className="text-sm text-muted-foreground">
          {t("risk.history.histogramSummary", {
            count: history.defined_days,
            valueAtRisk: percent(history.value_at_risk),
          })}
        </span>
      </figcaption>
      <ChartLegend
        items={[
          {
            key: "normal",
            label: t("risk.history.binDays"),
            color: binColor,
          },
          {
            key: "valueAtRisk",
            label: t("risk.history.valueAtRiskLine"),
            color: varColor,
          },
        ]}
      />
      <BarChart
        responsive
        data={bins}
        title={title}
        margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
        style={{ width: "100%", height: 220 }}
      >
        <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
        <XAxis dataKey="index" hide />
        <YAxis
          width={40}
          allowDecimals={false}
          stroke="var(--chart-axis)"
          tick={axisTick}
        />
        <Tooltip
          isAnimationActive={false}
          cursor={{ fill: "var(--chart-grid)" }}
          content={(props) => {
            const bin = tooltipRow(props) as (typeof bins)[number] | undefined;
            return bin === undefined ? null : (
              <ChartTooltip>
                <p className="font-medium tabular-nums">{bin.label}</p>
                <p className="tabular-nums">
                  {t("risk.history.binCount", { count: bin.count })}
                </p>
              </ChartTooltip>
            );
          }}
        />
        <Bar dataKey="count" fill={binColor} isAnimationActive={motion} />
        {history.value_at_risk_bin === null ? null : (
          <ReferenceLine
            x={history.value_at_risk_bin}
            stroke={varColor}
            strokeWidth={2}
            strokeDasharray="4 3"
          />
        )}
      </BarChart>
      <DataDetails caption={title}>
        {() => (
          <>
            <thead>
              <tr>
                <th scope="col" className="text-start">
                  {t("risk.history.binRange")}
                </th>
                <th scope="col" className="text-end">
                  {t("risk.history.binDays")}
                </th>
              </tr>
            </thead>
            <tbody>
              {bins.map((bin) => (
                <tr key={bin.index}>
                  <th scope="row" className="text-start font-normal">
                    {bin.label}
                  </th>
                  <td className="text-end tabular-nums">{bin.count}</td>
                </tr>
              ))}
            </tbody>
          </>
        )}
      </DataDetails>
    </figure>
  );
}
