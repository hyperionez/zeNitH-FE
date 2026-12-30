import { useSyncExternalStore } from "react";
import { readStorage, writeStorage } from "@/lib/storage";

export type SplashStyle = "toon" | "minimal";

const styleKey = "zenith.splashStyle";
const autoSkipKey = "zenith.autoSkipSplash";
const enteredKey = "zenith_app_entered";
const reducedMotionQuery = "(prefers-reduced-motion: reduce)";

let coldBootRequested = false;

export function readSplashStyle(): SplashStyle {
  return readStorage(styleKey) === "minimal" ? "minimal" : "toon";
}

export function writeSplashStyle(style: SplashStyle) {
  writeStorage(styleKey, style === "minimal" ? style : null);
}

export function readAutoSkipSplash() {
  return readStorage(autoSkipKey) === "true";
}

export function writeAutoSkipSplash(skip: boolean) {
  writeStorage(autoSkipKey, skip ? "true" : null);
}

function subscribeToReducedMotion(listener: () => void) {
  if (typeof window.matchMedia !== "function") {
    return () => undefined;
  }
  const query = window.matchMedia(reducedMotionQuery);
  query.addEventListener("change", listener);
  return () => {
    query.removeEventListener("change", listener);
  };
}

export function useReducedMotion() {
  return useSyncExternalStore(subscribeToReducedMotion, prefersReducedMotion);
}

export function prefersReducedMotion() {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia(reducedMotionQuery).matches
  );
}

function hasEnteredApp() {
  try {
    return sessionStorage.getItem(enteredKey) === "1";
  } catch {
    return false;
  }
}

export function markAppEntered() {
  coldBootRequested = false;
  try {
    sessionStorage.setItem(enteredKey, "1");
  } catch {
    return;
  }
}

export function requestColdBootSplash() {
  coldBootRequested = true;
}

export function isColdBootPending() {
  return coldBootRequested && !hasEnteredApp();
}
