import type { MarketAnomalyDto, TransactionAnomalyDto } from "./api";

export const marketAnomalyWindowDays = 30;

export const allEcodGroups = [
  "trade_buy",
  "trade_sell",
  "swap",
  "cash_flow",
] as const;

export type EcodGroup = (typeof allEcodGroups)[number];

export type AnomalyRowStatus =
  "unconfirmed" | "needs_correction" | "confirmed_valid";

export type AnomalyFilter = "unconfirmed" | "confirmed" | "all";

export type MarketSlotKind = "quiet" | "up" | "down" | "variance" | "mixed";

export interface MarketAnomalySlot {
  day: string;
  items: MarketAnomalyDto[];
  kind: MarketSlotKind;
  maxExcessRatio: number;
}

export type GapParts =
  | { kind: "seconds"; count: number }
  | { kind: "minutes"; count: number }
  | { kind: "minutes_seconds"; minutes: number; seconds: number };

export type TailPercentile =
  { kind: "sub_tenth" } | { kind: "value"; value: string };

const statusOrder: Record<AnomalyRowStatus, number> = {
  unconfirmed: 0,
  needs_correction: 1,
  confirmed_valid: 2,
};

const dayMilliseconds = 86_400_000;

function finite(raw: string | null | undefined) {
  if (raw === null || raw === undefined || raw.trim() === "") {
    return null;
  }
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

export function rowStatus(item: TransactionAnomalyDto): AnomalyRowStatus {
  const status = item.confirmation?.status;
  if (status === "needs_reversal") {
    return "needs_correction";
  }
  return status === "confirmed_valid" ? "confirmed_valid" : "unconfirmed";
}

export function rowKey(item: TransactionAnomalyDto) {
  return `${String(item.seq)}:${item.code}`;
}

export function needsAttention(status: AnomalyRowStatus) {
  return status !== "confirmed_valid";
}

export function filterTransactionAnomalies(
  items: readonly TransactionAnomalyDto[],
  filter: AnomalyFilter,
) {
  const selected = items.filter((item) => {
    const status = rowStatus(item);
    if (filter === "unconfirmed") {
      return needsAttention(status);
    }
    return filter === "confirmed" ? !needsAttention(status) : true;
  });
  return selected
    .map((item, index) => ({ item, index }))
    .sort(
      (left, right) =>
        statusOrder[rowStatus(left.item)] -
          statusOrder[rowStatus(right.item)] || left.index - right.index,
    )
    .map(({ item }) => item);
}

export function filterCounts(items: readonly TransactionAnomalyDto[]) {
  const attention = items.filter((item) => needsAttention(rowStatus(item)));
  return {
    unconfirmed: attention.length,
    confirmed: items.length - attention.length,
    all: items.length,
  };
}

export function defaultFilter(
  items: readonly TransactionAnomalyDto[],
): AnomalyFilter {
  return items.some((item) => needsAttention(rowStatus(item)))
    ? "unconfirmed"
    : "all";
}

export function gapParts(raw: string | null | undefined): GapParts | null {
  const value = finite(raw);
  if (value === null || value < 0) {
    return null;
  }
  const total = Math.round(value);
  if (total < 60) {
    return { kind: "seconds", count: total };
  }
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return seconds === 0
    ? { kind: "minutes", count: minutes }
    : { kind: "minutes_seconds", minutes, seconds };
}

export function tailPercentile(
  raw: string | null | undefined,
): TailPercentile | null {
  const value = finite(raw);
  if (value === null || value < 0 || value > 1) {
    return null;
  }
  return value < 0.001
    ? { kind: "sub_tenth" }
    : { kind: "value", value: String(value) };
}

export function excessBarPercent(raw: string | null | undefined) {
  const value = finite(raw);
  if (value === null) {
    return 0;
  }
  const scaled = 25 + ((value - 1) / 2) * 75;
  return Math.min(100, Math.max(0, scaled));
}

export function ecodGroupStatus(active: readonly string[]) {
  return allEcodGroups.map((group) => ({
    group,
    active: active.includes(group),
  }));
}

function slotKind(items: readonly MarketAnomalyDto[]): MarketSlotKind {
  const kinds = new Set(
    items.map((item): MarketSlotKind => {
      if (item.signal === "variance_surprise") {
        return "variance";
      }
      return item.direction === "up" ? "up" : "down";
    }),
  );
  if (kinds.size === 0) {
    return "quiet";
  }
  if (kinds.size > 1) {
    return "mixed";
  }
  return [...kinds][0];
}

function isoDay(milliseconds: number) {
  return new Date(milliseconds).toISOString().slice(0, 10);
}

export function buildMarketAnomalyStrip(
  anomalies: readonly MarketAnomalyDto[],
  referenceDayIso: string,
): MarketAnomalySlot[] {
  const reference = Date.parse(`${referenceDayIso}T00:00:00Z`);
  if (Number.isNaN(reference)) {
    return [];
  }
  return Array.from({ length: marketAnomalyWindowDays }, (_, index) => {
    const day = isoDay(
      reference - (marketAnomalyWindowDays - 1 - index) * dayMilliseconds,
    );
    const items = anomalies.filter((item) => item.day === day);
    const ratios = items
      .map((item) => finite(item.excess_ratio))
      .filter((value): value is number => value !== null);
    return {
      day,
      items,
      kind: slotKind(items),
      maxExcessRatio: ratios.length === 0 ? 0 : Math.max(...ratios),
    };
  });
}

export function distinctAssets(anomalies: readonly MarketAnomalyDto[]) {
  return new Set(anomalies.map((item) => item.asset)).size;
}
