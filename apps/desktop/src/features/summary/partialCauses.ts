import type { PerformanceOverviewDto } from "./types";

type DailyPerformance = PerformanceOverviewDto["daily"][number];
type PartialCauseEntry = NonNullable<
  DailyPerformance["partial_causes"]
>[number];

export interface PartialCause {
  asset: string;
  reason: "held_at_cost" | "carried_price";
  closeDay: string | null;
  ageDays: number | null;
}

export interface AssetPartialSummary {
  asset: string;
  days: number;
  dominant: PartialCause["reason"];
  awaitingTodayClose: boolean;
}

const knownReasons = new Set<string>(["held_at_cost", "carried_price"]);
const dayPattern = /^\d{4}-\d{2}-\d{2}$/;

function isCalendarDay(day: unknown): day is string {
  if (typeof day !== "string" || !dayPattern.test(day)) {
    return false;
  }
  const parsed = new Date(`${day}T00:00:00Z`);
  return (
    !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day
  );
}

export function causesOf(daily: DailyPerformance): PartialCause[] {
  const causes = new Map<string, PartialCause>();
  const entries: unknown[] = Array.isArray(daily.partial_causes)
    ? daily.partial_causes
    : [];
  for (const candidate of entries) {
    if (typeof candidate !== "object" || candidate === null) {
      continue;
    }
    const entry = candidate as Partial<PartialCauseEntry>;
    const asset = typeof entry.asset === "string" ? entry.asset.trim() : "";
    if (
      asset === "" ||
      entry.reason === undefined ||
      !knownReasons.has(entry.reason)
    ) {
      continue;
    }
    const closeDay = entry.close_day;
    const ageDays = entry.age_days;
    causes.set(asset, {
      asset,
      reason: entry.reason,
      closeDay: isCalendarDay(closeDay) ? closeDay : null,
      ageDays:
        typeof ageDays === "number" &&
        Number.isSafeInteger(ageDays) &&
        ageDays > 0
          ? ageDays
          : null,
    });
  }
  return [...causes.values()];
}

export function summarizeByAsset(
  rows: DailyPerformance[],
  today: string,
): AssetPartialSummary[] {
  const tallies = new Map<
    string,
    { held: number; carried: number; awaitingTodayClose: boolean }
  >();
  for (const row of rows) {
    for (const cause of causesOf(row)) {
      const tally = tallies.get(cause.asset) ?? {
        held: 0,
        carried: 0,
        awaitingTodayClose: false,
      };
      if (cause.reason === "held_at_cost") {
        tally.held += 1;
      } else {
        tally.carried += 1;
        tally.awaitingTodayClose ||= row.day === today && cause.ageDays === 1;
      }
      tallies.set(cause.asset, tally);
    }
  }
  return [...tallies]
    .map(([asset, tally]): AssetPartialSummary => ({
      asset,
      days: tally.held + tally.carried,
      dominant: tally.held >= tally.carried ? "held_at_cost" : "carried_price",
      awaitingTodayClose: tally.awaitingTodayClose,
    }))
    .sort(
      (left, right) =>
        right.days - left.days || left.asset.localeCompare(right.asset),
    );
}
