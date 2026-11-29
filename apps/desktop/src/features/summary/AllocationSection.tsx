import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { AllocationDonut } from "./AllocationDonut";
import { normalizeTarget } from "./allocation";
import { TargetEditor } from "./TargetEditor";
import type {
  BacktestWindowInput,
  MarketSettingsDto,
  ValuationDto,
} from "./types";

export function AllocationSection({
  valuation,
  settings,
}: {
  valuation: ValuationDto;
  settings?: MarketSettingsDto;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [span, setSpan] = useState<BacktestWindowInput>("days90");
  const stored =
    settings === undefined
      ? undefined
      : normalizeTarget(settings.target_allocation);

  return (
    <section
      aria-labelledby={`${id}-title`}
      className="chart-section flex flex-col gap-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={`${id}-title`} className="text-lg font-medium">
          {t("summary.allocation.title")}
        </h2>
        {stored === undefined ? null : (
          <TargetEditor
            stored={stored}
            valuation={valuation}
            span={span}
            onSpanChange={setSpan}
          />
        )}
      </div>
      <AllocationDonut valuation={valuation} />
    </section>
  );
}
