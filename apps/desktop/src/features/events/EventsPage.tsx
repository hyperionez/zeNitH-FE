import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useDemoSwitching } from "@/app/api";
import { notify } from "@/app/notifications";
import { TableSkeleton } from "@/components/Skeleton";
import { QueryState } from "@/components/StateCards";
import {
  eventsQueryOptions,
  invalidateLedger,
  previewEvent,
  tradeAmount,
  recordEvent,
} from "./api";
import { EventsTable } from "./EventsTable";
import { FilterBar, type EventFilters } from "./FilterBar";
import { Pagination } from "@/components/events/Pagination";
import type { EventDraftInput } from "@/components/events/record-types";
import { RecordEventDialog } from "@/components/events/RecordEventDialog";
import type { EventSearch, PageSize } from "./search";
import type { EventPageDto } from "./types";

const eventsRoute = getRouteApi("/events");

export const highlightDuration = 2000;

export interface EventsViewProps {
  search: EventSearch;
  data?: EventPageDto;
  isPending: boolean;
  error: unknown;
  failureReason?: unknown;
  failureCount?: number;
  onFiltersChange: (filters: EventFilters) => void;
  onPageChange: (next: { page: number; size: PageSize }) => void;
  onRecord: (draft: EventDraftInput) => Promise<unknown>;
  highlightSeq?: number | null;
  blocked?: boolean;
}

export function EventsView({
  search,
  data,
  isPending,
  error,
  failureReason,
  failureCount,
  onFiltersChange,
  onPageChange,
  onRecord,
  highlightSeq = null,
  blocked = false,
}: EventsViewProps) {
  return (
    <div className="flex flex-col gap-4">
      <RecordEventDialog
        onTradeAmount={tradeAmount}
        onPreview={previewEvent}
        onRecord={onRecord}
        blocked={blocked}
      />
      <FilterBar filters={search} onApply={onFiltersChange} />
      <QueryState
        data={data}
        isPending={isPending}
        error={error}
        failureReason={failureReason}
        failureCount={failureCount}
        skeleton={<TableSkeleton columns={9} rows={8} />}
      >
        {(page) => (
          <>
            <div className="zenith-card min-w-0 p-4">
              <EventsTable events={page.items} highlightSeq={highlightSeq} />
            </div>
            <Pagination
              page={search.page}
              size={search.size}
              total={page.total}
              onChange={onPageChange}
            />
          </>
        )}
      </QueryState>
    </div>
  );
}

export function EventsPage() {
  const search = eventsRoute.useSearch();
  const navigate = eventsRoute.useNavigate();
  const events = useQuery(eventsQueryOptions(search));
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  const [highlightSeq, setHighlightSeq] = useState<number | null>(null);
  const blocked = useDemoSwitching();

  useEffect(() => {
    if (highlightSeq === null) {
      return;
    }
    const timer = window.setTimeout(() => {
      setHighlightSeq(null);
    }, highlightDuration);
    return () => {
      window.clearTimeout(timer);
    };
  }, [highlightSeq]);

  return (
    <EventsView
      blocked={blocked}
      search={search}
      data={events.data}
      isPending={events.isPending}
      error={events.error}
      failureReason={events.failureReason}
      failureCount={events.failureCount}
      onFiltersChange={(filters) => {
        void navigate({
          to: "/events",
          search: { ...filters, size: search.size },
        });
      }}
      onPageChange={(next) => {
        void navigate({ to: "/events", search: { ...search, ...next } });
      }}
      onRecord={async (draft) => {
        const recorded = await recordEvent(draft);
        await invalidateLedger(queryClient);
        notify({
          tone: "success",
          title: t("events.record.recorded", { seq: recorded.seq }),
        });
        setHighlightSeq(recorded.seq);
      }}
      highlightSeq={highlightSeq}
    />
  );
}
