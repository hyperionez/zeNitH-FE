import { useCallback, useEffect, useRef, useState } from "react";
import { useRefreshMarket } from "./api";
import type { MarketRefreshDto } from "./types";

export const refreshMinuteAfterHour = 2;

export function nextRefreshAt(now: number) {
  const slot = new Date(now);
  slot.setUTCMinutes(refreshMinuteAfterHour, 0, 0);
  if (slot.getTime() <= now) {
    slot.setUTCHours(slot.getUTCHours() + 1);
  }
  return slot.getTime();
}

export function useMarketRefresh(enabled: boolean) {
  const { mutate } = useRefreshMarket();
  const [report, setReport] = useState<MarketRefreshDto>();
  const runRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    let active = true;
    let inFlight = false;
    let again = false;
    let due = Date.now();
    let timer: number | undefined;

    const run = () => {
      if (inFlight) {
        again = true;
        return;
      }
      inFlight = true;
      mutate(undefined, {
        onSuccess: (next) => {
          if (active) {
            setReport(next);
          }
        },
        onSettled: () => {
          inFlight = false;
          if (again && active) {
            again = false;
            run();
          }
        },
      });
    };
    const fire = () => {
      run();
      due = nextRefreshAt(Date.now());
      arm();
    };
    const arm = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(fire, Math.max(0, due - Date.now()));
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        window.clearTimeout(timer);
      } else if (Date.now() >= due) {
        fire();
      } else {
        arm();
      }
    };

    runRef.current = run;
    if (document.visibilityState !== "hidden") {
      fire();
    }
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      active = false;
      runRef.current = () => undefined;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [enabled, mutate]);

  const requestRefresh = useCallback(() => {
    runRef.current();
  }, []);

  return { report, requestRefresh };
}
