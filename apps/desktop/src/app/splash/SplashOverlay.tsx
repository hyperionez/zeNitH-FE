import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { EmblemCore } from "./EmblemCore";
import type { SplashStyle } from "./preferences";

export type SplashPhase = "hero" | "waiting" | "morph";

export interface SplashRun {
  id: number;
  durationMs: number;
  style: SplashStyle;
  source: DOMRect | null;
}

const slotSize = 152;
const gatePoint = 0.56;
const morphPoint = 0.76;
const maximumWait = 6000;
const pollInterval = 100;
const minimumMorph = 240;
const glintPath = "M12 1 Q13 11 23 12 Q13 13 12 23 Q11 13 1 12 Q11 11 12 1 Z";

function pixels(value: number) {
  return `${String(value)}px`;
}

function sourceOffset(source: DOMRect | null) {
  if (source === null || source.width === 0) {
    return { x: 0, y: 0, scale: 0.88 };
  }
  return {
    x: source.left + source.width / 2 - window.innerWidth / 2,
    y: source.top + source.height / 2 - window.innerHeight / 2,
    scale: source.width / slotSize,
  };
}

function dockTarget() {
  const logo = document.getElementById("nav-center-logo");
  const bounds = logo?.getBoundingClientRect();
  if (bounds === undefined || bounds.width === 0) {
    return { x: 0, y: 0, scale: 0.24 };
  }
  return {
    x: bounds.left + bounds.width / 2 - window.innerWidth / 2,
    y: bounds.top + bounds.height / 2 - window.innerHeight / 2,
    scale: bounds.width / slotSize,
  };
}

export function SplashOverlay({
  run,
  isReady,
  onReveal,
  onDone,
}: {
  run: SplashRun;
  isReady: () => boolean;
  onReveal: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const [phase, setPhase] = useState<SplashPhase>("hero");
  const [dissolving, setDissolving] = useState(false);
  const moverRef = useRef<HTMLDivElement>(null);
  const morphDuration = Math.max(minimumMorph, run.durationMs * 0.22);

  useEffect(() => {
    const timers: number[] = [];
    const startedAt = performance.now();
    const later = (action: () => void, delay: number) => {
      timers.push(window.setTimeout(action, delay));
    };

    function morph() {
      const target = dockTarget();
      const mover = moverRef.current;
      mover?.style.setProperty("--splash-to-x", pixels(target.x));
      mover?.style.setProperty("--splash-to-y", pixels(target.y));
      mover?.style.setProperty("--splash-to-scale", String(target.scale));
      setPhase("morph");
      onReveal();
      later(() => {
        setDissolving(true);
      }, morphDuration * 0.45);
      later(onDone, morphDuration);
    }

    function release() {
      setPhase("hero");
      later(morph, run.durationMs * (morphPoint - gatePoint));
    }

    function waitForData() {
      if (isReady() || performance.now() - startedAt >= maximumWait) {
        release();
        return;
      }
      setPhase("waiting");
      later(waitForData, pollInterval);
    }

    function skip(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onDone();
      }
    }

    later(waitForData, run.durationMs * gatePoint);
    document.addEventListener("keydown", skip);
    return () => {
      timers.forEach((timer) => {
        window.clearTimeout(timer);
      });
      document.removeEventListener("keydown", skip);
    };
  }, [run, morphDuration, isReady, onReveal, onDone]);

  const offset = sourceOffset(run.source);
  const style = {
    "--splash-duration": `${String(run.durationMs)}ms`,
    "--splash-morph": `${String(morphDuration)}ms`,
    "--splash-from-x": pixels(offset.x),
    "--splash-from-y": pixels(offset.y),
    "--splash-from-scale": String(offset.scale),
  } as CSSProperties;

  return (
    <div
      role="status"
      aria-label={t("splash.loading")}
      className={`splash-overlay style-${run.style}`}
      data-phase={phase}
      data-dissolving={dissolving ? "" : undefined}
      style={style}
    >
      <div aria-hidden="true" className="splash-backdrop">
        <div className="splash-aurora" />
      </div>
      <div aria-hidden="true" className="splash-emblem-slot">
        <div ref={moverRef} className="splash-emblem-mover">
          <div className="splash-emblem-pop">
            <div className="splash-pulse-ring shell-layer" />
            <svg
              viewBox="0 0 184 184"
              className="splash-orbit-svg toon-only shell-layer"
            >
              <ellipse
                cx="92"
                cy="92"
                rx="84"
                ry="34"
                transform="rotate(-24 92 92)"
                fill="none"
                stroke="var(--accent-text)"
                strokeOpacity="0.34"
                strokeWidth="1.6"
              />
            </svg>
            <svg viewBox="0 0 152 152" className="splash-arc-svg shell-layer">
              <path
                className="splash-arc-path"
                d="M 76 147 A 71 71 0 0 1 76 5"
              />
              <path
                className="splash-arc-path"
                d="M 76 147 A 71 71 0 0 0 76 5"
              />
            </svg>
            <EmblemCore className="splash-core-svg" />
            <svg
              viewBox="0 0 24 24"
              className="sp-glint sp-glint-start toon-only shell-layer"
            >
              <path d={glintPath} />
            </svg>
            <svg
              viewBox="0 0 24 24"
              className="sp-glint sp-glint-end toon-only shell-layer"
            >
              <path d={glintPath} />
            </svg>
          </div>
        </div>
      </div>
    </div>
  );
}
