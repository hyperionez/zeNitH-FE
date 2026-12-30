import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ParseKeysWithoutVariables } from "i18next";
import { TableRegion } from "@/components/TableRegion";
import {
  clampCompounding,
  compoundingLimits,
  compoundingSeries,
  type CompoundingInput,
  type CompoundingYear,
} from "./compounding";

const sliders = [
  { name: "initial", ...compoundingLimits.initial, step: 500 },
  { name: "monthly", ...compoundingLimits.monthly, step: 50 },
  {
    name: "annualRatePercent",
    ...compoundingLimits.annualRatePercent,
    step: 0.5,
  },
  { name: "years", ...compoundingLimits.years, step: 1 },
] as const satisfies readonly {
  name: keyof CompoundingInput;
  min: number;
  max: number;
  step: number;
}[];

const sliderLabels: Record<keyof CompoundingInput, ParseKeysWithoutVariables> =
  {
    initial: "landing.calculator.initial",
    monthly: "landing.calculator.monthly",
    annualRatePercent: "landing.calculator.rate",
    years: "landing.calculator.years",
  };

const chartWidth = 600;
const chartHeight = 200;

function areaPath(
  series: CompoundingYear[],
  pick: (point: CompoundingYear) => number,
  peak: number,
) {
  const last = series.length - 1;
  const scalable = Number.isFinite(peak) && peak > 0;
  if (last <= 0) {
    return "";
  }
  const points = series.map((point, index) => {
    const x = (index / last) * chartWidth;
    const y = chartHeight - (scalable ? (pick(point) / peak) * chartHeight : 0);
    return `L ${x.toFixed(2)} ${y.toFixed(2)}`;
  });
  return `M 0 ${String(chartHeight)} ${points.join(" ")} L ${String(chartWidth)} ${String(chartHeight)} Z`;
}

export function CompoundingCalculator() {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [input, setInput] = useState<CompoundingInput>({
    initial: 10000,
    monthly: 500,
    annualRatePercent: 8,
    years: 10,
  });
  const series = compoundingSeries(input);
  const final = series.at(-1);
  const number = new Intl.NumberFormat(i18n.resolvedLanguage, {
    maximumFractionDigits: 0,
  });
  const percent = new Intl.NumberFormat(i18n.resolvedLanguage, {
    maximumFractionDigits: 1,
  });
  const shown = (name: keyof CompoundingInput) => {
    if (name === "annualRatePercent") {
      return `${percent.format(input[name])}%`;
    }
    if (name === "years") {
      return t("landing.calculator.yearCount", { count: input.years });
    }
    return number.format(input[name]);
  };
  const peak = final?.balance ?? 0;

  return (
    <section
      id="kalkulator"
      aria-labelledby={`${id}-title`}
      className="landing-section"
    >
      <h2 id={`${id}-title`} className="text-2xl font-semibold">
        {t("landing.calculator.title")}
      </h2>
      <p className="caution-callout text-sm">
        {t("landing.calculator.disclaimer")}
      </p>
      <div className="masonry-grid landing-calculator">
        <div className="zenith-card landing-card">
          {sliders.map((slider) => (
            <div key={slider.name} className="flex flex-col">
              <div className="flex justify-between gap-2 text-sm">
                <label htmlFor={`${id}-${slider.name}`}>
                  {t(sliderLabels[slider.name])}
                </label>
                <span className="tabular-nums">{shown(slider.name)}</span>
              </div>
              <input
                id={`${id}-${slider.name}`}
                type="range"
                min={slider.min}
                max={slider.max}
                step={slider.step}
                value={input[slider.name]}
                aria-valuetext={shown(slider.name)}
                className="weight-slider"
                onChange={(event) => {
                  const value = clampCompounding(
                    slider.name,
                    event.currentTarget.valueAsNumber,
                  );
                  setInput((previous) => ({
                    ...previous,
                    [slider.name]: value,
                  }));
                }}
              />
            </div>
          ))}
        </div>
        <div className="zenith-card landing-card">
          <p className="text-sm">
            {t("landing.calculator.result", {
              balance: number.format(peak),
              contributed: number.format(final?.contributed ?? 0),
            })}
          </p>
          <svg
            viewBox={`0 0 ${String(chartWidth)} ${String(chartHeight)}`}
            preserveAspectRatio="none"
            role="img"
            aria-label={t("landing.calculator.chart")}
            className="h-52 w-full"
          >
            <path
              d={areaPath(series, (point) => point.balance, peak)}
              fill="var(--accent-soft)"
              stroke="var(--accent-text)"
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
            />
            <path
              d={areaPath(series, (point) => point.contributed, peak)}
              fill="var(--control-bg)"
              stroke="var(--muted-foreground)"
              strokeWidth="2"
              strokeDasharray="6 4"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          <p className="text-xs text-muted-foreground">
            {t("landing.calculator.legend")}
          </p>
          <details className="text-sm">
            <summary className="w-fit text-link underline underline-offset-4">
              {t("landing.calculator.showTable")}
            </summary>
            <TableRegion
              caption={t("landing.calculator.tableCaption")}
              className="mt-2 max-h-64"
            >
              <thead>
                <tr>
                  <th scope="col">{t("landing.calculator.year")}</th>
                  <th scope="col" className="text-end">
                    {t("landing.calculator.contributed")}
                  </th>
                  <th scope="col" className="text-end">
                    {t("landing.calculator.balance")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {series.map((point) => (
                  <tr key={point.year}>
                    <th scope="row">{point.year}</th>
                    <td className="text-end">
                      {number.format(point.contributed)}
                    </td>
                    <td className="text-end">{number.format(point.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </TableRegion>
          </details>
        </div>
      </div>
    </section>
  );
}
