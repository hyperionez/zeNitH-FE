import type { SyntheticEvent } from "react";

export const dialogClass =
  "m-auto rounded-xl bg-card p-6 text-sm text-card-foreground ring-1 ring-foreground/10 backdrop:bg-black/50";

export function markAutofocus(node: HTMLElement | null) {
  node?.setAttribute("autofocus", "");
}

export function isOwnEvent(event: SyntheticEvent<HTMLDialogElement>) {
  return event.target === event.currentTarget;
}
