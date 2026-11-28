import { useSyncExternalStore } from "react";

const motionQuery = "(prefers-reduced-motion: no-preference)";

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

export function useMotionAllowed() {
  return useSyncExternalStore(subscribe, () => queryList()?.matches ?? false);
}
