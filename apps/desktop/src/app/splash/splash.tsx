import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import logoMarkUrl from "@/assets/brand/logo-mark.png";
import { paintMarkPlate } from "./mark-plate";
import { createWaterScene, type WaterScene } from "./water";
import "./splash.css";

const timeline = {
  colourStart: 350,
  colourDuration: 550,
  lockupStart: 900,
  lockupDuration: 850,
  lockupRevealedAt: 500,
  lockupHoldUntil: 600,
  waterIn: 1750,
  touch: 2350,
  dissolve: 3000,
  stormPeak: 3200,
  end: 4200,
  reducedEnd: 450,
} as const;

const sceneTiming = {
  waterIn: timeline.waterIn / 1000,
  touch: timeline.touch / 1000,
  stormPeak: timeline.stormPeak / 1000,
  dissolve: timeline.dissolve / 1000,
  end: timeline.end / 1000,
};

const exitTimeout = 2000;
const reducedMotionQuery = "(prefers-reduced-motion: reduce)";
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
  const sceneRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    const lockup = lockupRef.current;
    const mark = markRef.current;
    const sceneCanvas = sceneRef.current;
    if (!root || !lockup || !mark || !sceneCanvas) {
      return;
    }
    const startedAt = performance.now();
    const timers: number[] = [];
    let frame = 0;
    let active = true;
    let exiting = false;
    let scene: WaterScene | null = null;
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

    const startScene = () => {
      if (!imageReady || !image) {
        return;
      }
      const pixelRatio = window.devicePixelRatio;
      const plate = paintMarkPlate(mark, image, pixelRatio);
      const activeScene =
        plate && createWaterScene(sceneCanvas, plate, pixelRatio, sceneTiming);
      if (!activeScene) {
        return;
      }
      scene = activeScene;
      const drawFrame = (now: number) => {
        const elapsed = now - startedAt;
        if (activeScene.isLost()) {
          root.removeAttribute("data-phase");
          return;
        }
        root.dataset.phase = elapsed < timeline.dissolve ? "water" : "dissolve";
        activeScene.render(elapsed / 1000);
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
        window.setTimeout(startScene, timeline.waterIn),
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
      scene?.dispose();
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
      <canvas ref={sceneRef} className="splash-scene" />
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
