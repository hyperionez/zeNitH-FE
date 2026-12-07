import { useTranslation } from "react-i18next";
import {
  CartesianGrid,
  ComposedChart,
  Line,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useAmountsHidden } from "@/app/privacy";
import { Amount } from "@/components/Amount";
import { ChartTooltip, DataDetails, tooltipRow } from "@/components/charts";
import { formatDateTime, formatDay, formatPrice } from "@/lib/format";
import { useChartEntryMotion } from "@/lib/motion";
import type { AssetChartDto } from "./api";
import { chartRows, tradeMarkers, type ChartRow } from "./chart";

const priceColor = "var(--series-1)";
const averageColor = "var(--series-2)";
const increaseColor = "var(--gain)";
const decreaseColor = "var(--loss)";

function MarkerShape({
  cx,
  cy,
  direction,
  hollow = false,
}: {
  cx?: number;
  cy?: number;
  direction: "increase" | "decrease";
  hollow?: boolean;
}) {
  if (cx === undefined || cy === undefined) {
    return null;
  }
  const size = 6;
  const tip = direction === "increase" ? -size : size;
  const points = [
    [cx, cy + tip],
    [cx - size, cy - tip],
    [cx + size, cy - tip],
  ]
    .map((point) => point.join(","))
    .join(" ");
  const color = direction === "increase" ? increaseColor : decreaseColor;
  return hollow ? (
    <polygon
      points={points}
      fill="var(--background)"
      stroke={color}
      strokeWidth={2}
      strokeLinejoin="round"
    />
  ) : (
    <polygon
      points={points}
      fill={color}
      stroke="var(--background)"
      strokeWidth={1}
    />
  );
}

const markerGlyphs = {
  buy: { direction: "increase", hollow: false },
  sell: { direction: "decrease", hollow: false },
  swapIn: { direction: "increase", hollow: true },
  swapOut: { direction: "decrease", hollow: true },
} as const;

function isMarkerGlyph(kind: string): kind is keyof typeof markerGlyphs {
  return Object.hasOwn(markerGlyphs, kind);
}

const tickCount = 7;

function LegendGlyph({ kind }: { kind: string }) {
  if (isMarkerGlyph(kind)) {
    const glyph = markerGlyphs[kind];
    return (
      <svg
        aria-hidden="true"
        viewBox={glyph.hollow ? "-1.5 -1.5 15 15" : "0 0 12 12"}
        className="size-3 shrink-0 overflow-visible"
      >
        <MarkerShape
          cx={6}
          cy={6}
          direction={glyph.direction}
          hollow={glyph.hollow}
        />
      </svg>
    );
  }
  return (
    <svg aria-hidden="true" viewBox="0 0 16 4" className="h-1 w-4 shrink-0">
      <line
        x1={0}
        y1={2}
        x2={16}
        y2={2}
        stroke={kind === "price" ? priceColor : averageColor}
        strokeWidth={2}
        strokeDasharray={kind === "price" ? undefined : "4 3"}
      />
    </svg>
  );
}

function dayOf(time: number) {
  return new Date(time).toISOString().slice(0, 10);
}

