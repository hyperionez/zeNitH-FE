import { useQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { useTranslation } from "react-i18next";
import { errorKind } from "@/app/errors";
import { NotFoundCard, QueryState } from "@/components/StateCards";
import { eventQueryOptions } from "./api";
import { EventDetail } from "./EventDetail";
import type { EventDto } from "./types";

export function EventDetailView({
  event,
  isPending,
  error,
}: {
  event?: EventDto;
  isPending: boolean;
  error: unknown;
}) {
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
        <QueryState data={event} isPending={isPending} error={error}>
          {(data) => <EventDetail event={data} />}
        </QueryState>
      </div>
    </div>
  );
}

const detailRoute = getRouteApi("/events/$seq");

export function EventDetailPage() {
  const { seq } = detailRoute.useParams();
  const event = useQuery(eventQueryOptions(seq));
  if (errorKind(event.error) === "not_found") {
    return <NotFoundCard />;
  }
  return (
    <EventDetailView
      event={event.data}
      isPending={event.isPending}
      error={event.error}
    />
  );
}
