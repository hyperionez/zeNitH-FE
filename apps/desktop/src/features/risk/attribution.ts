import type { TailCountDto } from "./api";

export const smallTailLimit = 10;

export function finiteNumber(value: string | null | undefined) {
  if (value === null || value === undefined || value.trim() === "") {
    return null;
  }
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function fraction(value: string | null | undefined) {
  const number = finiteNumber(value);
  return number === null ? 0 : Math.min(Math.abs(number), 1);
}

export function proportion(value: string | null | undefined) {
  const number = finiteNumber(value);
  return number === null ? 0 : Math.min(Math.max(number, 0), 1);
}

export function tailCount(counts: TailCountDto[], level: number) {
  return counts.find((entry) => entry.level === level);
}
