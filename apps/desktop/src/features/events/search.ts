import { notFound, type SearchSchemaInput } from "@tanstack/react-router";
import { pageSizes, type PageSize } from "@/components/events/page-sizes";
import { eventTypes, type EventFilterInput, type EventType } from "./types";

export { pageSizes, type PageSize };

export interface EventSearch {
  types: EventType[];
  asset?: string;
  from?: string;
  to?: string;
  q?: string;
  page: number;
  size: PageSize;
}

export const defaultPageSize: PageSize = 25;

const knownTypes = new Set<unknown>(eventTypes);

function text(value: unknown) {
  const trimmed =
    typeof value === "string"
      ? value.trim()
      : typeof value === "number"
        ? String(value)
        : "";
  return trimmed === "" ? undefined : trimmed;
}

function calendarDate(value: unknown) {
  const date = text(value);
  return date !== undefined &&
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    !Number.isNaN(Date.parse(date))
    ? date
    : undefined;
}

export function parseEventSearch(raw: Record<string, unknown>): EventSearch {
  const types = (Array.isArray(raw.types) ? raw.types : [raw.types]).filter(
    (type): type is EventType => knownTypes.has(type),
  );
  const page = Number(raw.page);
  return {
    types: [...new Set(types)],
    asset: text(raw.asset)?.toUpperCase(),
    from: calendarDate(raw.from),
    to: calendarDate(raw.to),
    q: text(raw.q),
    page: Number.isSafeInteger(page) && page >= 1 ? page : 1,
    size:
      pageSizes.find((size) => size === Number(raw.size)) ?? defaultPageSize,
  };
}

export function validateEventSearch(
  search: Partial<EventSearch> & SearchSchemaInput,
): EventSearch {
  return parseEventSearch(search);
}

export function toEventFilter(search: EventSearch): EventFilterInput {
  return {
    event_types: search.types,
    asset: search.asset ?? null,
    occurred_from:
      search.from === undefined
        ? null
        : new Date(`${search.from}T00:00:00`).toISOString(),
    occurred_to:
      search.to === undefined
        ? null
        : new Date(`${search.to}T23:59:59.999`).toISOString(),
    note_contains: search.q ?? null,
  };
}

export function parseSeq(raw: string) {
  const seq = Number(raw);
  if (!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(seq)) {
    throw notFound();
  }
  return seq;
}
