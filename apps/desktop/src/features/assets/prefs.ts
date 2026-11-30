import { readStorage, writeStorage } from "@/lib/storage";
import type { AssetChartPeriod } from "./api";

export const chartPeriods: AssetChartPeriod[] = [
  "week",
  "month",
  "quarter",
  "year",
  "all",
];

const defaultPeriod: AssetChartPeriod = "quarter";
const periodKey = "asset-chart-period";

export function readStoredChartPeriod(): AssetChartPeriod {
  const stored = readStorage(periodKey);
  return chartPeriods.find((period) => period === stored) ?? defaultPeriod;
}

export function storeChartPeriod(period: AssetChartPeriod) {
  writeStorage(periodKey, period === defaultPeriod ? null : period);
}
