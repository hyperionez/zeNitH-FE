import { useState, useSyncExternalStore } from "react";
import { readStorage, writeStorage } from "@/lib/storage";

export type ColorScheme = "light" | "dark";

const storageKey = "color-scheme";
const systemDarkQuery = "(prefers-color-scheme: dark)";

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
  return window.matchMedia(systemDarkQuery).matches ? "dark" : "light";
}

function subscribeToSystemScheme(onChange: () => void) {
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

  function setOverride(next: ColorScheme | null) {
    writeStorage(storageKey, next);
    applyScheme(next);
    setStored(next);
  }

  return { stored, rendered: stored ?? system, setOverride };
}
