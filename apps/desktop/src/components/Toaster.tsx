import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type CSSProperties,
} from "react";
import { CircleAlert, CircleCheck, Info, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  announce,
  announcerIds,
  dismissToast,
  releasePendingToasts,
  useNotifications,
  type NotificationEntry,
} from "@/app/notifications";
import { Button } from "@/components/ui/button";

export const toneIcons = {
  error: CircleAlert,
  success: CircleCheck,
  info: Info,
};

export function isModalDialogOpen() {
  return document.querySelector("dialog:modal") !== null;
}

function Toast({
  entry,
  index,
  onClose,
  onFocusedRemoval,
}: {
  entry: NotificationEntry;
  index: number;
  onClose: (entry: NotificationEntry, toast: HTMLElement) => void;
  onFocusedRemoval: (toast: HTMLElement) => void;
}) {
  const { t } = useTranslation();
  const toastRef = useRef<HTMLDivElement>(null);
  const Icon = toneIcons[entry.tone];

  useLayoutEffect(() => {
    const toast = toastRef.current;
    if (toast && !toast.matches(":popover-open")) {
      toast.showPopover();
    }
    return () => {
      if (toast?.contains(document.activeElement)) {
        onFocusedRemoval(toast);
      }
    };
  }, [onFocusedRemoval]);

  return (
    <div
      ref={toastRef}
      popover="manual"
      data-tone={entry.tone}
      data-stacked={index > 0 ? "" : undefined}
      className="toast"
      style={
        {
          "--toast-name": `--toast-${String(index)}`,
          "--toast-anchor": `--toast-${String(index - 1)}`,
        } as CSSProperties
      }
    >
      <Icon className="toast-icon mt-0.5 size-5 shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="font-medium break-words">{entry.title}</p>
        {entry.description === undefined ? null : (
          <p className="break-words text-muted-foreground">
            {entry.description}
          </p>
        )}
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        data-toast-close=""
        aria-label={t("notifications.dismiss")}
        onClick={(event) => {
          const toast = event.currentTarget.closest<HTMLElement>("[popover]");
          if (toast) {
            onClose(entry, toast);
          }
        }}
      >
        <X />
      </Button>
    </div>
  );
}

export function Toaster({
  isModalOpen = isModalDialogOpen,
}: {
  isModalOpen?: () => boolean;
}) {
  const { t } = useTranslation();
  const entries = useNotifications();
  const regionRef = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const toasts = entries.filter((entry) => entry.toast === "shown").reverse();

  useEffect(() => {
    function release() {
      if (isModalOpen()) {
        return;
      }
      for (const entry of releasePendingToasts()) {
        announce(
          [entry.title, entry.description].filter(Boolean).join(". "),
          entry.tone === "error",
        );
      }
    }
    release();
    document.addEventListener("close", release, true);
    return () => {
      document.removeEventListener("close", release, true);
    };
  }, [entries, isModalOpen]);

  const moveFocusFrom = useCallback((toast: HTMLElement) => {
    const closeButtons = [
      ...(regionRef.current?.querySelectorAll<HTMLElement>(
        "[popover]:not([data-closing]) > [data-toast-close]",
      ) ?? []),
    ];
    const position = closeButtons.findIndex((button) => toast.contains(button));
    const others = closeButtons.filter((button) => !toast.contains(button));
    const next =
      (position === -1 ? undefined : others.at(position)) ?? others.at(-1);
    const origin = returnFocus.current;
    const fallback =
      next ??
      (origin?.isConnected ? origin : document.getElementById("content"));
    fallback?.focus();
  }, []);

  function close(entry: NotificationEntry, toast: HTMLElement) {
    if (toast.contains(document.activeElement)) {
      moveFocusFrom(toast);
    }
    toast.dataset.closing = "";
    toast.hidePopover();
    void Promise.allSettled(
      toast
        .getAnimations({ subtree: true })
        .map((animation) => animation.finished),
    ).then(() => {
      dismissToast(entry.id);
    });
  }

  return (
    <>
      <div
        ref={regionRef}
        role="region"
        aria-label={t("notifications.region")}
        onFocus={(event) => {
          const from = event.relatedTarget;
          if (
            from instanceof HTMLElement &&
            !event.currentTarget.contains(from)
          ) {
            returnFocus.current = from;
          }
        }}
      >
        {toasts.map((entry, index) => (
          <Toast
            key={entry.id}
            entry={entry}
            index={index}
            onClose={close}
            onFocusedRemoval={moveFocusFrom}
          />
        ))}
      </div>
      <div className="sr-only">
        <p id={announcerIds.polite} aria-live="polite" />
        <p id={announcerIds.assertive} aria-live="assertive" />
      </div>
    </>
  );
}
