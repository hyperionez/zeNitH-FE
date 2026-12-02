import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { backupStatusQueryOptions, demoStatusQueryOptions } from "@/app/api";

export function BackupAttentionLink() {
  const { t } = useTranslation();
  const demo = useQuery(demoStatusQueryOptions);
  const { data } = useQuery({
    ...backupStatusQueryOptions,
    enabled: demo.data?.enabled === false,
  });
  const attention = data?.attention;
  if (attention === undefined || attention === null) {
    return null;
  }
  return (
    <Link
      to="/settings"
      className="flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      <TriangleAlert className="size-4 shrink-0 text-destructive" />
      {t(`backup.attention.${attention}`)}
    </Link>
  );
}
