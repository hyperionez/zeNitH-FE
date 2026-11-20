import { useTranslation } from "react-i18next";
import { cn } from "cn";
import { isEventType, type EventType } from "./types";

const groupOf: Record<EventType, keyof typeof groupColors> = {
  BUY: "trade",
  SELL: "trade",
  FIAT_BUY: "trade",
  FIAT_SELL: "trade",
  DEPOSIT: "cash",
  WITHDRAW: "cash",
  REVERSAL: "correction",
  LOSS: "other",
  PROFIT: "other",
  AIRDROP: "other",
  COIN_LOSS: "other",
};

const groupColors = {
  trade: "bg-link/15 ring-link/40",
  cash: "bg-gain/15 ring-gain/40",
  correction: "bg-loss/15 ring-loss/40",
  other: "bg-muted ring-foreground/20",
};

export function EventTypeBadge({ type }: { type: string }) {
  const { t } = useTranslation();
  const group = isEventType(type) ? groupOf[type] : "other";
  return (
    <span
      data-group={group}
      className={cn(
        "inline-block rounded-md px-1.5 py-0.5 text-xs font-medium whitespace-nowrap text-foreground ring-1 ring-inset",
        groupColors[group],
      )}
    >
      {isEventType(type) ? t(`events.types.${type}`) : type}
    </span>
  );
}
