import type { SearchSchemaInput } from "@tanstack/react-router";
import type { ExchangeIdDto, FindingFilters, FindingKindDto } from "./api";
import { isFindingKind } from "./finding-kinds";

export const exchangeFilters = [
  "bybit",
  "binance",
] as const satisfies readonly ExchangeIdDto[];

export interface ReconcileSearch {
  kind?: FindingKindDto[];
  asset?: string;
  exchange?: ExchangeIdDto;
  resolved?: true;
}

const assetFilter = /^[A-Za-z0-9]{1,20}$/;

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [value];
}

export function parseReconcileSearch(
  raw: Partial<Record<keyof ReconcileSearch, unknown>>,
): ReconcileSearch {
  const kind = [...new Set(list(raw.kind).filter(isFindingKind))];
  const asset =
    typeof raw.asset === "string" ? raw.asset.trim().toUpperCase() : "";
  const exchange = exchangeFilters.find((known) => known === raw.exchange);
  return {
    ...(kind.length === 0 ? {} : { kind }),
    ...(assetFilter.test(asset) ? { asset } : {}),
    ...(exchange === undefined ? {} : { exchange }),
    ...(raw.resolved === true || raw.resolved === "true"
      ? { resolved: true }
      : {}),
  };
}

export function validateReconcileSearch(
  search: ReconcileSearch & SearchSchemaInput,
): ReconcileSearch {
  return parseReconcileSearch(search);
}

export function toFindingFilters(search: ReconcileSearch): FindingFilters {
  return {
    kinds: search.kind ?? [],
    asset: search.asset ?? null,
    exchange: search.exchange ?? null,
    includeResolved: search.resolved === true,
  };
}

export function hasActiveFilters(search: ReconcileSearch) {
  return (
    (search.kind?.length ?? 0) > 0 ||
    search.asset !== undefined ||
    search.exchange !== undefined ||
    search.resolved === true
  );
}
