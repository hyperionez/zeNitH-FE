import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import logoMarkUrl from "@/assets/brand/logo-mark.png";
import { paintMarkPlate } from "./mark-plate";
import { createRipple, type Ripple } from "./ripple";
import { createShatter, type Shatter } from "./shatter";
import "./splash.css";

const timeline = {
  colourStart: 350,
  colourDuration: 550,
  lockupStart: 900,
  lockupDuration: 850,
  lockupRevealedAt: 500,
  lockupHoldUntil: 600,
  rippleStart: 1750,
  rippleEnd: 2400,
  shatterStart: 2050,
  end: 3000,
  reducedEnd: 450,
} as const;

const exitTimeout = 2000;
const reducedMotionQuery = "(prefers-reduced-motion: reduce)";
const touchPoint = { x: 0.6, y: 0.38 };
const easeInOut = "cubic-bezier(0.65, 0, 0.35, 1)";
const easeOut = "cubic-bezier(0.22, 1, 0.36, 1)";
const easeIn = "cubic-bezier(0.55, 0, 1, 0.45)";
const wordmarkHidden = "inset(-25% 100% -25% 0)";
const wordmarkShown = "inset(-25% 0 -25% 0)";

function startIntroAnimations(
  mark: HTMLElement,
  lockup: HTMLElement,
  wordmark: HTMLElement,
) {
  const revealed = timeline.lockupRevealedAt / timeline.lockupDuration;
  const held = timeline.lockupHoldUntil / timeline.lockupDuration;
  const lockupTiming: KeyframeAnimationOptions = {
    delay: timeline.lockupStart,
    duration: timeline.lockupDuration,
    fill: "both",
  };
  return [
    mark.animate([{ translate: "0 0" }, { translate: "60% 0" }], {
      pseudoElement: "::before",
      delay: timeline.colourStart,
      duration: timeline.colourDuration,
      easing: easeInOut,
      fill: "both",
    }),
    lockup.animate(
      [
        { translate: "0 0", easing: easeOut },
        { translate: "var(--splash-lockup-centred) 0", offset: revealed },
        {
          translate: "var(--splash-lockup-centred) 0",
          offset: held,
          easing: easeInOut,
        },
        { translate: "0 0" },
      ],
      lockupTiming,
    ),
    wordmark.animate(
      [
        { clipPath: wordmarkHidden, easing: easeOut },
        { clipPath: wordmarkShown, offset: revealed },
        { clipPath: wordmarkShown, offset: held, easing: easeIn },
        { clipPath: wordmarkHidden },
      ],
      lockupTiming,
    ),
  ];
}

