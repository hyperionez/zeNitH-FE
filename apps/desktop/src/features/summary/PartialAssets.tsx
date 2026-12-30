import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { formatDay } from "@/lib/format";
import type { AssetPartialSummary, PartialCause } from "./partialCauses";

export function CauseList({
  causes,
  limit = causes.length,
}: {
  causes: PartialCause[];
  limit?: number;
}) {
  const { t } = useTranslation();
  if (causes.length === 0) {
    return null;
  }
  const describe = ({ asset, reason, closeDay, ageDays }: PartialCause) => {
    if (reason === "held_at_cost") {
      return t("summary.performance.causeHeldAtCost", { asset });
    }
    return closeDay === null || ageDays === null
      ? t("summary.performance.causeCarriedUnknown", { asset })
      : t("summary.performance.causeCarried", {
          asset,
          day: formatDay(closeDay),
          count: ageDays,
        });
  };
  const hidden = causes.length - limit;
  return (
    <ul className="flex max-w-80 flex-col text-muted-foreground [overflow-wrap:anywhere]">
      {causes.slice(0, limit).map((cause) => (
        <li key={cause.asset}>{describe(cause)}</li>
      ))}
      {hidden > 0 ? (
        <li>{t("summary.performance.causeMore", { count: hidden })}</li>
      ) : null}
    </ul>
  );
}

export function PartialAssetSummary({
  assets,
  onFix,
}: {
  assets: AssetPartialSummary[];
  onFix?: (asset: string) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  if (assets.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-col gap-1 text-sm">
      <h3 id={id} className="font-medium">
        {t("summary.performance.causesTitle")}
      </h3>
      <ul aria-labelledby={id} className="flex flex-col divide-y">
        {assets.map((entry) => (
          <li
            key={entry.asset}
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2"
          >
            <div className="flex min-w-0 flex-1 flex-col gap-0.5 [overflow-wrap:anywhere]">
              <span className="font-medium">{entry.asset}</span>
              <span className="text-muted-foreground">
                {t("summary.performance.causeDays", { count: entry.days })}
                {" · "}
                {t(
                  entry.dominant === "held_at_cost"
                    ? "summary.performance.dominantHeldAtCost"
                    : "summary.performance.dominantCarried",
                )}
              </span>
              {entry.awaitingTodayClose ? (
                <span className="text-muted-foreground">
                  {t("summary.performance.todayClose")}
                </span>
              ) : null}
            </div>
            {onFix === undefined ? null : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label={t("summary.performance.fixAsset", {
                  asset: entry.asset,
                })}
                onClick={() => {
                  onFix(entry.asset);
                }}
              >
                {t("summary.quality.fix")}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
