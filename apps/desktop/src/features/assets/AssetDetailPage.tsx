import { lazy, Suspense, useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { cn } from "cn";
import { errorMessageKey } from "@/app/errors";
import type { HoldingDto } from "@/app/types";
import { Amount } from "@/components/Amount";
import { CategoryBadge } from "@/components/CategoryBadge";
import { ChangeCue } from "@/components/ChangeCue";
import { SegmentedChoice } from "@/components/charts";
import { Skeleton } from "@/components/Skeleton";
import { TableRegion } from "@/components/TableRegion";
import {
  formatDateTime,
  formatPercent,
  formatPrice,
  formatSignedPercent,
  signOf,
} from "@/lib/format";
import {
  assetChartQueryOptions,
  assetMarketStatsQueryOptions,
  summaryQueryOptions,
  valuationQueryOptions,
  type AssetChartPeriod,
  type AssetMarketStatsDto,
  type CostBasisPointDto,
} from "./api";
import { chartPeriods, readStoredChartPeriod, storeChartPeriod } from "./prefs";

const AssetPriceChart = lazy(async () => ({
  default: (await import("./AssetPriceChart")).AssetPriceChart,
}));

const detailRoute = getRouteApi("/assets/$symbol");

function Breadcrumbs({ symbol }: { symbol: string }) {
  const { t } = useTranslation();
  return (
    <nav aria-label={t("assets.breadcrumbs")} className="breadcrumbs text-sm">
      <ol className="flex flex-wrap items-center gap-2">
        <li>
          <Link
            to="/assets"
            activeOptions={{ exact: true }}
            className="text-link underline underline-offset-4"
          >
            {t("nav.assets")}
          </Link>
        </li>
        <li>
          <Link
            to="/assets/$symbol"
            params={{ symbol }}
            aria-current="page"
            className="font-semibold underline underline-offset-4"
          >
            {symbol}
          </Link>
        </li>
      </ol>
    </nav>
  );
}

function ChangeFigure({
  label,
  value,
}: {
  label: string;
  value: string | null;
}) {
  const sign = value === null ? "zero" : signOf(value);
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd
        className={cn(
          "tabular-nums",
          sign === "positive" && "text-gain",
          sign === "negative" && "text-loss",
        )}
      >
        {value === null ? "—" : formatSignedPercent(value)}
      </dd>
    </div>
  );
}

function MarketHeader({
  symbol,
  holding,
  stats,
}: {
  symbol: string;
  holding?: HoldingDto;
  stats?: AssetMarketStatsDto;
}) {
  const { t } = useTranslation();
  const price = stats?.last_price ?? holding?.price ?? null;
  const pricedAt = stats?.priced_at ?? holding?.priced_at ?? null;
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="flex flex-wrap items-center gap-2 text-2xl font-semibold">
          {symbol}
          {holding?.category ? <CategoryBadge code={holding.category} /> : null}
        </h2>
        <p className="flex flex-wrap items-baseline gap-2">
          <span className="text-xl tabular-nums">
            {price === null ? (
              t("summary.holdings.unpriced")
            ) : (
              <ChangeCue value={price}>{formatPrice(price)}</ChangeCue>
            )}
          </span>
          {pricedAt === null ? null : (
            <span className="text-xs text-muted-foreground">
              {t("summary.holdings.stale", { time: formatDateTime(pricedAt) })}
            </span>
          )}
        </p>
      </div>
      <dl className="grid grid-cols-3 gap-6">
        <ChangeFigure
          label={t("assets.market.change24h")}
          value={stats?.change_24h ?? null}
        />
        <ChangeFigure
          label={t("assets.market.change7d")}
          value={stats?.change_7d ?? null}
        />
        <ChangeFigure
          label={t("assets.market.change30d")}
          value={stats?.change_30d ?? null}
        />
      </dl>
    </header>
  );
}

