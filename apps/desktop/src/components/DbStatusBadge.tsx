import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { cn } from "cn";
import type { HealthStatus } from "@/app/types";

const dotColors = {
  connected: "bg-gain",
  not_configured: "bg-muted-foreground",
  unreachable: "bg-loss",
  checking: "border border-muted-foreground",
};

export function DbStatusBadge({ status }: { status?: HealthStatus }) {
  const { t } = useTranslation();
  const state = status ?? "checking";

  return (
    <Link
      to="/settings"
      className="inline-flex items-center gap-2 rounded-full border bg-card px-3 py-1.5 text-sm"
    >
      <span
        aria-hidden="true"
        className={cn(
          "size-2.5 shrink-0 rounded-full forced-colors:bg-[CanvasText]",
          dotColors[state],
        )}
      />
      <span className="underline underline-offset-4">
        {t("dbStatus.label")}: {t(`dbStatus.${state}`)}
      </span>
    </Link>
  );
}