function Splash({ onDone }: { onDone: () => void }) {
  const [reducedMotion] = useState(
    () => window.matchMedia(reducedMotionQuery).matches,
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const lockupRef = useRef<HTMLSpanElement>(null);
  const markRef = useRef<HTMLSpanElement>(null);
  const wordmarkRef = useRef<HTMLSpanElement>(null);
  const fragmentsRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    const lockup = lockupRef.current;
    const mark = markRef.current;
    const fragmentsCanvas = fragmentsRef.current;
    if (!root || !lockup || !mark || !fragmentsCanvas) {
      return;
    }
    const startedAt = performance.now();
    const timers: number[] = [];
    let frame = 0;
    let active = true;
    let exiting = false;
    let ripple: Ripple | null = null;
    let image: HTMLImageElement | null = null;
    let imageReady = false;
    const animations: Animation[] = [];

    const stopMotion = () => {
      timers.forEach((timer) => {
        window.clearTimeout(timer);
      });
      cancelAnimationFrame(frame);
    };

    const finish = () => {
      if (exiting) {
        return;
      }
      exiting = true;
      stopMotion();
      root.toggleAttribute("data-exiting", true);
      const running = root.getAnimations();
      if (running.length === 0) {
        onDone();
        return;
      }
      void Promise.race([
        Promise.allSettled(running.map((animation) => animation.finished)),
        new Promise((resolve) => setTimeout(resolve, exitTimeout)),
      ]).then(() => {
        if (active) {
          onDone();
        }
      });
    };

    const startCanvasPhase = () => {
      if (!imageReady || !image) {
        return;
      }
      const pixelRatio = window.devicePixelRatio;
      const ink = getComputedStyle(root).backgroundColor;
      const plate = paintMarkPlate(mark, image, ink, pixelRatio);
      if (!plate) {
        return;
      }
      const touchX = plate.margin + plate.markWidth * touchPoint.x;
      const touchY = plate.margin + plate.markHeight * touchPoint.y;
      ripple = createRipple(
        plate.canvas,
        {
          x: touchX / plate.canvas.width,
          y: 1 - touchY / plate.canvas.height,
        },
        (timeline.rippleEnd - timeline.rippleStart) / 1000,
      );
      if (ripple) {
        ripple.canvas.className = "splash-ripple";
        ripple.canvas.style.left = `${String(plate.left / pixelRatio)}px`;
        ripple.canvas.style.top = `${String(plate.top / pixelRatio)}px`;
        ripple.canvas.style.width = `${String(plate.canvas.width / pixelRatio)}px`;
        ripple.canvas.style.height = `${String(plate.canvas.height / pixelRatio)}px`;
        root.append(ripple.canvas);
      }

      fragmentsCanvas.width = Math.round(window.innerWidth * pixelRatio);
      fragmentsCanvas.height = Math.round(window.innerHeight * pixelRatio);
      const surface = document.createElement("canvas");
      surface.width = fragmentsCanvas.width;
      surface.height = fragmentsCanvas.height;
      const surfaceContext = surface.getContext("2d");
      const shatter: Shatter | null = surfaceContext
        ? createShatter(
            fragmentsCanvas,
            { x: plate.left + touchX, y: plate.top + touchY },
            pixelRatio,
            timeline.end - timeline.shatterStart,
          )
        : null;

      const drawFrame = (now: number) => {
        const elapsed = now - startedAt;
        const rippling =
          ripple !== null &&
          !ripple.isLost() &&
          elapsed >= timeline.rippleStart &&
          elapsed < timeline.rippleEnd;
        if (rippling) {
          ripple?.render((elapsed - timeline.rippleStart) / 1000);
        }
        if (elapsed < timeline.shatterStart || !shatter || !surfaceContext) {
          root.dataset.phase = rippling ? "ripple" : "";
        } else {
          root.dataset.phase = "shatter";
          surfaceContext.fillStyle = ink;
          surfaceContext.fillRect(0, 0, surface.width, surface.height);
          surfaceContext.drawImage(
            rippling && ripple ? ripple.canvas : plate.canvas,
            plate.left,
            plate.top,
          );
          shatter.draw(elapsed - timeline.shatterStart, surface);
        }
        if (elapsed < timeline.end) {
          frame = requestAnimationFrame(drawFrame);
        }
      };
      frame = requestAnimationFrame(drawFrame);
    };

    const reducedMotionList = window.matchMedia(reducedMotionQuery);
    const handleMotionChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        finish();
      }
    };
    reducedMotionList.addEventListener("change", handleMotionChange);
    window.addEventListener("click", finish);
    window.addEventListener("keydown", finish);

    if (reducedMotion) {
      timers.push(window.setTimeout(finish, timeline.reducedEnd));
    } else {
      const wordmark = wordmarkRef.current;
      if (wordmark) {
        animations.push(...startIntroAnimations(mark, lockup, wordmark));
      }
      image = new Image();
      image.addEventListener("load", () => {
        imageReady = true;
      });
      image.src = logoMarkUrl;
      timers.push(
        window.setTimeout(startCanvasPhase, timeline.rippleStart),
        window.setTimeout(finish, timeline.end),
      );
    }

    return () => {
      active = false;
      stopMotion();
      reducedMotionList.removeEventListener("change", handleMotionChange);
      window.removeEventListener("click", finish);
      window.removeEventListener("keydown", finish);
      animations.forEach((animation) => {
        animation.cancel();
      });
      ripple?.dispose();
    };
  }, [onDone, reducedMotion]);

  return (
    <div
      ref={rootRef}
      aria-hidden="true"
      className="splash"
      data-splash=""
      data-motion={reducedMotion ? "reduced" : "full"}
    >
      <span ref={lockupRef} className="brand-lockup splash-lockup">
        <span ref={markRef} className="brand-mark splash-mark" />
        {!reducedMotion && (
          <span ref={wordmarkRef} className="brand-wordmark splash-wordmark">
            zenith
          </span>
        )}
      </span>
      <canvas ref={fragmentsRef} className="splash-fragments" />
    </div>
  );
}

export function SplashGate({ children }: { children: ReactNode }) {
  const [splashVisible, setSplashVisible] = useState(true);
  const hideSplash = useCallback(() => {
    setSplashVisible(false);
  }, []);

  return (
    <>
      <div inert={splashVisible}>{children}</div>
      {splashVisible && <Splash onDone={hideSplash} />}
    </>
  );
}
