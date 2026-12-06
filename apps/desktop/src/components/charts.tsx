import { useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TooltipContentProps } from "recharts";
import { TableRegion } from "./TableRegion";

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

export type BacktestSpan = "days90" | "days365";

export function SegmentedChoice<T extends string>({
  legend,
  options,
  value,
  onChange,
}: {
  legend: string;
  options: { value: T; label: ReactNode }[];
  value: T;
  onChange: (next: T) => void;
}) {
  const name = useId();
  return (
    <fieldset className="flex flex-wrap items-center gap-2">
      <legend className="sr-only">{legend}</legend>
      <span className="inline-flex rounded-lg border border-input p-0.5">
        {options.map((option) => (
          <label
            key={option.value}
            className="inline-flex min-h-8 cursor-pointer items-center rounded-md px-3 text-sm has-checked:bg-accent has-checked:font-semibold has-focus-visible:outline-2 has-focus-visible:outline-offset-2"
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => {
                onChange(option.value);
              }}
              className="sr-only"
            />
            {option.label}
          </label>
        ))}
      </span>
    </fieldset>
  );
}

export function WindowChoice({
  value,
  onChange,
}: {
  value: BacktestSpan;
  onChange: (next: BacktestSpan) => void;
}) {
  const { t } = useTranslation();
  return (
    <SegmentedChoice
      legend={t("summary.allocation.backtest.window")}
      value={value}
      onChange={onChange}
      options={[
        { value: "days90", label: t("summary.allocation.backtest.days90") },
        { value: "days365", label: t("summary.allocation.backtest.days365") },
      ]}
    />
  );
}

export function Swatch({
  color,
  line = false,
}: {
  color: string;
  line?: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      className={
        line
          ? "inline-block h-0.5 w-4 shrink-0 rounded-full"
          : "inline-block size-3 shrink-0 rounded-sm"
      }
      style={{ backgroundColor: color }}
    />
  );
}

export function ChartLegend({
  items,
  line = false,
}: {
  items: { key: string; label: string; color: string }[];
  line?: boolean;
}) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
      {items.map((item) => (
        <li key={item.key} className="inline-flex items-center gap-1.5">
          <Swatch color={item.color} line={line} />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

export function tooltipRow(props: TooltipContentProps): unknown {
  return props.active ? props.payload[0]?.payload : undefined;
}

export function ChartTooltip({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-lg border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md">
      {children}
    </div>
  );
}

export function DataDetails({
  caption,
  children,
}: {
  caption: string;
  children: () => ReactNode;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <details
      className="text-sm"
      onToggle={(event) => {
        setOpen(event.currentTarget.open);
      }}
    >
      <summary className="w-fit cursor-pointer text-link underline underline-offset-4">
        {t("summary.allocation.showData")}
      </summary>
      {open ? (
        <TableRegion
          caption={t("summary.allocation.dataCaption", { title: caption })}
          className="mt-2 max-h-80"
        >
          {children()}
        </TableRegion>
      ) : null}
    </details>
  );
}
