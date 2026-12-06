import { useTranslation } from "react-i18next";
import { useAmountsHidden } from "@/app/privacy";

export function Rationale({
  text,
  clamp = false,
}: {
  text: string;
  clamp?: boolean;
}) {
  const { t } = useTranslation();
  const hidden = useAmountsHidden();
  if (text.trim() === "") {
    return null;
  }
  if (hidden) {
    return (
      <p className="text-muted-foreground italic">
        {t("proposals.hiddenRationale")}
      </p>
    );
  }
  return (
    <blockquote
      className={
        clamp
          ? "line-clamp-3 border-s-2 ps-3 whitespace-pre-line"
          : "border-s-2 ps-3 whitespace-pre-line"
      }
    >
      {text}
    </blockquote>
  );
}
