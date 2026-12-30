import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowDown, ArrowUp, ArrowUpDown, Clock } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useAmountsHidden } from "@/app/privacy";
import { Amount } from "@/components/Amount";
import { ChangeCue } from "@/components/ChangeCue";
import { TableRegion } from "@/components/TableRegion";
import { compareDecimal } from "@/lib/decimal";
import {
  formatDateTime,
  formatPercent,
  formatPrice,
  formatSignedPercent,
  signOf,
} from "@/lib/format";
import { CategoryBadge } from "./CategoryBadge";
import type { HoldingDto, PositionDto, ValuationDto } from "@/app/types";

function PriceCell({ holding }: { holding: HoldingDto }) {
  const { t } = useTranslation();
  if (holding.price === null) {
    return (
      <span className="text-muted-foreground">
        {t("summary.holdings.unpriced")}
      </span>
    );
  }
  return (
    <span className="flex flex-col items-end">
      <ChangeCue value={holding.price}>{formatPrice(holding.price)}</ChangeCue>
      {holding.stale && holding.priced_at !== null ? (
        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
          <Clock className="size-3" />
          {t("summary.holdings.stale", {
            time: formatDateTime(holding.priced_at),
          })}
        </span>
      ) : null}
    </span>
  );
}

type SortColumn = "asset" | "price" | "value" | "weight" | "unrealized";

interface Sort {
  column: SortColumn;
  descending: boolean;
}

const sortFields = {
  price: "price",
  value: "value",
  weight: "weight",
  unrealized: "unrealized_pnl",
} as const;

const amountColumns = new Set<SortColumn>(["value", "unrealized"]);

const changeColors = {
  positive: "text-gain",
  negative: "text-loss",
  zero: undefined,
};

function sortHoldings(holdings: HoldingDto[], sort: Sort | null) {
  if (sort === null) {
    return holdings;
  }
  const direction = sort.descending ? -1 : 1;
  return [...holdings].sort((left, right) => {
    if (sort.column === "asset") {
      return direction * left.asset.localeCompare(right.asset);
    }
    const first = left[sortFields[sort.column]];
    const second = right[sortFields[sort.column]];
    if (first === null || second === null) {
      return Number(first === null) - Number(second === null);
    }
    return direction * compareDecimal(first, second);
  });
}

function nextSort(current: Sort | null, column: SortColumn): Sort | null {
  const startsDescending = column !== "asset";
  if (current?.column !== column) {
    return { column, descending: startsDescending };
  }
  return current.descending === startsDescending
    ? { column, descending: !startsDescending }
    : null;
}

function SortHeader({
  column,
  label,
  sort,
  disabled,
  onSort,
  className,
}: {
  column: SortColumn;
  label: string;
  sort: Sort | null;
  disabled: boolean;
  onSort: (column: SortColumn) => void;
  className?: string;
}) {
  const active = sort?.column === column ? sort : null;
  const Icon =
    active === null ? ArrowUpDown : active.descending ? ArrowDown : ArrowUp;
  return (
    <th
      scope="col"
      className={className}
      aria-sort={
        active === null
          ? undefined
          : active.descending
            ? "descending"
            : "ascending"
      }
    >
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          onSort(column);
        }}
        className="inline-flex min-h-6 items-center gap-1 rounded-sm disabled:opacity-60"
      >
        {label}
        <Icon aria-hidden="true" className="size-3 shrink-0" />
      </button>
    </th>
  );
}

function barPercent(weight: string) {
  const ratio = Number(weight);
  return Number.isFinite(ratio) ? Math.min(1, Math.max(0, ratio)) * 100 : 0;
}

