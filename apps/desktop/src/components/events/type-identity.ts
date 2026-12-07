import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowDownToLine,
  ArrowUpFromLine,
  ArrowUpRight,
  Banknote,
  Flame,
  Gift,
  HandCoins,
  TrendingDown,
  TrendingUp,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import type { EventType } from "./event-types";

export type EventTypeGroup = "trade" | "cash" | "correction" | "other";

export const typeIdentity = {
  BUY: { icon: ArrowDownLeft, group: "trade" },
  SELL: { icon: ArrowUpRight, group: "trade" },
  SWAP: { icon: ArrowLeftRight, group: "trade" },
  FIAT_BUY: { icon: Banknote, group: "trade" },
  FIAT_SELL: { icon: HandCoins, group: "trade" },
  DEPOSIT: { icon: ArrowDownToLine, group: "cash" },
  WITHDRAW: { icon: ArrowUpFromLine, group: "cash" },
  REVERSAL: { icon: Undo2, group: "correction" },
  LOSS: { icon: TrendingDown, group: "other" },
  PROFIT: { icon: TrendingUp, group: "other" },
  AIRDROP: { icon: Gift, group: "other" },
  COIN_LOSS: { icon: Flame, group: "other" },
} as const satisfies Record<
  EventType,
  { icon: LucideIcon; group: EventTypeGroup }
>;
