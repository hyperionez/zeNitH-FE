import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouter } from "@tanstack/react-router";
import {
  isColdBootPending,
  markAppEntered,
  prefersReducedMotion,
  readAutoSkipSplash,
  readSplashStyle,
} from "./preferences";
import { SplashOverlay, type SplashRun } from "./SplashOverlay";

export type AppDestination =
  | "/summary"
  | "/assets"
  | "/events"
  | "/risk"
  | "/news"
  | "/assistant"
  | "/proposals"
  | "/reconcile"
  | "/verify"
  | "/settings";

interface SplashApi {
  active: boolean;
  arrived: boolean;
  launch: (destination: AppDestination, source?: Element | null) => void;
  replay: () => void;
}

const launchDuration = 1600;
const coldBootDuration = 1100;
const arrivalDuration = 900;

const SplashApiContext = createContext<SplashApi>({
  active: false,
  arrived: false,
  launch: () => undefined,
  replay: () => undefined,
});

export function useSplash() {
  return useContext(SplashApiContext);
}

function newRun(durationMs: number, source: DOMRect | null): SplashRun {
  return {
    id: performance.now(),
    durationMs,
    source,
    style: readSplashStyle(),
  };
}

export function SplashTransitionProvider({
  children,
}: {
  children: ReactNode;
}) {
  const navigate = useNavigate();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [run, setRun] = useState<SplashRun | null>(() =>
    isColdBootPending() &&
    router.state.location.pathname !== "/landing" &&
    !prefersReducedMotion() &&
    !readAutoSkipSplash()
      ? newRun(coldBootDuration, null)
      : null,
  );
  const [revealed, setRevealed] = useState(false);
  const [arrived, setArrived] = useState(false);
  const running = useRef(run !== null);

  useEffect(() => {
    running.current = run !== null;
    if (run === null && isColdBootPending()) {
      markAppEntered();
    }
  }, [run]);

  useEffect(() => {
    if (!arrived) {
      return;
    }
    const timer = window.setTimeout(() => {
      setArrived(false);
    }, arrivalDuration);
    return () => {
      window.clearTimeout(timer);
    };
  }, [arrived]);

  const isReady = useCallback(
    () =>
      queryClient.isFetching({
        predicate: (query) =>
          query.state.data === undefined && query.state.error === null,
      }) === 0,
    [queryClient],
  );

  const reveal = useCallback(() => {
    setRevealed(true);
  }, []);

  const finish = useCallback(() => {
    markAppEntered();
    setRun(null);
    setRevealed(false);
    setArrived(true);
    window.requestAnimationFrame(() => {
      document.getElementById("content")?.focus();
    });
  }, []);

  const launch = useCallback(
    (destination: AppDestination, source?: Element | null) => {
      if (running.current) {
        return;
      }
      if (prefersReducedMotion() || readAutoSkipSplash()) {
        markAppEntered();
        void navigate({ to: destination, viewTransition: { types: ["fade"] } });
        return;
      }
      running.current = true;
      setRevealed(false);
      setRun(newRun(launchDuration, source?.getBoundingClientRect() ?? null));
      void navigate({ to: destination, viewTransition: false });
    },
    [navigate],
  );

  const replay = useCallback(() => {
    if (running.current || prefersReducedMotion()) {
      return;
    }
    running.current = true;
    setRevealed(false);
    setRun(newRun(launchDuration, null));
  }, []);

  const api = useMemo(
    () => ({ active: run !== null, arrived, launch, replay }),
    [run, arrived, launch, replay],
  );

  return (
    <SplashApiContext value={api}>
      <div
        className="contents"
        inert={run !== null}
        data-splash-concealed={run !== null && !revealed ? "" : undefined}
        data-splash-flight={run !== null ? "" : undefined}
      >
        {children}
      </div>
      {run === null ? null : (
        <SplashOverlay
          key={run.id}
          run={run}
          isReady={isReady}
          onReveal={reveal}
          onDone={finish}
        />
      )}
    </SplashApiContext>
  );
}
