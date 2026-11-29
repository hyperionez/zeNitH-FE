import { readStorage, writeStorage } from "@/lib/storage";
import type { PerformancePeriodDto } from "./types";

export const performancePeriods: PerformancePeriodDto[] = [
  "day",
  "week",
  "month",
  "quarter",
  "year_to_date",
  "year",
  "since_inception",
];

export const defaultPeriod: PerformancePeriodDto = "month";

const storageKey = "overview-period";

export function readStoredPeriod(): PerformancePeriodDto {
  const stored = readStorage(storageKey);
  return (
    performancePeriods.find((period) => period === stored) ?? defaultPeriod
  );
}

export function storePeriod(period: PerformancePeriodDto) {
  writeStorage(storageKey, period === defaultPeriod ? null : period);
}
