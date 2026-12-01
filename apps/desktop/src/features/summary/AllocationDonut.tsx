import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pie, PieChart, Tooltip } from "recharts";
import { useAmountsHidden } from "@/app/privacy";
import { Amount } from "@/components/Amount";
import { TableRegion } from "@/components/TableRegion";
import { formatPercent } from "@/lib/format";
import { useChartEntryMotion } from "@/lib/motion";
import {
  assetWeights,
  cashAsset,
  categoryWeights,
  rankSlices,
  restKey,
  weightText,
  type Slice,
} from "./allocation";
import { categoryOf } from "@/components/CategoryBadge";
import {
  ChartTooltip,
  SegmentedChoice,
  Swatch,
  tooltipRow,
} from "@/components/charts";
import type { ValuationDto } from "./types";

type GroupBy = "asset" | "category";

export function AllocationDonut({ valuation }: { valuation: ValuationDto }) {
  const { t } = useTranslation();
  const id = useId();
  const motion = useChartEntryMotion();
  const hidden = useAmountsHidden();
  const [groupBy, setGroupBy] = useState<GroupBy>("asset");
  const slices = rankSlices(
    groupBy === "asset" ? assetWeights(valuation) : categoryWeights(valuation),
  );
  const labelOf = (slice: Slice) => {
    if (slice.key === restKey) {
      return t("summary.allocation.rest");
    }
    if (groupBy === "category") {
      return t(`summary.categories.${categoryOf(slice.key)}`);
    }
    return slice.key === cashAsset ? t("summary.kpi.cash") : slice.key;
  };
  const rows = slices.map((slice) => ({
    ...slice,
    label: labelOf(slice),
    percent: formatPercent(weightText(slice.basisPoints)),
  }));
  const total = valuation.total_value ?? valuation.priced_value;
  const largest = rows.at(0);

  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-3">
      <h3 id={`${id}-title`} className="text-base font-medium">
        {t("summary.allocation.donut.title")}
      </h3>
      <p id={`${id}-summary`} className="text-sm text-muted-foreground">
        {largest === undefined
          ? t("summary.allocation.donut.empty")
          : t("summary.allocation.donut.summary", {
              label: largest.label,
              percent: largest.percent,
              count: rows.length,
            })}
      </p>
      <SegmentedChoice
        legend={t("summary.allocation.donut.groupBy")}
        value={groupBy}
        onChange={setGroupBy}
        options={[
          { value: "asset", label: t("summary.allocation.donut.byAsset") },
          {
            value: "category",
            label: t("summary.allocation.donut.byCategory"),
          },
        ]}
      />
      <div className="flex flex-wrap items-start gap-6">
        <div
          role="img"
          aria-labelledby={`${id}-title`}
          aria-describedby={`${id}-summary`}
          className="relative size-52 shrink-0"
        >
          <PieChart width={208} height={208} accessibilityLayer={false}>
            <Pie
              data={rows.map((row) => ({ ...row, fill: row.color }))}
              dataKey="basisPoints"
              nameKey="label"
              innerRadius={68}
              outerRadius={100}
              stroke="var(--background)"
              strokeWidth={2}
              isAnimationActive={motion}
            />
            <Tooltip
              isAnimationActive={false}
              content={(props) => {
                const row = tooltipRow(props) as
                  (typeof rows)[number] | undefined;
                return row === undefined ? null : (
                  <ChartTooltip>
                    <span className="inline-flex items-center gap-1.5">
                      <Swatch color={row.color} />
                      {row.label}: {row.percent}
                    </span>
                  </ChartTooltip>
                );
              }}
            />
          </PieChart>
          <p className="pointer-events-none absolute inset-0 grid place-content-center text-center text-sm font-medium">
            {hidden ? "100%" : <Amount value={total} kind="usd" />}
          </p>
        </div>
        <TableRegion
          caption={t("summary.allocation.donut.tableCaption")}
          className="min-w-56 flex-1 [&_td]:text-end [&_td]:tabular-nums"
        >
          <thead>
            <tr>
              <th scope="col">{t("summary.allocation.donut.group")}</th>
              <th scope="col" className="text-end">
                {t("summary.allocation.weight")}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                <th scope="row" className="font-normal">
                  <span className="inline-flex items-center gap-2">
                    <Swatch color={row.color} />
                    {row.label}
                  </span>
                </th>
                <td>{row.percent}</td>
              </tr>
            ))}
          </tbody>
        </TableRegion>
      </div>
    </section>
  );
}