export function AssetPriceChart({
  chart,
  title,
}: {
  chart: AssetChartDto;
  title: string;
}) {
  const { t } = useTranslation();
  const hidden = useAmountsHidden();
  const motion = useChartEntryMotion();
  const rows = chartRows(chart);
  const markers = hidden ? [] : tradeMarkers(chart);
  const last = rows.at(-1);
  if (last === undefined) {
    return (
      <p className="text-sm text-muted-foreground">{t("assets.chart.empty")}</p>
    );
  }
  const legend = [
    { key: "price", label: t("assets.chart.price") },
    ...(hidden
      ? []
      : [
          { key: "average", label: t("assets.chart.averageCost") },
          { key: "buy", label: t("assets.chart.buy") },
          { key: "sell", label: t("assets.chart.sell") },
          ...(markers.some((marker) => marker.swap)
            ? [
                { key: "swapIn", label: t("assets.chart.swapIn") },
                { key: "swapOut", label: t("assets.chart.swapOut") },
              ]
            : []),
        ]),
  ];
  const start = Date.parse(chart.start);
  const end = Date.parse(chart.end);
  const ticks = Array.from(
    { length: tickCount },
    (_, index) => start + ((end - start) * index) / (tickCount - 1),
  );
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        {t("assets.chart.summary", {
          count: rows.length,
          from: formatDateTime(rows[0]?.at ?? last.at),
          to: formatDateTime(last.at),
          close: formatPrice(last.closeText),
        })}{" "}
        {hidden
          ? t("assets.chart.hiddenNote")
          : t("assets.chart.trades", { count: markers.length })}
      </p>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {legend.map((item) => (
          <li key={item.key} className="inline-flex items-center gap-1.5">
            <LegendGlyph kind={item.key} />
            {item.label}
          </li>
        ))}
      </ul>
      <ComposedChart
        responsive
        data={rows}
        title={title}
        margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
        style={{ width: "100%", height: 320 }}
      >
        <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
        <XAxis
          dataKey="time"
          type="number"
          scale="time"
          domain={[start, end]}
          ticks={ticks}
          stroke="var(--chart-axis)"
          tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
          tickFormatter={(time: number) => formatDay(dayOf(time))}
          minTickGap={48}
        />
        <YAxis
          width={72}
          domain={["auto", "auto"]}
          stroke="var(--chart-axis)"
          tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
          tickFormatter={(value: number) => formatPrice(String(value))}
        />
        <Tooltip
          isAnimationActive={false}
          content={(props) => {
            const row = tooltipRow(props) as ChartRow | undefined;
            if (row?.closeText === undefined) {
              return null;
            }
            return (
              <ChartTooltip>
                <span className="flex flex-col gap-0.5 tabular-nums">
                  <span className="font-medium">{formatDateTime(row.at)}</span>
                  <span>
                    {t("assets.chart.price")}: {formatPrice(row.closeText)}
                  </span>
                  {hidden || row.averageCostText === null ? null : (
                    <span>
                      {t("assets.chart.averageCost")}:{" "}
                      {formatPrice(row.averageCostText)}
                    </span>
                  )}
                </span>
              </ChartTooltip>
            );
          }}
        />
        <Line
          dataKey="close"
          name={t("assets.chart.price")}
          stroke={priceColor}
          strokeWidth={2}
          dot={false}
          isAnimationActive={motion}
        />
        {hidden ? null : (
          <Line
            dataKey="averageCost"
            name={t("assets.chart.averageCost")}
            type="stepAfter"
            stroke={averageColor}
            strokeWidth={1.5}
            strokeDasharray="6 4"
            dot={false}
            connectNulls={false}
            isAnimationActive={motion}
          />
        )}
        {hidden ? null : (
          <Scatter
            data={markers.map((marker) => ({ ...marker, close: marker.price }))}
            dataKey="close"
            name={t("assets.chart.trades", { count: markers.length })}
            isAnimationActive={false}
            shape={(props: { cx?: number; cy?: number; payload?: unknown }) => {
              const payload = props.payload as
                { direction?: string; swap?: boolean } | undefined;
              return (
                <MarkerShape
                  cx={props.cx}
                  cy={props.cy}
                  direction={
                    payload?.direction === "decrease" ? "decrease" : "increase"
                  }
                  hollow={payload?.swap === true}
                />
              );
            }}
          />
        )}
      </ComposedChart>
      <DataDetails caption={title}>
        {() => (
          <>
            <thead>
              <tr>
                <th scope="col">{t("assets.chart.time")}</th>
                <th scope="col" className="text-end">
                  {t("assets.chart.price")}
                </th>
                <th scope="col" className="text-end">
                  {t("assets.chart.averageCost")}
                </th>
              </tr>
            </thead>
            <tbody className="[&_td]:tabular-nums">
              {rows.map((row) => (
                <tr key={row.at}>
                  <th scope="row" className="font-normal">
                    {formatDateTime(row.at)}
                  </th>
                  <td className="text-end">{formatPrice(row.closeText)}</td>
                  <td className="text-end">
                    <Amount value={row.averageCostText} kind="usd" />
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
