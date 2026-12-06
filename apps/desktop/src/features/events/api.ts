import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { commands } from "@/bindings";
import { toEventFilter, type EventSearch } from "./search";

export type {
  EventDto_Serialize as EventDto,
  EventFilterInput_Deserialize as EventFilterInput,
  EventPageDto_Serialize as EventPageDto,
  SummaryDto_Serialize as SummaryDto,
} from "@/bindings";

export {
  invalidateLedger,
  previewEvent,
  recordEvent,
  tradeAmount,
} from "@/app/api";

export function eventsQueryOptions(search: EventSearch) {
  return queryOptions({
    queryKey: ["events", "list", search],
    queryFn: () =>
      commands.listEvents(toEventFilter(search), search.page, search.size),
    placeholderData: keepPreviousData,
  });
}

export function eventQueryOptions(seq: number) {
  return queryOptions({
    queryKey: ["events", "detail", seq],
    queryFn: () => commands.getEvent(seq),
  });
}

export const { previewReversal, reverseEvent } = commands;