function HoldingRow({
  weekChange,
  holding,
  averageCost,
  hidden,
}: {
  weekChange?: string | null;
  holding: HoldingDto;
  averageCost: string | null;
  hidden: boolean;
}) {
  return (
    <tr>
      <th scope="row" className="font-medium">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Link
            to="/assets/$symbol"
            params={{ symbol: holding.asset }}
            className="text-link underline underline-offset-4"
          >
            {holding.asset}
          </Link>
          {holding.category === null ? null : (
            <CategoryBadge code={holding.category} />
          )}
        </span>
      </th>
      <td className="text-end">
        <Amount value={holding.quantity} kind="quantity" />
      </td>
      <td className="text-end">
        <PriceCell holding={holding} />
      </td>
      <td className="text-end">
        <Amount value={averageCost} kind="usd" />
      </td>
      <td className="text-end">
        <ChangeCue value={holding.value} quiet={hidden}>
          <Amount value={holding.value} kind="usd" />
        </ChangeCue>
      </td>
      <td className="text-end">
        <ChangeCue value={holding.weight}>
          {holding.weight === null ? "—" : formatPercent(holding.weight)}
        </ChangeCue>
        {holding.weight === null ? null : (
          <span aria-hidden="true" className="weight-bar">
            <span
              style={{
                inlineSize: `${String(barPercent(holding.weight))}%`,
              }}
            />
          </span>
        )}
      </td>
      <td className="text-end">
        <ChangeCue value={holding.unrealized_pnl} quiet={hidden}>
          <Amount value={holding.unrealized_pnl} kind="signedUsd" />
        </ChangeCue>
      </td>
      {weekChange === undefined ? null : (
        <td
          className={`text-end max-lg:hidden ${weekChange === null ? "" : (changeColors[signOf(weekChange)] ?? "")}`}
        >
          {weekChange === null ? "—" : formatSignedPercent(weekChange)}
        </td>
      )}
    </tr>
  );
}

export function HoldingsTable({
  valuation,
  positions,
  limit,
  weekChanges,
}: {
  weekChanges?: Map<string, string | null>;
  valuation: ValuationDto;
  positions: PositionDto[];
  limit?: number;
}) {
  const { t } = useTranslation();
  const hidden = useAmountsHidden();
  const averageCosts = new Map(
    positions.map((position) => [position.asset, position.average_cost]),
  );
  const columns = [
    "quantity",
    "price",
    "averageCost",
    "value",
    "weight",
    "unrealized",
  ] as const;
  const [chosen, setSort] = useState<Sort | null>(null);
  const sort =
    chosen !== null && hidden && amountColumns.has(chosen.column)
      ? null
      : chosen;
  const sortable = (column: string): column is SortColumn =>
    column in sortFields;
  const choose = (column: SortColumn) => {
    setSort(nextSort(sort, column));
  };
  return (
    <div className="flex flex-col gap-2">
      <TableRegion
        caption={t("summary.holdings.caption")}
        className="[&_table]:min-w-[48rem] [&_table]:table-fixed [&_table]:tabular-nums [&_td]:align-top [&_tbody_th]:align-top [&_thead_th]:align-middle"
      >
        <colgroup>
          <col className="w-[21%]" />
          <col className="w-[11%]" />
          <col className="w-[14%]" />
          <col className="w-[14%]" />
          <col className="w-[13%]" />
          <col className="w-[10%]" />
          <col className="w-[17%]" />
          {weekChanges === undefined ? null : (
            <col className="w-[10%] max-lg:hidden" />
          )}
        </colgroup>
        <thead>
          <tr>
            <SortHeader
              column="asset"
              label={t("summary.holdings.asset")}
              sort={sort}
              disabled={false}
              onSort={choose}
            />
            {columns.map((column) =>
              sortable(column) ? (
                <SortHeader
                  key={column}
                  column={column}
                  label={t(`summary.holdings.${column}`)}
                  sort={sort}
                  disabled={hidden && amountColumns.has(column)}
                  onSort={choose}
                  className="text-end"
                />
              ) : (
                <th key={column} scope="col" className="text-end">
                  {t(`summary.holdings.${column}`)}
                </th>
              ),
            )}
            {weekChanges === undefined ? null : (
              <th scope="col" className="text-end max-lg:hidden">
                {t("summary.holdings.week")}
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {valuation.holdings.length === 0 ? (
            <tr>
              <td
                colSpan={columns.length + (weekChanges === undefined ? 1 : 2)}
                className="text-muted-foreground"
              >
                {t("summary.holdings.empty")}
              </td>
            </tr>
          ) : (
            sortHoldings(valuation.holdings.slice(0, limit), sort).map(
              (holding) => (
                <HoldingRow
                  key={holding.asset}
                  holding={holding}
                  averageCost={averageCosts.get(holding.asset) ?? null}
                  hidden={hidden}
                  weekChange={
                    weekChanges === undefined
                      ? undefined
                      : (weekChanges.get(holding.asset) ?? null)
                  }
                />
              ),
            )
          )}
        </tbody>
      </TableRegion>
      {valuation.dust_count > 0 ? (
        <p className="text-sm text-muted-foreground">
          {t("summary.holdings.dust", { count: valuation.dust_count })}{" "}
          {t("summary.holdings.dustTotal")}{" "}
          <Amount value={valuation.dust_value} kind="usd" />
        </p>
      ) : null}
    </div>
  );
}
