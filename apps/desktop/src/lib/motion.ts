import { useEffect, useState, useSyncExternalStore } from "react";

const motionQuery = "(prefers-reduced-motion: no-preference)";

export const chartEntryDuration = 2000;

function queryList() {
  return typeof window.matchMedia === "function"
    ? window.matchMedia(motionQuery)
    : null;
}

function subscribe(listener: () => void) {
  const list = queryList();
  list?.addEventListener("change", listener);
  return () => {
    list?.removeEventListener("change", listener);
  };
}

export function useChartEntryMotion() {
  const motionAllowed = useSyncExternalStore(
    subscribe,
    () => queryList()?.matches ?? false,
  );
  const [entering, setEntering] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setEntering(false);
    }, chartEntryDuration);
    return () => {
      window.clearTimeout(timer);
    };
  }, []);
  return motionAllowed && entering;
}
