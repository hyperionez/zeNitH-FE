import { useId } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { cn } from "cn";
import { Amount } from "@/components/Amount";
import { formatSignedPercent, signOf } from "@/lib/format";
import { assetMarketStatsQueryOptions } from "./api";
import { InsightCard } from "./InsightCard";
import { topMovers, type Mover } from "./movers";

function MoverList({ label, movers }: { label: string; movers: Mover[] }) {
  const id = useId();
  if (movers.length === 0) {
    return null;
  }
  return (
    <section aria-labelledby={id} className="flex flex-col gap-1">
      <h3 id={id} className="text-xs font-medium text-muted-foreground">
        {label}
      </h3>
      <ul className="flex flex-col divide-y">
        {movers.map((mover) => (
          <li
            key={mover.asset}
            className="grid grid-cols-[1fr_auto_auto] items-baseline gap-3 py-2 tabular-nums"
          >
            <span className="font-medium">{mover.asset}</span>
            <span
              className={cn(
                "text-end",
                signOf(mover.change) === "positive" ? "text-gain" : "text-loss",
              )}
            >
              {formatSignedPercent(mover.change)}
            </span>
            <Amount
              value={mover.pnl}
              kind="signedUsd"
              className="min-w-24 text-end"
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function TopMovers() {
  const { t } = useTranslation();
  const stats = useQuery(assetMarketStatsQueryOptions);
  return (
    <InsightCard
      title={t("summary.movers.title")}
      data={stats.data}
      error={stats.error}
    >
      {(data) => {
        const { gainers, losers } = topMovers(data);
        if (gainers.length === 0 && losers.length === 0) {
          return (
            <p className="text-muted-foreground">{t("summary.movers.empty")}</p>
          );
        }
        return (
          <div className="flex flex-col gap-4">
            <MoverList label={t("summary.movers.gainers")} movers={gainers} />
            <MoverList label={t("summary.movers.losers")} movers={losers} />
          </div>
        );
      }}
    </InsightCard>
  );
}
