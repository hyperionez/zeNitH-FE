import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Eye, EyeOff, Info } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "cn";
import { setAmountsHidden, useAmountsHidden } from "@/app/privacy";
import { Amount } from "@/components/Amount";
import { ChangeCue } from "@/components/ChangeCue";
import { useSpotlight } from "@/components/useSpotlight";
import { Button } from "@/components/ui/button";
import { formatSignedPercent, signOf } from "@/lib/format";
import { useCountUp } from "./countUp";
import { Sparkline } from "./Sparkline";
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

type Roll = ReturnType<typeof useCountUp>;

function TotalValue({
  valuation,
  performance,
  roll,
}: {
  valuation: ValuationDto;
  performance?: PerformanceOverviewDto;
  roll: Roll;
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
          <Amount value={value} kind="usd" transform={roll} />
        </ChangeCue>
      </span>
      {note === null ? null : (
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Info className="size-3.5 shrink-0" />
          {note}
        </span>
      )}
      {performance === undefined ? null : (
        <Sparkline
          daily={performance.daily}
          hidden={hidden}
          label={t("summary.kpi.sinceRangeStart")}
        />
      )}
    </>
  );
}

function DayPnl({
  performance,
  roll,
}: {
  performance?: PerformanceOverviewDto;
  roll: Roll;
}) {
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
          <Amount value={day.change_usd} kind="signedUsd" transform={roll} />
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

function revealSection(id: string) {
  const section = document.getElementById(id);
  if (section === null) {
    return;
  }
  section.focus({ preventScroll: true });
  if ("scrollIntoView" in section) {
    const smooth =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: no-preference)").matches;
    section.scrollIntoView({
      behavior: smooth ? "smooth" : "auto",
      block: "start",
    });
  }
}

export const sectionIds = {
  holdings: "overview-holdings",
  performance: "overview-performance",
};

export function OverviewKpis({
  valuation,
  performance,
}: {
  valuation: ValuationDto;
  performance?: PerformanceOverviewDto;
}) {
  const { t } = useTranslation();
  const hidden = useAmountsHidden();
  const roll = useCountUp(hidden);
  const spotlight = useSpotlight();
  const tiles: {
    key: string;
    label: string;
    target: string | null;
    body: ReactNode;
  }[] = [
    {
      key: "total",
      label: t("summary.kpi.totalValue"),
      target: sectionIds.holdings,
      body: (
        <TotalValue
          valuation={valuation}
          performance={performance}
          roll={roll}
        />
      ),
    },
    {
      key: "day",
      label: t("summary.kpi.pnl24h"),
      target: sectionIds.performance,
      body: <DayPnl performance={performance} roll={roll} />,
    },
    {
      key: "unrealized",
      label: t("summary.kpi.unrealizedPnl"),
      target: sectionIds.holdings,
      body: (
        <>
          <span className="text-2xl font-medium">
            <Amount
              value={valuation.unrealized_pnl}
              kind="signedUsd"
              transform={roll}
            />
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
      target: null,
      body: (
        <span className="text-2xl font-medium">
          <Amount
            value={valuation.realized_pnl}
            kind="signedUsd"
            transform={roll}
          />
        </span>
      ),
    },
  ];
  return (
    <div
      className="zenith-card zenith-card--spotlight overview-kpis"
      onPointerMove={spotlight}
    >
      <div className="flex justify-end px-2 pt-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-pressed={hidden}
          onClick={() => {
            setAmountsHidden(!hidden);
          }}
        >
          {hidden ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
          {t("privacy.toggle")}
        </Button>
      </div>
      <div className="overview-kpi-grid">
        {tiles.map((tile) => {
          const content = (
            <>
              <span className="text-sm text-muted-foreground">
                {tile.label}
              </span>{" "}
              {tile.body}
            </>
          );
          const target = tile.target;
          return target === null ? (
            <Link key={tile.key} to="/events" className="overview-kpi">
              {content}
            </Link>
          ) : (
            <button
              key={tile.key}
              type="button"
              className="overview-kpi"
              onClick={() => {
                revealSection(target);
              }}
            >
              {content}
            </button>
          );
        })}
      </div>
    </div>
  );
}
