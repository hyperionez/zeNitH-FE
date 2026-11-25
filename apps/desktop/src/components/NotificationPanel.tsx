import { useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Bell, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  clearAll,
  markAllRead,
  useNotifications,
  useUnreadCount,
} from "@/app/notifications";
import { toneIcons } from "@/components/Toaster";
import { Button } from "@/components/ui/button";
import { formatRelativeTime } from "@/lib/format";

export function NotificationPanel() {
  const { t } = useTranslation();
  const id = useId();
  const entries = useNotifications();
  const unread = useUnreadCount();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const clearRef = useRef<HTMLButtonElement>(null);
  const undoRef = useRef<HTMLButtonElement>(null);
  const [openedAt, setOpenedAt] = useState<number | null>(null);
  const [cleared, setCleared] = useState<{
    count: number;
    undo: () => void;
  } | null>(null);
  const dialogId = `${id}-panel`;
  const titleId = `${id}-title`;

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="icon-lg"
        className="relative rounded-full"
        aria-expanded={openedAt !== null}
        aria-controls={dialogId}
        aria-label={
          unread === 0
            ? t("notifications.open")
            : t("notifications.openUnread", { count: unread })
        }
        onClick={() => {
          setOpenedAt(Date.now());
          dialogRef.current?.showModal();
        }}
      >
        <Bell />
        {unread === 0 ? null : (
          <span
            aria-hidden="true"
            className="absolute -end-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-xs font-semibold text-primary-foreground tabular-nums"
          >
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </Button>
      <dialog
        ref={dialogRef}
        id={dialogId}
        closedby="any"
        aria-labelledby={titleId}
        className="drawer"
        onClose={() => {
          markAllRead();
          setOpenedAt(null);
          setCleared(null);
        }}
      >
        <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
          <h2 id={titleId} className="text-base font-medium">
            {t("notifications.title")}
          </h2>
          <Button
            ref={(node) => {
              node?.setAttribute("autofocus", "");
            }}
            type="button"
            variant="ghost"
            size="icon-lg"
            aria-label={t("notifications.close")}
            onClick={() => {
              dialogRef.current?.close();
            }}
          >
            <X />
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {entries.length === 0 && cleared === null ? (
            <p className="px-4 py-6 text-sm text-muted-foreground">
              {t("notifications.empty")}
            </p>
          ) : (
            <ul className="divide-y">
              {entries.map((entry) => {
                const Icon = toneIcons[entry.tone];
                return (
                  <li
                    key={entry.id}
                    data-tone={entry.tone}
                    className="flex gap-3 px-4 py-3 text-sm"
                  >
                    <Icon className="toast-icon mt-0.5 size-4 shrink-0" />
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <p className="font-medium break-words">
                        {entry.read ? null : (
                          <>
                            <span
                              aria-hidden="true"
                              className="me-1.5 inline-block size-2 rounded-full bg-link align-middle forced-colors:bg-[CanvasText]"
                            />
                            <span className="sr-only">
                              {t("notifications.unread")}:{" "}
                            </span>
                          </>
                        )}
                        {entry.title}
                      </p>
                      {entry.description === undefined ? null : (
                        <p className="break-words text-muted-foreground">
                          {entry.description}
                        </p>
                      )}
                      <time
                        dateTime={new Date(entry.createdAt).toISOString()}
                        className="text-xs text-muted-foreground"
                      >
                        {formatRelativeTime(
                          entry.createdAt,
                          openedAt ?? entry.createdAt,
                        )}
                      </time>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="flex min-h-14 flex-wrap items-center justify-end gap-2 border-t px-4 py-2 text-sm">
          <p role="status" className="me-auto">
            {cleared === null
              ? null
              : t("notifications.cleared", { count: cleared.count })}
          </p>
          {cleared === null ? (
            entries.length === 0 ? null : (
              <Button
                ref={clearRef}
                type="button"
                variant="outline"
                onClick={() => {
                  const count = entries.length;
                  const undo = clearAll();
                  flushSync(() => {
                    setCleared({ count, undo });
                  });
                  undoRef.current?.focus();
                }}
              >
                {t("notifications.clearAll")}
              </Button>
            )
          ) : (
            <Button
              ref={undoRef}
              type="button"
              variant="outline"
              onClick={() => {
                cleared.undo();
                flushSync(() => {
                  setCleared(null);
                });
                clearRef.current?.focus();
              }}
            >
              {t("notifications.undo")}
            </Button>
          )}
        </div>
      </dialog>
    </>
  );
}
