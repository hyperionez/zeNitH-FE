import { Link } from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useAnchorStatus } from "@/app/api";

export function AnchorAlarmLink() {
  const { t } = useTranslation();
  const { data } = useAnchorStatus();
  const alarm = data?.alarm;
  if (alarm === undefined || alarm === null) {
    return null;
  }
  return (
    <Link
      to="/verify"
      className="flex items-center gap-1.5 rounded-full border border-destructive bg-destructive px-3 py-1 text-sm font-medium text-white underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      <ShieldAlert aria-hidden="true" className="size-4 shrink-0" />
      {alarm.seq === null
        ? t("verify.alarm.short")
        : t("verify.alarm.shortAt", { seq: alarm.seq })}
    </Link>
  );
}
