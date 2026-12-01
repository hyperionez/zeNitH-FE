import {
  keepPreviousData,
  queryOptions,
  type QueryClient,
} from "@tanstack/react-query";
import { commands } from "@/bindings";
import { toEventFilter, type EventSearch } from "./search";

export type {
  CommandError_Serialize as LedgerCommandError,
  EventDraftInput_Deserialize as EventDraftInput,
  PreviewDto_Serialize as PreviewDto,
  RejectionReason,
  EventDto_Serialize as EventDto,
  EventFilterInput_Deserialize as EventFilterInput,
  EventPageDto_Serialize as EventPageDto,
  SummaryDto_Serialize as SummaryDto,
} from "@/bindings";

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

export const {
  tradeAmount,
  previewEvent,
  recordEvent,
  previewReversal,
  reverseEvent,
} = commands;

const ledgerQueryKeys = [
  ["events"],
  ["summary"],
  ["verification"],
  ["health"],
  ["valuation"],
  ["allocation-backtest"],
  ["asset-chart"],
];

export function invalidateLedger(queryClient: QueryClient) {
  return Promise.all(
    ledgerQueryKeys.map((queryKey) =>
      queryClient.invalidateQueries({ queryKey }),
    ),
  );
}
