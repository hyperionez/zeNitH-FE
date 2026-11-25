import { useSyncExternalStore } from "react";

export type NotificationTone = "error" | "success" | "info";

export interface NotificationEntry {
  id: string;
  tone: NotificationTone;
  title: string;
  description?: string;
  createdAt: number;
  read: boolean;
  toast: "pending" | "shown" | "dismissed";
}

const maxEntries = 50;
export const maxVisibleToasts = 4;
const listeners = new Set<() => void>();
let entries: readonly NotificationEntry[] = [];
let nextId = 0;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function update(next: readonly NotificationEntry[]) {
  entries = next;
  listeners.forEach((listener) => {
    listener();
  });
}

export function notify(entry: {
  tone: NotificationTone;
  title: string;
  description?: string;
}) {
  nextId += 1;
  const id = `notification-${String(nextId)}`;
  const created: NotificationEntry = {
    ...entry,
    id,
    createdAt: Date.now(),
    read: false,
    toast: "pending",
  };
  update([created, ...entries].slice(0, maxEntries));
  return id;
}

export function releasePendingToasts() {
  const released = entries.filter((entry) => entry.toast === "pending");
  let visible = 0;
  const next = entries.map((entry): NotificationEntry => {
    if (entry.toast === "dismissed") {
      return entry;
    }
    visible += 1;
    if (visible > maxVisibleToasts) {
      return { ...entry, toast: "dismissed" };
    }
    return entry.toast === "pending" ? { ...entry, toast: "shown" } : entry;
  });
  if (next.some((entry, index) => entry !== entries[index])) {
    update(next);
  }
  return released
    .filter((entry) =>
      next.some((kept) => kept.id === entry.id && kept.toast === "shown"),
    )
    .reverse();
}

export function dismissToast(id: string) {
  update(
    entries.map((entry) =>
      entry.id === id ? { ...entry, toast: "dismissed" } : entry,
    ),
  );
}

export function markAllRead() {
  if (entries.some((entry) => !entry.read)) {
    update(entries.map((entry) => ({ ...entry, read: true })));
  }
}

export function clearAll() {
  const removed = entries.map((entry): NotificationEntry =>
    entry.toast === "shown" ? { ...entry, toast: "dismissed" } : entry,
  );
  let undone = false;
  update([]);
  return () => {
    if (undone) {
      return;
    }
    undone = true;
    update([...entries, ...removed].slice(0, maxEntries));
  };
}

export function useNotifications() {
  return useSyncExternalStore(subscribe, () => entries);
}

export function useUnreadCount() {
  return useSyncExternalStore(
    subscribe,
    () => entries.filter((entry) => !entry.read).length,
  );
}

type AnnouncingDocument = Document & {
  ariaNotify?: (
    message: string,
    options?: { priority?: "normal" | "high" },
  ) => void;
};

export const announcerIds = {
  polite: "announcer-polite",
  assertive: "announcer-assertive",
} as const;

const queuedAnnouncements = new Map<HTMLElement, string[]>();

export function announce(message: string, urgent = false) {
  const target = document as AnnouncingDocument;
  if (target.ariaNotify) {
    target.ariaNotify(message, { priority: urgent ? "high" : "normal" });
    return;
  }
  const region = document.getElementById(
    urgent ? announcerIds.assertive : announcerIds.polite,
  );
  if (region === null) {
    return;
  }
  const queued = queuedAnnouncements.get(region);
  if (queued) {
    queued.push(message);
    return;
  }
  queuedAnnouncements.set(region, [message]);
  region.textContent = "";
  window.requestAnimationFrame(() => {
    region.textContent = (queuedAnnouncements.get(region) ?? []).join(" ");
    queuedAnnouncements.delete(region);
  });
}
