import { useRef } from "react";
import { Pause, Play } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  toggledOverride,
  transitionColorScheme,
  useColorScheme,
  type ColorScheme,
} from "@/app/theme";
import { SegmentedChoice } from "@/components/charts";
import { Button } from "@/components/ui/button";
import type { MedallionStyle } from "./HeroMedallion";

export function StudioDock({
  style,
  onStyleChange,
  paused,
  motionLocked,
  onTogglePause,
}: {
  style: MedallionStyle;
  onStyleChange: (next: MedallionStyle) => void;
  paused: boolean;
  motionLocked: boolean;
  onTogglePause: () => void;
}) {
  const { t } = useTranslation();
  const dockRef = useRef<HTMLDivElement>(null);
  const { stored, rendered, setOverride } = useColorScheme();

  function chooseScheme(next: ColorScheme) {
    if (next !== rendered) {
      void transitionColorScheme(dockRef.current, () => {
        setOverride(toggledOverride(stored));
      });
    }
  }

  return (
    <div
      ref={dockRef}
      role="group"
      aria-label={t("landing.studio.label")}
      className="landing-studio-dock"
    >
      <SegmentedChoice
        legend={t("landing.studio.medallion")}
        value={style}
        onChange={onStyleChange}
        options={[
          { value: "toon", label: "Toon" },
          { value: "glass", label: "Hyper-Glass" },
        ]}
      />
      <SegmentedChoice
        legend={t("landing.studio.theme")}
        value={rendered}
        onChange={chooseScheme}
        options={[
          { value: "dark", label: "Ink" },
          { value: "light", label: "Paper" },
        ]}
      />
      <Button
        type="button"
        variant="outline"
        size="icon-lg"
        className="rounded-full"
        disabled={motionLocked}
        aria-label={t(paused ? "landing.studio.play" : "landing.studio.pause")}
        title={t(paused ? "landing.studio.play" : "landing.studio.pause")}
        onClick={onTogglePause}
      >
        {paused ? <Play /> : <Pause />}
      </Button>
    </div>
  );
}
