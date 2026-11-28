import { formatScaled, parseScaled } from "@/lib/scaled";
import { categoryOf } from "./CategoryBadge";
import type { BacktestDto, TargetAllocation, ValuationDto } from "./types";

export const weightDigits = 4;
export const targetDigits = 3;
export const targetScale = 1000;
export const maxSlices = 7;
export const cashAsset = "USDT";
export const restKey = "rest";

export const seriesColors = [
  "var(--series-1)",
  "var(--series-2)",
  "var(--series-3)",
  "var(--series-4)",
  "var(--series-5)",
  "var(--series-6)",
  "var(--series-7)",
];
export const restColor = "var(--series-other)";

export interface WeightEntry {
  key: string;
  basisPoints: number;
}

export interface Slice extends WeightEntry {
  color: string;
}

function basisPoints(weight: string | null) {
  return weight === null ? 0 : (parseScaled(weight, weightDigits) ?? 0);
}

export function weightText(points: number) {
  return formatScaled(points, weightDigits);
}

export function assetWeights(valuation: ValuationDto): WeightEntry[] {
  return [
    ...valuation.holdings.map((holding) => ({
      key: holding.asset,
      basisPoints: basisPoints(holding.weight),
    })),
    { key: cashAsset, basisPoints: basisPoints(valuation.cash_weight) },
  ];
}

export function categoryWeights(valuation: ValuationDto): WeightEntry[] {
  return [
    ...valuation.holdings.map((holding) => ({
      key: categoryOf(holding.category),
      basisPoints: basisPoints(holding.weight),
    })),
    { key: "stablecoin", basisPoints: basisPoints(valuation.cash_weight) },
  ];
}

export function rankSlices(entries: WeightEntry[]): Slice[] {
  const totals = new Map<string, number>();
  for (const entry of entries) {
    if (entry.basisPoints > 0) {
      const key = entry.key === "other" ? restKey : entry.key;
      totals.set(key, (totals.get(key) ?? 0) + entry.basisPoints);
    }
  }
  const ranked = [...totals]
    .filter(([key]) => key !== restKey)
    .map(([key, points]) => ({ key, basisPoints: points }))
    .sort((left, right) => right.basisPoints - left.basisPoints);
  const rest =
    (totals.get(restKey) ?? 0) +
    ranked.slice(maxSlices).reduce((sum, entry) => sum + entry.basisPoints, 0);
  const slices: Slice[] = ranked
    .slice(0, maxSlices)
    .map((entry, index) => ({ ...entry, color: seriesColors[index] }));
  return rest > 0
    ? [...slices, { key: restKey, basisPoints: rest, color: restColor }]
    : slices;
}

export interface DraftRow {
  asset: string;
  tenths: number;
  text?: string;
}

export function rowsFrom(target: TargetAllocation): DraftRow[] {
  return Object.entries(target).map(([asset, weight]) => ({
    asset,
    tenths: parseScaled(weight, targetDigits) ?? 0,
  }));
}

export function targetFrom(rows: DraftRow[]): TargetAllocation {
  return Object.fromEntries(
    rows.map((row) => [row.asset, formatScaled(row.tenths, targetDigits)]),
  );
}

export function normalizeTarget(target: TargetAllocation) {
  return targetFrom(rowsFrom(target));
}

export function targetKey(target: TargetAllocation) {
  return JSON.stringify(
    Object.entries(target).sort(([left], [right]) =>
      left < right ? -1 : left > right ? 1 : 0,
    ),
  );
}

export function tenthsText(tenths: number) {
  return formatScaled(tenths, targetDigits);
}

export type IndexRow = { day: string } & Partial<Record<string, string | null>>;

export function mergeBacktests(
  sources: { key: string; backtest?: BacktestDto; actual?: boolean }[],
): IndexRow[] {
  const days = new Map<string, IndexRow>();
  for (const { key, backtest, actual } of sources) {
    for (const point of backtest?.points ?? []) {
      const row = days.get(point.day) ?? { day: point.day };
      row[key] = point.target_index;
      if (actual === true) {
        row.actual = point.actual_index;
      }
      days.set(point.day, row);
    }
  }
  return [...days.values()].sort((left, right) =>
    left.day < right.day ? -1 : left.day > right.day ? 1 : 0,
  );
}
