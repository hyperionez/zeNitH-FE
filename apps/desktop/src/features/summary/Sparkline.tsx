import { useState } from "react";
import { formatDay, formatSignedPercent } from "@/lib/format";
import { compoundReturns } from "./returns";
import type { PerformanceOverviewDto } from "./types";

const width = 160;
const height = 28;
const span = 30;

export function Sparkline({
  daily,
  hidden,
  label,
}: {
  daily: PerformanceOverviewDto["daily"];
  hidden: boolean;
  label: string;
}) {
  const [index, setIndex] = useState<number | null>(null);
  if (hidden) {
    return (
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${String(width)} ${String(height)}`}
        preserveAspectRatio="none"
        className="overview-sparkline"
      >
        <line
          x1="0"
          y1={height / 2}
          x2={width}
          y2={height / 2}
          stroke="var(--chart-axis)"
          strokeDasharray="4 4"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    );
  }
  const rows = daily.filter((row) => row.value !== null).slice(-span);
  if (rows.length < 2) {
    return null;
  }
  const plotted = rows.map((row) => Number(row.value));
  const lowest = Math.min(...plotted);
  const range = Math.max(...plotted) - lowest || 1;
  const points = plotted
    .map((value, position) => {
      const x = (position / (plotted.length - 1)) * width;
      const y = height - 2 - ((value - lowest) / range) * (height - 4);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  const changes = compoundReturns(
    rows.map((row, position) => (position === 0 ? "0" : row.daily_return)),
  );
  const active = index === null ? undefined : rows.at(index);
  const change = index === null ? undefined : changes.at(index);
  return (
    <span aria-hidden="true" className="relative block">
      {active === undefined || change === undefined ? null : (
        <span className="overview-sparkline-readout">
          {formatDay(active.day)} · {label}{" "}
          {formatSignedPercent(String(change))}
        </span>
      )}
      <svg
        viewBox={`0 0 ${String(width)} ${String(height)}`}
        preserveAspectRatio="none"
        className="overview-sparkline"
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const fraction = (event.clientX - box.left) / (box.width || 1);
          setIndex(
            Math.round(Math.min(1, Math.max(0, fraction)) * (rows.length - 1)),
          );
        }}
        onPointerLeave={() => {
          setIndex(null);
        }}
      >
        <polyline
          points={points}
          fill="none"
          stroke="var(--accent-text)"
          strokeWidth="1.5"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </span>
  );
}
