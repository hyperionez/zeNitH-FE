import { useEffect, useState } from "react";

const duration = 480;
let counted = false;

function motionAllowed() {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: no-preference)").matches
  );
}

export function useCountUp(hidden: boolean) {
  const [animates, setAnimates] = useState(
    () => !hidden && !counted && motionAllowed(),
  );
  const [progress, setProgress] = useState(0);
  if (hidden && animates) {
    setAnimates(false);
  }
  useEffect(() => {
    if (!animates) {
      return undefined;
    }
    counted = true;
    const began = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const elapsed = Math.min(1, Math.max(0, now - began) / duration);
      setProgress(1 - (1 - elapsed) ** 3);
      if (elapsed < 1) {
        frame = requestAnimationFrame(tick);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [animates]);
  return !animates || progress >= 1
    ? undefined
    : (text: string) =>
        text.replace(/\d/g, (digit) =>
          String(Math.floor(Number(digit) * progress)),
        );
}
