import type { ReactNode } from "react";
import { formatIndex, formatPercent, formatSignedPercent } from "@/lib/format";

const decimalPattern = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;

export function finiteText(value: string | null | undefined) {
  if (value === null || value === undefined) {
    return null;
  }
  const trimmed = value.trim();
  if (!decimalPattern.test(trimmed)) {
    return null;
  }
  return Number.isFinite(Number(trimmed)) ? trimmed : null;
}

function nonNegativeText(value: string | null | undefined) {
  const text = finiteText(value);
  if (text === null || text.startsWith("-") || Number(text) < 0) {
    return null;
  }
  return text;
}

export function magnitude(value: string | null | undefined) {
  const text = nonNegativeText(value);
  return text === null ? "—" : formatPercent(text);
}

export function share(value: string | null | undefined) {
  const text = nonNegativeText(value);
  return text === null || Number(text) > 1 ? "—" : formatPercent(text);
}

export function percent(value: string | null | undefined) {
  const text = finiteText(value);
  return text === null ? "—" : formatPercent(text);
}

export function signedPercent(value: string | null | undefined) {
  const text = finiteText(value);
  return text === null ? "—" : formatSignedPercent(text);
}

export function ratio(value: string | null | undefined) {
  const text = finiteText(value);
  return text === null ? "—" : formatIndex(text);
}

export function Figures({
  items,
}: {
  items: { label: string; value: string; hint?: string }[];
}) {
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
      {items.map((item) => (
        <div key={item.label} className="zenith-card flex flex-col gap-1 p-4">
          <dt className="text-sm text-muted-foreground">{item.label}</dt>
          <dd className="text-2xl font-medium tabular-nums">{item.value}</dd>
          {item.hint === undefined ? null : (
            <dd className="text-xs text-muted-foreground">{item.hint}</dd>
          )}
        </div>
      ))}
    </dl>
  );
}

export function Section({
  id,
  title,
  description,
  card = false,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  card?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className={
        card ? "zenith-card flex flex-col gap-4 p-5" : "flex flex-col gap-4"
      }
    >
      <div className="flex flex-col gap-1">
        <h2 id={id} className="text-lg font-medium">
          {title}
        </h2>
        {description === undefined ? null : (
          <p className="text-sm text-muted-foreground">{description}</p>
        )}
      </div>
      {children}
    </section>
  );
}
