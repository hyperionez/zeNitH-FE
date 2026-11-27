import { useId } from "react";
import { useTranslation } from "react-i18next";
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatPercent, formatSignedPercent } from "@/lib/format";
import { useMotionAllowed } from "@/lib/motion";
import { seriesColors } from "./allocation";
import {
  ChartLegend,
  ChartTooltip,
  DataDetails,
  Swatch,
  tooltipRow,
} from "./charts";
import type { AllocationDriftDto } from "./types";

const actualColor = seriesColors[0];
const targetColor = seriesColors[1];

function percentOrDash(weight: string | null) {
  return weight === null ? "—" : formatPercent(weight);
}

export function DriftChart({ drift }: { drift: AllocationDriftDto[] }) {
  const { t } = useTranslation();
  const id = useId();
  const motion = useMotionAllowed();
  const rows = drift
    .filter((entry) => entry.target_weight !== null)
    .map((entry) => ({
      asset: entry.asset,
      actual: entry.current_weight === null ? 0 : Number(entry.current_weight),
      target: Number(entry.target_weight),
      actualText: percentOrDash(entry.current_weight),
      targetText: percentOrDash(entry.target_weight),
      driftText: entry.drift === null ? "—" : formatSignedPercent(entry.drift),
    }));
  const legend = [
    {
      key: "actual",
      label: t("summary.allocation.actual"),
      color: actualColor,
    },
    {
      key: "target",
      label: t("summary.allocation.target"),
      color: targetColor,
    },
  ];

  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-3">
      <h3 id={`${id}-title`} className="text-base font-medium">
        {t("summary.allocation.drift.title")}
      </h3>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {t("summary.allocation.noTarget")}
        </p>
      ) : (
        <>
          <p id={`${id}-summary`} className="text-sm text-muted-foreground">
            {t("summary.allocation.drift.summary", { count: rows.length })}
          </p>
          <ChartLegend items={legend} />
          <BarChart
            responsive
            data={rows}
            barGap={2}
            margin={{ top: 24, right: 8, bottom: 0, left: 0 }}
            title={t("summary.allocation.drift.title")}
            style={{ width: "100%", height: 260 }}
          >
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
            <XAxis
              dataKey="asset"
              stroke="var(--chart-axis)"
              tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
            />
            <YAxis
              width={48}
              stroke="var(--chart-axis)"
              tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
              tickFormatter={(value: number) => formatPercent(String(value))}
            />
            <Tooltip
              isAnimationActive={false}
              cursor={{ fill: "var(--accent)" }}
              content={(props) => {
                const row = tooltipRow(props) as
                  (typeof rows)[number] | undefined;
                return row === undefined ? null : (
                  <ChartTooltip>
                    <span className="flex flex-col gap-0.5">
                      <span className="font-medium">{row.asset}</span>
                      <span className="inline-flex items-center gap-1.5">
                        <Swatch color={actualColor} />
                        {t("summary.allocation.actual")}: {row.actualText}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Swatch color={targetColor} />
                        {t("summary.allocation.target")}: {row.targetText}
                      </span>
                      <span>
                        {t("summary.allocation.drift.difference")}:{" "}
                        {row.driftText}
                      </span>
                    </span>
                  </ChartTooltip>
                );
              }}
            />
            <Bar
              dataKey="actual"
              name={t("summary.allocation.actual")}
              fill={actualColor}
              radius={[4, 4, 0, 0]}
              maxBarSize={28}
              isAnimationActive={motion}
            >
              <LabelList
                dataKey="driftText"
                position="top"
                fill="var(--muted-foreground)"
                fontSize={12}
              />
            </Bar>
            <Bar
              dataKey="target"
              name={t("summary.allocation.target")}
              fill={targetColor}
              radius={[4, 4, 0, 0]}
              maxBarSize={28}
              isAnimationActive={motion}
            />
          </BarChart>
          <DataDetails caption={t("summary.allocation.drift.title")}>
            {() => (
              <>
                <thead>
                  <tr>
                    <th scope="col">{t("summary.holdings.asset")}</th>
                    <th scope="col" className="text-end">
                      {t("summary.allocation.actual")}
                    </th>
                    <th scope="col" className="text-end">
                      {t("summary.allocation.target")}
                    </th>
                    <th scope="col" className="text-end">
                      {t("summary.allocation.drift.difference")}
                    </th>
                  </tr>
                </thead>
                <tbody className="[&_td]:text-end [&_td]:tabular-nums">
                  {rows.map((row) => (
                    <tr key={row.asset}>
                      <th scope="row" className="font-normal">
                        {row.asset}
                      </th>
                      <td>{row.actualText}</td>
                      <td>{row.targetText}</td>
                      <td>{row.driftText}</td>
                    </tr>
                  ))}
                </tbody>
              </>
            )}
          </DataDetails>
        </>
      )}
    </section>
  );
}
