import { Link } from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { AnchorAlarmDto } from "@/app/api";
import { formatDateTime } from "@/lib/format";

export function AnchorAlarmBanner({ alarm }: { alarm: AnchorAlarmDto }) {
  const { t } = useTranslation();
  return (
    <div
      role="alert"
      className="flex items-start gap-3 rounded-xl border-2 border-destructive bg-destructive/10 p-4 text-sm"
    >
      <ShieldAlert
        aria-hidden="true"
        className="mt-0.5 size-5 shrink-0 text-destructive"
      />
      <div className="flex min-w-0 flex-col gap-1">
        <p className="font-medium">
          {alarm.seq === null
            ? t("verify.alarm.title")
            : t("verify.alarm.titleAt", { seq: alarm.seq })}
        </p>
        <p>{t("verify.alarm.stopped")}</p>
        <p className="text-muted-foreground [overflow-wrap:anywhere]">
          {t("verify.alarm.detail", {
            detail: alarm.detail,
            at: formatDateTime(alarm.at),
          })}
        </p>
        {alarm.seq === null ? null : (
          <Link
            to="/events/$seq"
            params={{ seq: alarm.seq }}
            search={true}
            className="w-fit text-link underline underline-offset-4"
          >
            {t("verify.alarm.openEvent", { seq: alarm.seq })}
          </Link>
        )}
      </div>
    </div>
  );
}