function PositionCard({
  holding,
  averageCost,
}: {
  holding?: HoldingDto;
  averageCost: string | null;
}) {
  const { t } = useTranslation();
  const id = useId();
  const figures = holding
    ? [
        {
          key: "quantity",
          label: t("summary.holdings.quantity"),
          value: <Amount value={holding.quantity} kind="quantity" />,
        },
        {
          key: "averageCost",
          label: t("summary.holdings.averageCost"),
          value: <Amount value={averageCost} kind="usd" />,
        },
        {
          key: "value",
          label: t("summary.holdings.value"),
          value: <Amount value={holding.value} kind="usd" />,
        },
        {
          key: "weight",
          label: t("summary.holdings.weight"),
          value: holding.weight === null ? "—" : formatPercent(holding.weight),
        },
        {
          key: "unrealized",
          label: t("summary.holdings.unrealized"),
          value: <Amount value={holding.unrealized_pnl} kind="signedUsd" />,
        },
      ]
    : [];
  return (
    <article
      aria-labelledby={id}
      className="flex flex-col gap-4 rounded-xl border bg-card p-5 text-sm text-card-foreground"
    >
      <h2 id={id} className="text-base font-medium">
        {t("assets.position.title")}
      </h2>
      {holding ? (
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-5">
          {figures.map((figure) => (
            <div key={figure.key} className="flex flex-col gap-0.5">
              <dt className="text-xs text-muted-foreground">{figure.label}</dt>
              <dd className="tabular-nums">{figure.value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-muted-foreground">{t("assets.position.notHeld")}</p>
      )}
    </article>
  );
}

function tradeTypeLabel(t: TFunction, trade: CostBasisPointDto) {
  if (trade.event_type === "SWAP" && trade.swap_role !== null) {
    return t(
      trade.swap_role === "incoming"
        ? "assets.trades.swapIn"
        : "assets.trades.swapOut",
      { asset: trade.counter_asset ?? "—" },
    );
  }
  return t(`events.types.${trade.event_type}` as "events.types.BUY");
}

function TradesTable({
  symbol,
  trades,
}: {
  symbol: string;
  trades: CostBasisPointDto[];
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-2">
      <TableRegion
        caption={t("assets.trades.caption", { asset: symbol })}
        className="[&_table]:min-w-[44rem] [&_table]:tabular-nums"
      >
        <thead>
          <tr>
            <th scope="col">{t("assets.trades.time")}</th>
            <th scope="col">{t("assets.trades.type")}</th>
            <th scope="col" className="text-end">
              {t("summary.holdings.quantity")}
            </th>
            <th scope="col" className="text-end">
              {t("summary.holdings.price")}
            </th>
            <th scope="col" className="text-end">
              {t("assets.trades.averageAfter")}
            </th>
            <th scope="col" className="text-end">
              {t("assets.trades.heldAfter")}
            </th>
          </tr>
        </thead>
        <tbody>
          {trades.length === 0 ? (
            <tr>
              <td colSpan={6} className="text-muted-foreground">
                {t("assets.trades.empty")}
              </td>
            </tr>
          ) : (
            [...trades].reverse().map((trade) => (
              <tr key={trade.seq}>
                <th scope="row" className="font-normal">
                  <Link
                    to="/events/$seq"
                    params={{ seq: trade.seq }}
                    className="text-link underline underline-offset-4"
                  >
                    {formatDateTime(trade.occurred_at)}
                  </Link>
                </th>
                <td className="[overflow-wrap:anywhere]">
                  {tradeTypeLabel(t, trade)}
                </td>
                <td className="text-end">
                  <Amount value={trade.quantity} kind="quantity" />
                </td>
                <td className="text-end">
                  <Amount value={trade.price_usd} kind="usd" />
                </td>
                <td className="text-end">
                  <Amount value={trade.average_cost} kind="usd" />
                </td>
                <td className="text-end">
                  <Amount value={trade.held_quantity} kind="quantity" />
                </td>
              </tr>
            ))
          )}
        </tbody>
      </TableRegion>
      <Link
        to="/events"
        search={{ asset: symbol }}
        className="w-fit text-sm text-link underline underline-offset-4"
      >
        {t("assets.trades.allEvents", { asset: symbol })}
      </Link>
    </div>
  );
}

export function AssetDetailPage() {
  const { t } = useTranslation();
  const { symbol } = detailRoute.useParams();
  const chartId = useId();
  const [period, setPeriod] = useState<AssetChartPeriod>(readStoredChartPeriod);
  const summary = useQuery(summaryQueryOptions);
  const valuation = useQuery(valuationQueryOptions);
  const stats = useQuery(assetMarketStatsQueryOptions);
  const chart = useQuery(assetChartQueryOptions(symbol, period));
  const holding = valuation.data?.holdings.find(
    (entry) => entry.asset === symbol,
  );
  const averageCost =
    summary.data?.positions.find((position) => position.asset === symbol)
      ?.average_cost ?? null;
  const chartTitle = t("assets.chart.title", { asset: symbol });
  return (
    <div className="flex flex-col gap-6">
      <Breadcrumbs symbol={symbol} />
      <MarketHeader
        symbol={symbol}
        holding={holding}
        stats={stats.data?.find((entry) => entry.asset === symbol)}
      />
      <PositionCard holding={holding} averageCost={averageCost} />
      <section
        aria-labelledby={chartId}
        aria-busy={chart.isPending}
        className="chart-section flex flex-col gap-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id={chartId} className="text-lg font-medium">
            {chartTitle}
          </h2>
          <SegmentedChoice
            legend={t("assets.chart.period")}
            value={period}
            onChange={(next) => {
              setPeriod(next);
              storeChartPeriod(next);
            }}
            options={chartPeriods.map((value) => ({
              value,
              label: t(`assets.chart.periods.${value}`),
            }))}
          />
        </div>
        {chart.error ? (
          <p role="alert" className="text-sm text-muted-foreground">
            {t(errorMessageKey(chart.error))}
          </p>
        ) : chart.data === undefined ? (
          <Skeleton className="h-80 w-full" />
        ) : (
          <Suspense fallback={<Skeleton className="h-80 w-full" />}>
            <AssetPriceChart chart={chart.data} title={chartTitle} />
          </Suspense>
        )}
      </section>
      {chart.data === undefined ? null : (
        <TradesTable symbol={symbol} trades={chart.data.trades} />
      )}
    </div>
  );
}
