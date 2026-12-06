import { useCallback, useEffect, useRef, type ReactNode } from "react";

export const nativeInterest =
  typeof HTMLButtonElement !== "undefined" &&
  "interestForElement" in HTMLButtonElement.prototype;

const showDelay = 300;
const hideDelay = 150;

function nativeTooltipOpen() {
  try {
    return document.querySelector(".dock-tooltip:popover-open") !== null;
  } catch {
    return false;
  }
}

export function useDockTooltips() {
  const openTooltip = useRef<HTMLElement | null>(null);
  const showTimer = useRef<number | undefined>(undefined);
  const hideTimer = useRef<number | undefined>(undefined);

  const clearTimers = useCallback(() => {
    window.clearTimeout(showTimer.current);
    window.clearTimeout(hideTimer.current);
  }, []);

  const hide = useCallback(() => {
    clearTimers();
    openTooltip.current?.hidePopover();
    openTooltip.current = null;
  }, [clearTimers]);

  const show = useCallback(
    (id: string) => {
      clearTimers();
      const tooltip = document.getElementById(id);
      if (tooltip === null || openTooltip.current === tooltip) {
        return;
      }
      openTooltip.current?.hidePopover();
      tooltip.showPopover();
      openTooltip.current = tooltip;
    },
    [clearTimers],
  );

  useEffect(() => clearTimers, [clearTimers]);

  const scheduleHide = useCallback(() => {
    clearTimers();
    hideTimer.current = window.setTimeout(hide, hideDelay);
  }, [clearTimers, hide]);

  const triggerProps = useCallback(
    (id: string) =>
      nativeInterest
        ? { interestfor: id, "aria-labelledby": id }
        : {
            interestfor: id,
            "aria-labelledby": id,
            onPointerEnter: () => {
              clearTimers();
              if (openTooltip.current === null) {
                showTimer.current = window.setTimeout(() => {
                  show(id);
                }, showDelay);
              } else {
                show(id);
              }
            },
            onPointerLeave: scheduleHide,
            onFocus: () => {
              show(id);
            },
            onBlur: hide,
          },
    [clearTimers, hide, scheduleHide, show],
  );

  const tooltipProps = useCallback(
    () =>
      nativeInterest
        ? {}
        : { onPointerEnter: clearTimers, onPointerLeave: scheduleHide },
    [clearTimers, scheduleHide],
  );

  const dismiss = useCallback(() => {
    if (nativeInterest) {
      return nativeTooltipOpen();
    }
    if (openTooltip.current === null) {
      return false;
    }
    hide();
    return true;
  }, [hide]);

  return { triggerProps, tooltipProps, dismiss, hide };
}

export function DockTooltip({
  id,
  children,
  onPointerEnter,
  onPointerLeave,
}: {
  id: string;
  children: ReactNode;
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
}) {
  return (
    <div
      id={id}
      popover="hint"
      className="dock-tooltip"
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
    >
      {children}
    </div>
  );
}
