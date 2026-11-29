import type { ReactNode } from "react";
import { formatIndex, formatPercent, formatSignedPercent } from "@/lib/format";

export function percent(value: string | null | undefined) {
  return value === null || value === undefined ? "—" : formatPercent(value);
}

export function signedPercent(value: string | null | undefined) {
  return value === null || value === undefined
    ? "—"
    : formatSignedPercent(value);
}

export function ratio(value: string | null | undefined) {
  return value === null || value === undefined ? "—" : formatIndex(value);
}

export function Figures({
  items,
}: {
  items: { label: string; value: string; hint?: string }[];
}) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3 xl:grid-cols-6">
      {items.map((item) => (
        <div key={item.label} className="flex flex-col gap-1">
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
  children,
}: {
  id: string;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4">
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
