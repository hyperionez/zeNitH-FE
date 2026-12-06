import { useId } from "react";
import { useTranslation } from "react-i18next";
import { errorMessageKey } from "@/app/errors";
import { categoryOf } from "@/components/CategoryBadge";
import { Button } from "@/components/ui/button";
import { formatList } from "@/lib/format";
import { useClassifyOtherCategories } from "./api";

export function CategoryFallback({ blocked }: { blocked: boolean }) {
  const { t } = useTranslation();
  const id = useId();
  const classify = useClassifyOtherCategories();
  const report = classify.data;

  return (
    <div className="flex flex-col gap-2">
      <h3 id={`${id}-title`} className="font-medium">
        {t("settings.ai.categoryTitle")}
      </h3>
      <p id={`${id}-hint`} className="text-muted-foreground">
        {t("settings.ai.classifyHint")}
      </p>
      <Button
        type="button"
        variant="outline"
        className="w-fit"
        disabled={blocked || classify.isPending}
        aria-describedby={`${id}-hint${blocked ? ` ${id}-blocked` : ""}`}
        onClick={() => {
          classify.mutate();
        }}
      >
        {t("settings.ai.classify")}
      </Button>
      {blocked ? (
        <p id={`${id}-blocked`} className="text-muted-foreground">
          {t("settings.ai.classifyBlocked")}
        </p>
      ) : null}
      <p role="status">
        {report === undefined
          ? classify.isError
            ? `${t("settings.ai.classifyFailed")} ${t(errorMessageKey(classify.error))}`
            : null
          : report.classified.length === 0 && report.still_other.length === 0
            ? t("settings.ai.nothingToClassify")
            : [
                report.classified.length === 0
                  ? null
                  : t("settings.ai.classified", {
                      count: report.classified.length,
                      list: formatList(
                        report.classified.map(
                          ({ asset, category }) =>
                            `${asset} → ${t(`summary.categories.${categoryOf(category)}`)}`,
                        ),
                      ),
                    }),
                report.still_other.length === 0
                  ? null
                  : t("settings.ai.stillOther", {
                      count: report.still_other.length,
                    }),
              ]
                .filter(Boolean)
                .join(" ")}
      </p>
    </div>
  );
}
