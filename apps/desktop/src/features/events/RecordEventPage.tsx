import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { useTranslation } from "react-i18next";
import { invalidateLedger, previewEvent, recordEvent } from "./api";
import { RecordEventForm } from "./RecordEventForm";

export function RecordEventPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  return (
    <div className="flex flex-col items-start gap-4">
      <Link
        to="/events"
        search={true}
        className="inline-flex items-center gap-1 text-link underline underline-offset-4"
      >
        <ArrowLeft className="size-4" />
        {t("events.detail.back")}
      </Link>
      <RecordEventForm
        onPreview={previewEvent}
        onRecord={async (draft) => {
          const event = await recordEvent(draft);
          await invalidateLedger(queryClient);
          await navigate({
            to: "/events/$seq",
            params: { seq: event.seq },
            search: true,
          });
        }}
      />
    </div>
  );
}
