import type { MarketRegimeDto, RegimeSnapshotDto } from "./api";
import { proportion } from "./attribution";

export const regimeHistoryDays = 90;
export const regimeStaleThresholdDays = 2;

const dayMilliseconds = 86_400_000;
const isoDayPattern = /^(\d{4})-(\d{2})-(\d{2})/;

export type RegimeSlotState = "calm" | "bull" | "stress" | "missing";

export interface RegimeSlot {
  day: string;
  state: RegimeSlotState;
  snapshot: RegimeSnapshotDto | null;
  isCurrent: boolean;
}

export type RegimeCounts = Record<RegimeSlotState, number> & {
  recorded: number;
};

export interface RegimeWindow {
  slots: RegimeSlot[];
  ageDays: number;
  isStale: boolean;
  counts: RegimeCounts;
  showBull: boolean;
  currentStreak: number;
  transitions: number;
}

export interface RegimeEpisode {
  state: RegimeSlotState;
  startDay: string;
  endDay: string;
  days: number;
  peakStressProb: string | null;
}

export function parseUtcDay(iso: string) {
  const match = isoDayPattern.exec(iso);
  if (match === null) {
    return Number.NaN;
  }
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

export function formatUtcDay(milliseconds: number) {
  return new Date(milliseconds).toISOString().slice(0, 10);
}

export function addUtcDays(iso: string, days: number) {
  return formatUtcDay(parseUtcDay(iso) + days * dayMilliseconds);
}

export function diffUtcDays(laterIso: string, earlierIso: string) {
  return Math.round(
    (parseUtcDay(laterIso) - parseUtcDay(earlierIso)) / dayMilliseconds,
  );
}

export function utcTodayIso() {
  return new Date().toISOString().slice(0, 10);
}

const knownStates: readonly string[] = ["calm", "bull", "stress"];

export function isUsableRegimeSnapshot(snapshot: RegimeSnapshotDto) {
  return (
    typeof snapshot.as_of_date === "string" &&
    Number.isFinite(parseUtcDay(snapshot.as_of_date)) &&
    knownStates.includes(snapshot.state_label)
  );
}

function snapshotsByDay(regime: MarketRegimeDto) {
  const byDay = new Map<string, RegimeSnapshotDto>();
  for (const snapshot of [...regime.history, regime.current]) {
    if (isUsableRegimeSnapshot(snapshot)) {
      byDay.set(snapshot.as_of_date.slice(0, 10), snapshot);
    }
  }
  return byDay;
}

export function buildRegimeWindow(
  regime: MarketRegimeDto,
  todayIso: string,
): RegimeWindow {
  const usable = isUsableRegimeSnapshot(regime.current);
  const currentDay = usable ? regime.current.as_of_date.slice(0, 10) : "";
  const measuredAge = usable ? diffUtcDays(todayIso, currentDay) : Number.NaN;
  const ageDays = Number.isFinite(measuredAge) ? measuredAge : 0;
  const endDay =
    !usable || (ageDays >= 0 && ageDays < regimeHistoryDays)
      ? todayIso
      : currentDay;
  const startDay = addUtcDays(endDay, -(regimeHistoryDays - 1));
  const byDay = snapshotsByDay(regime);
  const slots: RegimeSlot[] = Array.from(
    { length: regimeHistoryDays },
    (_, index) => {
      const day = addUtcDays(startDay, index);
      const snapshot = byDay.get(day) ?? null;
      return {
        day,
        state: snapshot?.state_label ?? "missing",
        snapshot,
        isCurrent: day === currentDay,
      };
    },
  );
  const counts: RegimeCounts = {
    calm: 0,
    bull: 0,
    stress: 0,
    missing: 0,
    recorded: 0,
  };
  for (const slot of slots) {
    counts[slot.state] += 1;
  }
  counts.recorded = regimeHistoryDays - counts.missing;
  let currentStreak = usable ? 1 : 0;
  for (let step = 1; usable && step < regimeHistoryDays; step += 1) {
    const previous = byDay.get(addUtcDays(currentDay, -step));
    if (previous?.state_label !== regime.current.state_label) {
      break;
    }
    currentStreak += 1;
  }
  let transitions = 0;
  let previousState: RegimeSlotState | null = null;
  for (const slot of slots) {
    if (slot.state === "missing") {
      continue;
    }
    if (previousState !== null && previousState !== slot.state) {
      transitions += 1;
    }
    previousState = slot.state;
  }
  return {
    slots,
    ageDays,
    isStale: ageDays > regimeStaleThresholdDays,
    counts,
    showBull:
      regime.current.state_count === 3 ||
      slots.some((slot) => slot.state === "bull"),
    currentStreak,
    transitions,
  };
}

export function buildRegimeEpisodes(slots: RegimeSlot[]): RegimeEpisode[] {
  const episodes: RegimeEpisode[] = [];
  for (const slot of slots) {
    const last = episodes.at(-1);
    const probability = slot.snapshot?.stress_prob ?? null;
    if (last?.state === slot.state) {
      last.endDay = slot.day;
      last.days += 1;
      if (
        probability !== null &&
        (last.peakStressProb === null ||
          proportion(probability) > proportion(last.peakStressProb))
      ) {
        last.peakStressProb = probability;
      }
      continue;
    }
    episodes.push({
      state: slot.state,
      startDay: slot.day,
      endDay: slot.day,
      days: 1,
      peakStressProb: probability,
    });
  }
  return episodes.reverse();
}
