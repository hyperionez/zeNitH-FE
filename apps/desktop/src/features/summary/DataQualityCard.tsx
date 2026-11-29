import { useQuery } from "@tanstack/react-query";
import { CircleCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatDateTime, formatPrice } from "@/lib/format";
import { priceCoverageQueryOptions } from "./api";
import { CoinIdDialog } from "./CoinIdDialog";
import { InsightCard } from "./InsightCard";
import type { AssetCoverageDto, MarketRefreshDto } from "./types";

function StatusText({ coverage }: { coverage: AssetCoverageDto }) {
  const { t } = useTranslation();
  if (coverage.status === "gaps") {
    return <>{t("summary.quality.gaps", { count: coverage.missing_days })}</>;
  }
  if (coverage.status === "ok") {
    return null;
  }
  return <>{t(`summary.quality.${coverage.status}`)}</>;
}

function ProblemRow({
  coverage,
  report,
  onFixed,
}: {
  coverage: AssetCoverageDto;
  report?: MarketRefreshDto;
  onFixed: () => void;
}) {
  const { t } = useTranslation();
  const outcome = report?.prices.find(
    (entry) => entry.asset === coverage.asset,
  )?.outcome;
  const candidates =
    outcome?.status === "needs_coin_id" ? outcome.candidates : [];
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="font-medium">
          {coverage.asset}
          <span className="font-normal text-loss">
            {" · "}
            <StatusText coverage={coverage} />
          </span>
        </span>
        <span className="text-muted-foreground">
          {t("summary.quality.source")}:{" "}
          {t(`summary.quality.${coverage.source}`)}
          {" · "}
          {t("summary.quality.token")}:{" "}
          {coverage.coin_id === null ? (
            t("summary.quality.noCoinId")
          ) : (
            <span className="font-mono">{coverage.coin_id}</span>
          )}
        </span>
        {coverage.stored_close !== null &&
        coverage.stored_close_hour !== null ? (
          <span className="text-muted-foreground">
            {t("summary.quality.lastClose", {
              price: formatPrice(coverage.stored_close),
              time: formatDateTime(coverage.stored_close_hour),
            })}
          </span>
        ) : null}
      </div>
      <CoinIdDialog
        asset={coverage.asset}
        candidates={candidates}
        onSaved={onFixed}
        label={t("summary.quality.fix")}
      />
    </li>
  );
}

export function DataQualityCard({
  report,
  onFixed,
}: {
  report?: MarketRefreshDto;
  onFixed: () => void;
}) {
  const { t } = useTranslation();
  const coverage = useQuery(priceCoverageQueryOptions);
  return (
    <InsightCard
      title={t("summary.quality.title")}
      data={coverage.data}
      error={coverage.error}
    >
      {(data) => {
        const problems = data.filter(
          (entry) => (entry.held || entry.targeted) && entry.status !== "ok",
        );
        if (problems.length === 0) {
          return (
            <p className="flex items-center gap-1.5 text-muted-foreground">
              <CircleCheck className="size-4 shrink-0 text-gain" />
              {t("summary.quality.allGood")}
            </p>
          );
        }
        return (
          <ul className="flex flex-col divide-y">
            {problems.map((entry) => (
              <ProblemRow
                key={entry.asset}
                coverage={entry}
                report={report}
                onFixed={onFixed}
              />
            ))}
          </ul>
        );
      }}
    </InsightCard>
  );
}
