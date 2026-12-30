import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSplash } from "@/app/splash/SplashContext";
import {
  readAutoSkipSplash,
  readSplashStyle,
  useReducedMotion,
  writeAutoSkipSplash,
  writeSplashStyle,
} from "@/app/splash/preferences";
import { SegmentedChoice } from "@/components/charts";
import { Switch } from "@/components/Switch";
import { Button } from "@/components/ui/button";

export function SplashSettings() {
  const { t } = useTranslation();
  const { active, replay } = useSplash();
  const reducedMotion = useReducedMotion();
  const reasonId = useId();
  const [style, setStyle] = useState(readSplashStyle);
  const [autoSkip, setAutoSkip] = useState(readAutoSkipSplash);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <span aria-hidden="true" className="font-medium">
          {t("splash.settings.style")}
        </span>
        <SegmentedChoice
          legend={t("splash.settings.style")}
          value={style}
          onChange={(next) => {
            writeSplashStyle(next);
            setStyle(next);
          }}
          options={[
            { value: "toon", label: t("splash.settings.toon") },
            { value: "minimal", label: t("splash.settings.minimal") },
          ]}
        />
      </div>
      <Switch
        checked={autoSkip}
        label={t("splash.settings.autoSkip")}
        hint={t("splash.settings.autoSkipHint")}
        onChange={(next) => {
          writeAutoSkipSplash(next);
          setAutoSkip(next);
        }}
      />
      <Button
        type="button"
        variant="outline"
        className="w-fit"
        disabled={active || reducedMotion}
        aria-describedby={reducedMotion ? reasonId : undefined}
        onClick={replay}
      >
        {t("splash.settings.replay")}
      </Button>
      {reducedMotion ? (
        <p id={reasonId} className="text-xs text-muted-foreground">
          {t("splash.settings.replayReduced")}
        </p>
      ) : null}
    </div>
  );
}
