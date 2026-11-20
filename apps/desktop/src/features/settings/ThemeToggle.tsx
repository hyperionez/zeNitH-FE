import { useId, type MouseEvent } from "react";
import { flushSync } from "react-dom";
import { Moon, Sun } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toggledOverride, useColorScheme } from "@/app/theme";
import { Button } from "@/components/ui/button";

export function ThemeToggle() {
  const { t } = useTranslation();
  const captionId = useId();
  const { stored, rendered, setOverride } = useColorScheme();

  function toggle(event: MouseEvent<HTMLButtonElement>) {
    const button = event.currentTarget;
    const next = toggledOverride(stored);
    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (!("startViewTransition" in document) || reduceMotion) {
      setOverride(next);
      return;
    }
    const { left, top, width, height } = button.getBoundingClientRect();
    const x = left + width / 2;
    const y = top + height / 2;
    const radius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y),
    );
    const transition = document.startViewTransition(() => {
      flushSync(() => {
        setOverride(next);
      });
    });
    void transition.ready.then(() =>
      document.documentElement.animate(
        {
          clipPath: [
            `circle(0px at ${String(x)}px ${String(y)}px)`,
            `circle(${String(radius)}px at ${String(x)}px ${String(y)}px)`,
          ],
        },
        {
          duration: 550,
          easing: "cubic-bezier(0.4, 0, 0.2, 1)",
          pseudoElement: "::view-transition-new(root)",
        },
      ),
    );
    void transition.finished.finally(() => {
      button.focus();
    });
  }

  const Icon = rendered === "dark" ? Moon : Sun;

  return (
    <div className="flex items-center gap-2">
      <span id={captionId} className="text-xs text-muted-foreground">
        {t(
          stored === null
            ? "settings.theme.systemDefault"
            : "settings.theme.override",
        )}
      </span>
      <Button
        type="button"
        variant="outline"
        size="icon-lg"
        className="rounded-full"
        aria-label={t(
          rendered === "dark"
            ? "settings.theme.switchToLight"
            : "settings.theme.switchToDark",
        )}
        aria-describedby={captionId}
        onClick={toggle}
      >
        <Icon />
      </Button>
    </div>
  );
}
