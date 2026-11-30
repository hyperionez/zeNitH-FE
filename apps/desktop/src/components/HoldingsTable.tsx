import { Link } from "@tanstack/react-router";
import { Clock } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useAmountsHidden } from "@/app/privacy";
import { Amount } from "@/components/Amount";
import { ChangeCue } from "@/components/ChangeCue";
import { TableRegion } from "@/components/TableRegion";
import { formatDateTime, formatPercent, formatPrice } from "@/lib/format";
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

function HoldingRow({
  holding,
  averageCost,
  hidden,
}: {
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
      </td>
      <td className="text-end">
        <ChangeCue value={holding.unrealized_pnl} quiet={hidden}>
          <Amount value={holding.unrealized_pnl} kind="signedUsd" />
        </ChangeCue>
      </td>
    </tr>
  );
}

export function HoldingsTable({
  valuation,
  positions,
  limit,
}: {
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
  return (
    <div className="flex flex-col gap-2">
      <TableRegion
        caption={t("summary.holdings.caption")}
        className="[&_table]:min-w-[52rem] [&_table]:table-fixed [&_table]:tabular-nums [&_td]:align-top [&_th]:align-top"
      >
        <colgroup>
          <col className="w-[22%]" />
          <col className="w-[13%]" />
          <col className="w-[14%]" />
          <col className="w-[13%]" />
          <col className="w-[13%]" />
          <col className="w-[10%]" />
          <col className="w-[15%]" />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">{t("summary.holdings.asset")}</th>
            {columns.map((column) => (
              <th key={column} scope="col" className="text-end">
                {t(`summary.holdings.${column}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {valuation.holdings.length === 0 ? (
            <tr>
              <td colSpan={7} className="text-muted-foreground">
                {t("summary.holdings.empty")}
              </td>
            </tr>
          ) : (
            valuation.holdings
              .slice(0, limit)
              .map((holding) => (
                <HoldingRow
                  key={holding.asset}
                  holding={holding}
                  averageCost={averageCosts.get(holding.asset) ?? null}
                  hidden={hidden}
                />
              ))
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
