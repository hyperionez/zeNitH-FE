import { useEffect, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { readStorage, writeStorage } from "@/lib/storage";

export type ColorScheme = "light" | "dark";

const storageKey = "color-scheme";
const systemDarkQuery = "(prefers-color-scheme: dark)";
const listeners = new Set<(next: ColorScheme | null) => void>();

export function readStoredScheme(): ColorScheme | null {
  const stored = readStorage(storageKey);
  return stored === "light" || stored === "dark" ? stored : null;
}

export function applyScheme(scheme: ColorScheme | null) {
  document
    .querySelector('meta[name="color-scheme"]')
    ?.setAttribute("content", scheme ?? "light dark");
}

function systemScheme(): ColorScheme {
  return typeof window.matchMedia === "function" &&
    window.matchMedia(systemDarkQuery).matches
    ? "dark"
    : "light";
}

function subscribeToSystemScheme(onChange: () => void) {
  if (typeof window.matchMedia !== "function") {
    return () => undefined;
  }
  const query = window.matchMedia(systemDarkQuery);
  query.addEventListener("change", onChange);
  return () => {
    query.removeEventListener("change", onChange);
  };
}

export function toggledOverride(stored: ColorScheme | null) {
  const system = systemScheme();
  const target: ColorScheme = (stored ?? system) === "dark" ? "light" : "dark";
  return target === system ? null : target;
}

export function useColorScheme() {
  const [stored, setStored] = useState(readStoredScheme);
  const system = useSyncExternalStore(subscribeToSystemScheme, systemScheme);

  useEffect(() => {
    listeners.add(setStored);
    return () => {
      listeners.delete(setStored);
    };
  }, []);

  function setOverride(next: ColorScheme | null) {
    writeStorage(storageKey, next);
    applyScheme(next);
    listeners.forEach((listener) => {
      listener(next);
    });
  }

  return { stored, rendered: stored ?? system, setOverride };
}

export function transitionColorScheme(
  origin: Element | null,
  apply: () => void,
) {
  const reduceMotion =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!("startViewTransition" in document) || reduceMotion) {
    apply();
    return Promise.resolve();
  }
  const bounds = origin?.getBoundingClientRect();
  const x =
    bounds === undefined
      ? window.innerWidth / 2
      : bounds.left + bounds.width / 2;
  const y =
    bounds === undefined
      ? window.innerHeight / 2
      : bounds.top + bounds.height / 2;
  const radius = Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y),
  );
  const transition = document.startViewTransition(() => {
    flushSync(apply);
  });
  void transition.ready.then(() =>
    document.documentElement.animate(
      {
        clipPath: [
          `circle(0px at ${String(x)}px ${String(y)}px)`,
          `circle(${String(radius)}px at ${String(x)}px ${String(y)}px)`,
        ],
      },
      {
        duration: 550,
        easing: "cubic-bezier(0.4, 0, 0.2, 1)",
        pseudoElement: "::view-transition-new(root)",
      },
    ),
  );
  return transition.finished;
}
