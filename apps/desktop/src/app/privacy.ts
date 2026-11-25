import { useSyncExternalStore } from "react";
import { readStorage, writeStorage } from "@/lib/storage";

const storageKey = "hide-amounts";
const listeners = new Set<() => void>();
let hidden = readStorage(storageKey) === "true";

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setAmountsHidden(next: boolean) {
  hidden = next;
  writeStorage(storageKey, next ? "true" : null);
  listeners.forEach((listener) => {
    listener();
  });
}

export function useAmountsHidden() {
  return useSyncExternalStore(subscribe, () => hidden);
}

export function toggleAmountsHidden() {
  setAmountsHidden(!hidden);
  return hidden;
}
