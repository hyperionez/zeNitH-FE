import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { FlaskConical } from "lucide-react";
import { useTranslation } from "react-i18next";
import { demoStatusQueryOptions, useDemoSwitching } from "@/app/api";

export function DemoBadge() {
  const { t } = useTranslation();
  const { data } = useQuery(demoStatusQueryOptions);
  const switching = useDemoSwitching();
  if (data?.enabled !== true || switching) {
    return null;
  }
  return (
    <Link
      to="/settings"
      aria-label={t("demo.badgeLabel")}
      className="flex items-center gap-1.5 rounded-full border border-primary bg-primary/10 px-3 py-1 text-xs font-semibold tracking-wider text-primary uppercase underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      <FlaskConical className="size-3.5 shrink-0" />
      {t("demo.badge")}
    </Link>
  );
}
