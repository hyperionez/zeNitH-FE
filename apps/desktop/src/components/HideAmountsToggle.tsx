import { Eye, EyeOff } from "lucide-react";
import { useTranslation } from "react-i18next";
import { setAmountsHidden, useAmountsHidden } from "@/app/privacy";
import { Button } from "@/components/ui/button";

export function HideAmountsToggle() {
  const { t } = useTranslation();
  const hidden = useAmountsHidden();
  const Icon = hidden ? EyeOff : Eye;

  return (
    <Button
      type="button"
      variant="outline"
      size="icon-lg"
      className="rounded-full"
      aria-pressed={hidden}
      aria-label={t("privacy.toggle")}
      onClick={() => {
        setAmountsHidden(!hidden);
      }}
    >
      <Icon />
    </Button>
  );
}
