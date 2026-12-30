import { useId, useState, type CSSProperties, type Key } from "react";
import { useTranslation } from "react-i18next";
import {
  Pie,
  PieChart,
  Sector,
  Tooltip,
  type PieSectorShapeProps,
} from "recharts";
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
  restColor,
  restKey,
  targetWeights,
  unallocatedKey,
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
import type { TargetAllocation, ValuationDto } from "./types";

type GroupBy = "asset" | "category";

const popDistance = 9;

function popStyle(midAngle: number) {
  const radians = (-midAngle * Math.PI) / 180;
  return {
    "--pop-x": `${(Math.cos(radians) * popDistance).toFixed(2)}px`,
    "--pop-y": `${(Math.sin(radians) * popDistance).toFixed(2)}px`,
  } as CSSProperties;
}

export function AllocationDonut({
  valuation,
  target,
}: {
  valuation: ValuationDto;
  target?: TargetAllocation;
}) {
  const { t } = useTranslation();
  const id = useId();
  const motion = useChartEntryMotion();
  const hidden = useAmountsHidden();
  const [groupBy, setGroupBy] = useState<GroupBy>("asset");
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const slices = rankSlices(
    target !== undefined
      ? targetWeights(target, valuation, groupBy === "category")
      : groupBy === "asset"
        ? assetWeights(valuation)
        : categoryWeights(valuation),
  );
  const labelOf = (slice: Slice) => {
    if (slice.key === restKey) {
      return t("summary.allocation.rest");
    }
    if (slice.key === unallocatedKey) {
      return t("summary.target.unallocated");
    }
    if (groupBy === "category") {
      return t(`summary.categories.${categoryOf(slice.key)}`);
    }
    return slice.key === cashAsset ? t("summary.kpi.cash") : slice.key;
  };
  const rows = slices.map((slice) => ({
    ...slice,
    color: slice.key === unallocatedKey ? restColor : slice.color,
    label: labelOf(slice),
    percent: formatPercent(weightText(slice.basisPoints)),
  }));
  const total = valuation.total_value ?? valuation.priced_value;
  const largest = rows.at(0);
  const active = rows.find((row) => row.key === activeKey);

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
          <PieChart
            width={208}
            height={208}
            accessibilityLayer={false}
            className="allocation-chart"
          >
            <Pie
              data={rows.map((row) => ({ ...row, fill: row.color }))}
              dataKey="basisPoints"
              nameKey="label"
              innerRadius={64}
              outerRadius={94}
              shape={({
                key,
                ...props
              }: PieSectorShapeProps & { key?: Key | null }) => (
                <Sector
                  key={key}
                  {...props}
                  className="allocation-sector"
                  data-active={
                    rows.at(props.index)?.key === activeKey ? "" : undefined
                  }
                  style={popStyle(props.midAngle ?? 0)}
                />
              )}
              onMouseEnter={(_, index) => {
                setActiveKey(rows.at(index)?.key ?? null);
              }}
              onMouseLeave={() => {
                setActiveKey(null);
              }}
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
            {active !== undefined ? (
              <span className="flex flex-col">
                <span>{active.label}</span>
                <span className="tabular-nums">{active.percent}</span>
              </span>
            ) : hidden || target !== undefined ? (
              "100%"
            ) : (
              <Amount value={total} kind="usd" />
            )}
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
                  <button
                    type="button"
                    className="inline-flex items-center gap-2 rounded-sm"
                    onFocus={() => {
                      setActiveKey(row.key);
                    }}
                    onBlur={() => {
                      setActiveKey(null);
                    }}
                    onPointerEnter={() => {
                      setActiveKey(row.key);
                    }}
                    onPointerLeave={() => {
                      setActiveKey(null);
                    }}
                  >
                    <Swatch color={row.color} />
                    {row.label}
                  </button>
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
