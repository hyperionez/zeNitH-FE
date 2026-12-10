export const syncPresets = [30, 90, 365] as const;
export const defaultSyncPreset = 90;
export const maxSyncDays = 730;

export type SyncPreset = (typeof syncPresets)[number];

export interface SyncRange {
  from: string;
  to: string;
}

const dayMs = 86_400_000;

function pad(value: number) {
  return String(value).padStart(2, "0");
}

export function localDay(date: Date) {
  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function parseDay(day: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (match === null) {
    return null;
  }
  const [, year, month, date] = match.map(Number);
  const parsed = new Date(year, month - 1, date);
  return parsed.getFullYear() === year &&
    parsed.getMonth() === month - 1 &&
    parsed.getDate() === date
    ? parsed
    : null;
}

function dayNumber(day: Date) {
  return Date.UTC(day.getFullYear(), day.getMonth(), day.getDate()) / dayMs;
}

function shiftDays(day: Date, days: number) {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + days);
}

export function syncDayBounds(now: Date) {
  return {
    min: localDay(shiftDays(now, -maxSyncDays)),
    max: localDay(now),
  };
}

export function presetRange(days: SyncPreset, now: Date): SyncRange {
  return {
    from: shiftDays(now, -days).toISOString(),
    to: now.toISOString(),
  };
}

function rangeBetween(from: Date, to: Date, now: Date) {
  const end = new Date(
    to.getFullYear(),
    to.getMonth(),
    to.getDate(),
    23,
    59,
    59,
  );
  return { start: from, end: end > now ? now : end };
}

export type CustomRangeProblem = "missing" | "order" | "tooLong" | "outside";

export function customRangeProblem(
  fromDay: string,
  toDay: string,
  now: Date,
): CustomRangeProblem | null {
  const from = parseDay(fromDay);
  const to = parseDay(toDay);
  if (from === null || to === null) {
    return "missing";
  }
  if (dayNumber(to) < dayNumber(from)) {
    return "order";
  }
  const { start, end } = rangeBetween(from, to, now);
  if (
    dayNumber(to) - dayNumber(from) > maxSyncDays ||
    end.getTime() - start.getTime() > maxSyncDays * dayMs
  ) {
    return "tooLong";
  }
  if (
    dayNumber(from) < dayNumber(now) - maxSyncDays ||
    dayNumber(to) > dayNumber(now)
  ) {
    return "outside";
  }
  return null;
}

export function customRange(
  fromDay: string,
  toDay: string,
  now: Date,
): SyncRange | null {
  const from = parseDay(fromDay);
  const to = parseDay(toDay);
  if (from === null || to === null) {
    return null;
  }
  const { start, end } = rangeBetween(from, to, now);
  return { from: start.toISOString(), to: end.toISOString() };
}
