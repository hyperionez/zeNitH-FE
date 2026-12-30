import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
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
  previewing = false,
  onExitPreview,
}: {
  valuation: ValuationDto;
  settings?: MarketSettingsDto;
  previewing?: boolean;
  onExitPreview?: () => void;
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
      className="chart-section zenith-card flex flex-col gap-8 p-5"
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
      {previewing && stored !== undefined ? (
        <p className="measure-pill">
          {t("summary.allocation.previewing")}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onExitPreview}
          >
            {t("summary.allocation.backToActual")}
          </Button>
        </p>
      ) : null}
      <AllocationDonut
        valuation={valuation}
        target={previewing ? stored : undefined}
      />
    </section>
  );
}
