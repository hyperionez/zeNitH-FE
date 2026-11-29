import { useTranslation } from "react-i18next";
import { InsightCard } from "./InsightCard";

export function MarketIntelCard() {
  const { t } = useTranslation();
  return (
    <InsightCard
      title={t("summary.intel.title")}
      badge={
        <span className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground">
          {t("summary.intel.soon")}
        </span>
      }
      data={true}
    >
      {() => (
        <div className="flex flex-col gap-3">
          <p className="text-muted-foreground">{t("summary.intel.body")}</p>
          <div aria-hidden="true" className="flex flex-col gap-2">
            {[0, 1, 2].map((line) => (
              <span
                key={line}
                className="block h-8 rounded-md border border-dashed"
              />
            ))}
          </div>
        </div>
      )}
    </InsightCard>
  );
}
