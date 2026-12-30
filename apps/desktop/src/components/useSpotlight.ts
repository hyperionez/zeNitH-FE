import { useCallback, useEffect, useRef, type PointerEvent } from "react";

const spotlightQuery =
  "(prefers-reduced-motion: no-preference) and (pointer: fine)";

function spotlightAllowed() {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia(spotlightQuery).matches
  );
}

export function useSpotlight() {
  const frame = useRef<number | null>(null);
  const pointer = useRef({ clientX: 0, clientY: 0 });
  const surface = useRef<HTMLElement | null>(null);

  useEffect(
    () => () => {
      if (frame.current !== null) {
        window.cancelAnimationFrame(frame.current);
        frame.current = null;
      }
    },
    [],
  );

  return useCallback((event: PointerEvent<HTMLElement>) => {
    if (event.pointerType === "touch" || !spotlightAllowed()) {
      return;
    }
    surface.current = event.currentTarget;
    pointer.current = { clientX: event.clientX, clientY: event.clientY };
    frame.current ??= window.requestAnimationFrame(() => {
      frame.current = null;
      const element = surface.current;
      if (element === null) {
        return;
      }
      const bounds = element.getBoundingClientRect();
      element.style.setProperty(
        "--mx",
        `${String(pointer.current.clientX - bounds.left)}px`,
      );
      element.style.setProperty(
        "--my",
        `${String(pointer.current.clientY - bounds.top)}px`,
      );
    });
  }, []);
}
