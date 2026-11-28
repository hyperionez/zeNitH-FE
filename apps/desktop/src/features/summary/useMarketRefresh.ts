import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { useRefreshMarket } from "./api";
import type { MarketRefreshDto } from "./types";

export const refreshMinuteAfterHour = 2;
const hourMs = 3_600_000;

let lastCompletedSlot = Number.NEGATIVE_INFINITY;
let inFlight: { slot: number; done: Promise<void> } | null = null;
let lastReport: MarketRefreshDto | undefined;
const reportListeners = new Set<() => void>();

export function resetMarketRefreshState() {
  lastCompletedSlot = Number.NEGATIVE_INFINITY;
  inFlight = null;
  lastReport = undefined;
}

export function currentRefreshSlot(now: number) {
  const slot = new Date(now);
  slot.setUTCMinutes(refreshMinuteAfterHour, 0, 0);
  return slot.getTime() > now ? slot.getTime() - hourMs : slot.getTime();
}

export function nextRefreshAt(now: number) {
  return currentRefreshSlot(now) + hourMs;
}

function subscribeReport(listener: () => void) {
  reportListeners.add(listener);
  return () => {
    reportListeners.delete(listener);
  };
}

export function useMarketRefresh(enabled: boolean) {
  const { mutateAsync } = useRefreshMarket();
  const report = useSyncExternalStore(subscribeReport, () => lastReport);
  const runRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    let active = true;
    let queued = false;
    let due = Number.POSITIVE_INFINITY;
    let timer: number | undefined;

    const run = (slot: number) => {
      if (inFlight !== null) {
        if (!queued) {
          queued = true;
          void inFlight.done.then(() => {
            queued = false;
            if (active) {
              run(currentRefreshSlot(Date.now()));
            }
          });
        }
        return;
      }
      const done = mutateAsync()
        .then(
          (next) => {
            lastCompletedSlot = Math.max(lastCompletedSlot, slot);
            lastReport = next;
            reportListeners.forEach((listener) => {
              listener();
            });
          },
          () => undefined,
        )
        .finally(() => {
          inFlight = null;
        });
      inFlight = { slot, done };
    };
    const arm = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(onTimer, Math.max(0, due - Date.now()));
    };
    const tick = () => {
      const now = Date.now();
      const slot = currentRefreshSlot(now);
      if (slot > lastCompletedSlot && inFlight?.slot !== slot) {
        run(slot);
      }
      due = nextRefreshAt(now);
      arm();
    };
    const onTimer = () => {
      if (Date.now() < due) {
        arm();
      } else {
        tick();
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        window.clearTimeout(timer);
      } else {
        tick();
      }
    };

    runRef.current = () => {
      run(currentRefreshSlot(Date.now()));
    };
    if (document.visibilityState !== "hidden") {
      tick();
    }
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      active = false;
      runRef.current = () => undefined;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [enabled, mutateAsync]);

  const requestRefresh = useCallback(() => {
    runRef.current();
  }, []);

  return { report, requestRefresh };
}
