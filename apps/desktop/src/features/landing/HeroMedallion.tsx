import { useEffect, useRef, type Ref, type RefObject } from "react";
import { EmblemCore } from "@/app/splash/EmblemCore";

export type MedallionStyle = "toon" | "glass";

const starCount = 130;
const orbitPeriod = 9000;

const stars = Array.from({ length: starCount }, (_, index) => ({
  x: (index * 0.618034) % 1,
  y: (index * 0.754878) % 1,
  size: 1 + ((index * 7) % 5) / 2,
  phase: (index * 2.39996) % (Math.PI * 2),
}));

function drawStar(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
) {
  context.beginPath();
  context.moveTo(x, y - size * 2);
  context.quadraticCurveTo(x, y, x + size * 2, y);
  context.quadraticCurveTo(x, y, x, y + size * 2);
  context.quadraticCurveTo(x, y, x - size * 2, y);
  context.quadraticCurveTo(x, y, x, y - size * 2);
  context.fill();
}

function paintStage(
  canvas: HTMLCanvasElement,
  anchor: Element | null,
  time: number,
) {
  const context = canvas.getContext("2d");
  if (context === null) {
    return;
  }
  const ratio = window.devicePixelRatio;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (canvas.width !== Math.round(width * ratio)) {
    canvas.width = Math.round(width * ratio);
  }
  if (canvas.height !== Math.round(height * ratio)) {
    canvas.height = Math.round(height * ratio);
  }
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  const color = getComputedStyle(canvas).color;
  context.fillStyle = color;
  context.strokeStyle = color;

  for (const star of stars) {
    context.globalAlpha = 0.12 + 0.18 * (1 + Math.sin(time / 900 + star.phase));
    drawStar(context, star.x * width, star.y * height, star.size);
  }

  const bounds = anchor?.getBoundingClientRect();
  if (bounds !== undefined && bounds.width > 0) {
    const x = bounds.left + bounds.width / 2;
    const y = bounds.top + bounds.height / 2;
    const angle = (time / orbitPeriod) * Math.PI * 2;
    const radius = bounds.width * 0.68;
    context.globalAlpha = 0.34;
    context.lineWidth = 1.6;
    context.beginPath();
    context.ellipse(x, y, radius, radius * 0.4, -0.42, 0, Math.PI * 2);
    context.stroke();
    context.globalAlpha = 1;
    drawStar(
      context,
      x +
        radius * Math.cos(angle) * Math.cos(-0.42) -
        radius * 0.4 * Math.sin(angle) * Math.sin(-0.42),
      y +
        radius * Math.cos(angle) * Math.sin(-0.42) +
        radius * 0.4 * Math.sin(angle) * Math.cos(-0.42),
      3,
    );
  }
  context.globalAlpha = 1;
}

function useStage(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  anchorRef: RefObject<HTMLElement | null>,
  paused: boolean,
) {
  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) {
      return;
    }
    let frame = 0;
    const draw = (time: number) => {
      paintStage(canvas, anchorRef.current, paused ? 0 : time);
      if (!paused) {
        frame = window.requestAnimationFrame(draw);
      }
    };
    const redraw = () => {
      if (paused) {
        draw(0);
      }
    };
    frame = window.requestAnimationFrame(draw);
    const observer = new MutationObserver(redraw);
    const scheme = document.querySelector('meta[name="color-scheme"]');
    if (scheme !== null) {
      observer.observe(scheme, { attributes: true });
    }
    window.addEventListener("resize", redraw);
    document.addEventListener("scroll", redraw, true);
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", redraw);
      document.removeEventListener("scroll", redraw, true);
    };
  }, [canvasRef, anchorRef, paused]);
}

function useParallax(
  anchorRef: RefObject<HTMLElement | null>,
  paused: boolean,
) {
  useEffect(() => {
    const anchor = anchorRef.current;
    if (anchor === null || paused) {
      return;
    }
    const tilt = (event: PointerEvent) => {
      const x = event.clientX / window.innerWidth - 0.5;
      const y = event.clientY / window.innerHeight - 0.5;
      anchor.style.setProperty("--tilt-x", `${String(x * 14)}px`);
      anchor.style.setProperty("--tilt-y", `${String(y * 14)}px`);
    };
    window.addEventListener("pointermove", tilt);
    return () => {
      window.removeEventListener("pointermove", tilt);
      anchor.style.removeProperty("--tilt-x");
      anchor.style.removeProperty("--tilt-y");
    };
  }, [anchorRef, paused]);
}

export function HeroMedallion({
  ref,
  style,
  paused,
  label,
  onOpen,
}: {
  ref: Ref<HTMLButtonElement>;
  style: MedallionStyle;
  paused: boolean;
  label: string;
  onOpen: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const anchorRef = useRef<HTMLSpanElement>(null);
  useStage(canvasRef, anchorRef, paused);
  useParallax(anchorRef, paused);

  return (
    <>
      <canvas ref={canvasRef} aria-hidden="true" className="landing-stage" />
      <button
        ref={ref}
        type="button"
        id="hero-bubble-wrap"
        aria-label={label}
        data-style={style}
        className="hero-bubble"
        onClick={onOpen}
      >
        <span ref={anchorRef} className="hero-bubble-tilt">
          <EmblemCore className="hero-bubble-core" />
        </span>
      </button>
    </>
  );
}
