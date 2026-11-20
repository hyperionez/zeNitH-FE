export type { EventDto, EventFilterInput, EventPageDto } from "./api";

export const eventTypes = [
  "BUY",
  "SELL",
  "DEPOSIT",
  "WITHDRAW",
  "LOSS",
  "PROFIT",
  "REVERSAL",
  "FIAT_BUY",
  "FIAT_SELL",
  "AIRDROP",
  "COIN_LOSS",
] as const;

export type EventType = (typeof eventTypes)[number];

export function isEventType(type: unknown): type is EventType {
  return eventTypes.some((known) => known === type);
}
