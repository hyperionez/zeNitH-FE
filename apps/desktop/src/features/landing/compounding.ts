export interface CompoundingInput {
  initial: number;
  monthly: number;
  annualRatePercent: number;
  years: number;
}

export interface CompoundingYear {
  year: number;
  contributed: number;
  balance: number;
}

export const compoundingLimits = {
  initial: { min: 0, max: 100000 },
  monthly: { min: 0, max: 5000 },
  annualRatePercent: { min: 0, max: 30 },
  years: { min: 1, max: 30 },
} as const satisfies Record<
  keyof CompoundingInput,
  { min: number; max: number }
>;

export function clampCompounding(name: keyof CompoundingInput, value: number) {
  const { min, max } = compoundingLimits[name];
  if (!Number.isFinite(value)) {
    return min;
  }
  const bounded = Math.min(max, Math.max(min, value));
  return name === "years" ? Math.round(bounded) : bounded;
}

export function compoundingSeries(input: CompoundingInput) {
  const initial = clampCompounding("initial", input.initial);
  const monthly = clampCompounding("monthly", input.monthly);
  const annualRatePercent = clampCompounding(
    "annualRatePercent",
    input.annualRatePercent,
  );
  const years = clampCompounding("years", input.years);
  const monthlyRate = annualRatePercent / 100 / 12;
  const series: CompoundingYear[] = [
    { year: 0, contributed: initial, balance: initial },
  ];
  let balance = initial;
  for (let year = 1; year <= years; year += 1) {
    for (let month = 0; month < 12; month += 1) {
      balance = balance * (1 + monthlyRate) + monthly;
    }
    series.push({ year, contributed: initial + monthly * 12 * year, balance });
  }
  return series;
}
