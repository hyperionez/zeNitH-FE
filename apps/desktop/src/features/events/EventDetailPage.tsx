import type { ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useDemoSwitching } from "@/app/api";
import { errorKind } from "@/app/errors";
import { FormSkeleton } from "@/components/Skeleton";
import { NotFoundCard, QueryState } from "@/components/StateCards";
import { EventAnchorCard } from "@/components/EventProof";
import {
  eventQueryOptions,
  invalidateLedger,
  previewReversal,
  reverseEvent,
} from "./api";
import { EventDetail } from "./EventDetail";
import { ReverseEvent, type ReverseHandlers } from "./ReverseEvent";
import type { EventDto } from "./types";

export function EventDetailView({
  event,
  isPending,
  error,
  failureReason,
  failureCount,
  blocked = false,
  aside,
  ...handlers
}: {
  aside?: ReactNode;
  event?: EventDto;
  isPending: boolean;
  error: unknown;
  failureReason?: unknown;
  failureCount?: number;
  blocked?: boolean;
} & ReverseHandlers) {
  const { t } = useTranslation();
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
      <div className="w-full">
        <QueryState
          data={event}
          isPending={isPending}
          error={error}
          failureReason={failureReason}
          failureCount={failureCount}
          skeleton={<FormSkeleton fields={8} />}
        >
          {(data) => (
            <div className="event-layout">
              <div className="flex min-w-0 flex-col items-start gap-4">
                <div className="w-full">
                  <EventDetail event={data} />
                </div>
                <ReverseEvent event={data} blocked={blocked} {...handlers} />
              </div>
              {aside}
            </div>
          )}
        </QueryState>
      </div>
    </div>
  );
}

const detailRoute = getRouteApi("/events/$seq");

export function EventDetailPage() {
  const { seq } = detailRoute.useParams();
  const event = useQuery(eventQueryOptions(seq));
  const navigate = detailRoute.useNavigate();
  const queryClient = useQueryClient();
  const blocked = useDemoSwitching();
  if (errorKind(event.error) === "not_found") {
    return <NotFoundCard />;
  }
  return (
    <div className="flex flex-col gap-4">
      <EventDetailView
        aside={event.data === undefined ? null : <EventAnchorCard seq={seq} />}
        blocked={blocked}
        event={event.data}
        isPending={event.isPending}
        error={event.error}
        failureReason={event.failureReason}
        failureCount={event.failureCount}
        onPreview={previewReversal}
        onReverse={async (target, note, source) => {
          const reversal = await reverseEvent(target, note, source);
          await invalidateLedger(queryClient);
          await navigate({
            to: "/events/$seq",
            params: { seq: reversal.seq },
            search: true,
          });
        }}
      />
    </div>
  );
}
