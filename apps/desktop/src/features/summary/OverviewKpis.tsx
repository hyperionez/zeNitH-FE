import { Fragment, type ReactNode } from "react";
import { Info } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "cn";
import { setAmountsHidden, useAmountsHidden } from "@/app/privacy";
import { Amount } from "@/components/Amount";
import { ChangeCue } from "@/components/ChangeCue";
import { formatSignedPercent, signOf } from "@/lib/format";
import type { PerformanceOverviewDto, ValuationDto } from "./types";

const signColors = {
  positive: "text-gain",
  negative: "text-loss",
  zero: undefined,
};

function SignedPercent({ value }: { value: string | null }) {
  if (value === null) {
    return null;
  }
  return (
    <span className={cn("tabular-nums", signColors[signOf(value)])}>
      {formatSignedPercent(value)}
    </span>
  );
}

function TotalValue({
  valuation,
  performance,
}: {
  valuation: ValuationDto;
  performance?: PerformanceOverviewDto;
}) {
  const { t } = useTranslation();
  const hidden = useAmountsHidden();
  const value =
    performance?.value_now ?? valuation.total_value ?? valuation.priced_value;
  const note =
    performance === undefined
      ? valuation.is_partial
        ? t("summary.headline.partial", {
            count: valuation.unpriced_assets.length,
          })
        : null
      : performance.held_at_cost.length > 0
        ? t("summary.kpi.atCost", { count: performance.held_at_cost.length })
        : null;
  return (
    <>
      <span className="text-3xl font-medium tracking-tight">
        <ChangeCue value={value} quiet={hidden}>
          <Amount value={value} kind="usd" />
        </ChangeCue>
      </span>
      {note === null ? null : (
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Info className="size-3.5 shrink-0" />
          {note}
        </span>
      )}
    </>
  );
}

function DayPnl({ performance }: { performance?: PerformanceOverviewDto }) {
  const { t } = useTranslation();
  const day = performance?.periods.find((entry) => entry.period === "day");
  if (day === undefined) {
    return <span className="text-2xl font-medium">—</span>;
  }
  const flowFree =
    day.net_flow_usd !== null && signOf(day.net_flow_usd) === "zero";
  return (
    <>
      <span className="text-2xl font-medium">
        {flowFree ? (
          <Amount value={day.change_usd} kind="signedUsd" />
        ) : (
          <SignedPercent value={day.time_weighted_return} />
        )}
      </span>
      <span className="text-xs text-muted-foreground">
        {flowFree ? (
          <SignedPercent value={day.time_weighted_return} />
        ) : (
          t("summary.kpi.returnOnly")
        )}
      </span>
    </>
  );
}

export function OverviewKpis({
  valuation,
  performance,
}: {
  valuation: ValuationDto;
  performance?: PerformanceOverviewDto;
}) {
  const { t } = useTranslation();
  const hidden = useAmountsHidden();
  const tiles: { key: string; label: string; body: ReactNode }[] = [
    {
      key: "total",
      label: t("summary.kpi.totalValue"),
      body: <TotalValue valuation={valuation} performance={performance} />,
    },
    {
      key: "day",
      label: t("summary.kpi.pnl24h"),
      body: <DayPnl performance={performance} />,
    },
    {
      key: "unrealized",
      label: t("summary.kpi.unrealizedPnl"),
      body: (
        <>
          <span className="text-2xl font-medium">
            <Amount value={valuation.unrealized_pnl} kind="signedUsd" />
          </span>
          {valuation.unrealized_pnl_ratio === null ? null : (
            <span className="text-xs text-muted-foreground">
              {t("summary.kpi.ofCost", {
                ratio: formatSignedPercent(valuation.unrealized_pnl_ratio),
              })}
            </span>
          )}
        </>
      ),
    },
    {
      key: "realized",
      label: t("summary.kpi.realizedPnl"),
      body: (
        <span className="text-2xl font-medium">
          <Amount value={valuation.realized_pnl} kind="signedUsd" />
        </span>
      ),
    },
  ];
  return (
    <button
      type="button"
      aria-pressed={hidden}
      onClick={() => {
        setAmountsHidden(!hidden);
      }}
      className="grid w-full divide-y border-y text-start transition-colors hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-offset-2 aria-pressed:bg-accent/40 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-[1.4fr_1fr_1fr_1fr] lg:divide-x"
    >
      <span className="sr-only">{t("privacy.toggle")}</span>
      {tiles.map((tile) => (
        <Fragment key={tile.key}>
          {" "}
          <span className="flex flex-col gap-1 px-4 py-4">
            <span className="text-sm text-muted-foreground">{tile.label}</span>{" "}
            {tile.body}
          </span>
        </Fragment>
      ))}
    </button>
  );
}
