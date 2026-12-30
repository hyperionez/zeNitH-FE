import { useId, type MouseEvent } from "react";
import { Moon, Sun } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  toggledOverride,
  transitionColorScheme,
  useColorScheme,
} from "@/app/theme";
import { Button } from "@/components/ui/button";

export function ThemeToggle() {
  const { t } = useTranslation();
  const captionId = useId();
  const { stored, rendered, setOverride } = useColorScheme();

  function toggle(event: MouseEvent<HTMLButtonElement>) {
    const button = event.currentTarget;
    const next = toggledOverride(stored);
    void transitionColorScheme(button, () => {
      setOverride(next);
    }).finally(() => {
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
