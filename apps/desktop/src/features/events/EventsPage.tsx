import { useQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { TableSkeleton } from "@/components/Skeleton";
import { QueryState } from "@/components/StateCards";
import { Button } from "@/components/ui/button";
import { eventsQueryOptions } from "./api";
import { EventsTable } from "./EventsTable";
import { FilterBar, type EventFilters } from "./FilterBar";
import { Pagination } from "./Pagination";
import type { EventSearch, PageSize } from "./search";
import type { EventPageDto } from "./types";

const eventsRoute = getRouteApi("/events");

export interface EventsViewProps {
  search: EventSearch;
  data?: EventPageDto;
  isPending: boolean;
  error: unknown;
  failureReason?: unknown;
  failureCount?: number;
  onFiltersChange: (filters: EventFilters) => void;
  onPageChange: (next: { page: number; size: PageSize }) => void;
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
}: EventsViewProps) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <Button asChild>
          <Link to="/events/new" search={true}>
            <Plus />
            {t("events.record.open")}
          </Link>
        </Button>
      </div>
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
            <EventsTable events={page.items} />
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

  return (
    <EventsView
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
    />
  );
}
