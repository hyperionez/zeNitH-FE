import { useId } from "react";
import "./splash.css";

const bars = [
  { key: "low", x: 31, y: 48, height: 24, fill: "#68737d" },
  { key: "middle", x: 48.5, y: 40, height: 32, fill: "#a5b4c0" },
  { key: "high", x: 66, y: 32, height: 40, fill: "#01e6d7" },
];

export function EmblemCore({ className }: { className: string }) {
  const gradientId = useId();
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 108 108"
      className={className}
    >
      <defs>
        <radialGradient id={gradientId}>
          <stop offset="55%" stopColor="#01e6d7" stopOpacity="0.12" />
          <stop offset="80%" stopColor="#02766e" stopOpacity="0.42" />
          <stop offset="100%" stopColor="#01e6d7" stopOpacity="0.88" />
        </radialGradient>
      </defs>
      <circle
        className="toon-only shell-layer emblem-bubble"
        cx="54"
        cy="54"
        r="50"
        fill={`url(#${gradientId})`}
        stroke="#030504"
        strokeWidth="3"
      />
      <circle
        className="shell-layer"
        cx="54"
        cy="54"
        r="35"
        fill="#030504"
        stroke="#01e6d7"
        strokeWidth="2"
      />
      <g transform="skewX(-12) translate(11.5, 0)">
        {bars.map((bar) => (
          <rect
            key={bar.key}
            className="emblem-bar"
            x={bar.x}
            y={bar.y}
            width="11"
            height={bar.height}
            rx="2.5"
            fill={bar.fill}
            stroke="#030504"
            strokeWidth="1.6"
          />
        ))}
      </g>
      <g
        className="toon-only shell-layer"
        fill="none"
        stroke="#f4f7f6"
        strokeLinecap="round"
        strokeWidth="3"
      >
        <path d="M 19 36 A 41 41 0 0 1 39 16" />
        <path d="M 46 14 A 41 41 0 0 1 51 13.4" />
      </g>
    </svg>
  );
}
