import type { ParseKeysWithoutVariables, TFunction } from "i18next";
import { errorKind, errorMessageKey } from "@/app/errors";
import type {
  EventDraftInput,
  EventSource,
  LedgerCommandError,
  RejectionReason,
} from "./record-types";
import { eventTypes, type EventType } from "./event-types";

export type RecordableType = Exclude<EventType, "REVERSAL">;

export const recordableTypes = eventTypes.filter(
  (type): type is RecordableType => type !== "REVERSAL",
);

export const eventSources = [
  "manual",
  "bybit",
  "legacy",
] as const satisfies readonly EventSource[];

const positionTypes = new Set<EventType>([
  "BUY",
  "SELL",
  "FIAT_BUY",
  "FIAT_SELL",
  "AIRDROP",
  "COIN_LOSS",
]);

const feeTypes = new Set<EventType>([
  "BUY",
  "SELL",
  "SWAP",
  "FIAT_BUY",
  "FIAT_SELL",
]);

const noteTypes = new Set<EventType>([
  "LOSS",
  "PROFIT",
  "REVERSAL",
  "AIRDROP",
  "COIN_LOSS",
]);

export function fieldsOf(type: EventType) {
  return {
    position: positionTypes.has(type),
    fee: feeTypes.has(type),
    noteRequired: noteTypes.has(type),
    swap: type === "SWAP",
  };
}

export const cashAsset = "USDT";

export function normalizedSymbol(value: string) {
  return value.trim().toUpperCase();
}

export const quantityPattern = String.raw`\s*(?=.*[1-9])\d+(\.\d{1,18})?\s*`;
export const usdPattern = String.raw`\s*(?=.*[1-9])\d+(\.\d{1,8})?\s*`;
export const feePattern = String.raw`\s*\d+(\.\d{1,8})?\s*`;

export const assetPattern = String.raw`\s*[A-Za-z0-9]{1,20}\s*`;

export function toLocalInput(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
}

export const earliestOccurredAt = toLocalInput(
  new Date("2009-01-03T00:00:00Z"),
);

export function latestOccurredAt() {
  return toLocalInput(new Date(Date.now() + 86_400_000));
}

export function toUtc(local: string) {
  const date = new Date(local);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

function isSource(value: string): value is EventSource {
  return eventSources.some((source) => source === value);
}

export function readText(data: FormData, key: string) {
  const value = data.get(key);
  return typeof value === "string" ? value.trim() : "";
}

export function carriedLegValues(form: HTMLFormElement | null) {
  const data = form === null ? new FormData() : new FormData(form);
  const value = (key: string) => {
    const text = data.get(key);
    return typeof text === "string" ? text : null;
  };
  return {
    asset: value("asset"),
    quantity: value("quantity"),
    fee_usd: value("fee_usd"),
  };
}

export function readSource(data: FormData): EventSource {
  const source = readText(data, "source");
  return isSource(source) ? source : "manual";
}

export function readDraft(form: HTMLFormElement): EventDraftInput {
  const data = new FormData(form);
  const text = (key: string) => readText(data, key);
  const type = text("event_type");
  const fields = fieldsOf(type as EventType);
  const note = text("note");
  const common = {
    event_type: type,
    note: note === "" ? null : note,
    occurred_at: toUtc(text("occurred_at")),
    source: readSource(data),
  };
  if (fields.swap) {
    return {
      ...common,
      asset: normalizedSymbol(text("asset")),
      quantity: text("quantity"),
      price_usd: null,
      amount_usd: text("amount_usd"),
      fee_usd: text("fee_usd"),
      to_asset: normalizedSymbol(text("to_asset")),
      to_quantity: text("to_quantity"),
    };
  }
  return {
    ...common,
    asset: fields.position ? text("asset").toUpperCase() : null,
    quantity: fields.position ? text("quantity") : null,
    price_usd: fields.position ? text("price_usd") : null,
    amount_usd: fields.position ? "" : text("amount_usd"),
    fee_usd: fields.fee ? text("fee_usd") : "0",
  };
}

const reasonKeys = {
  sequence_gap: "events.reasons.sequence_gap",
  negative_cash: "events.reasons.negative_cash",
  insufficient_quantity: "events.reasons.insufficient_quantity",
  target_not_found: "events.reasons.target_not_found",
  cannot_reverse_reversal: "events.reasons.cannot_reverse_reversal",
  already_reversed: "events.reasons.already_reversed",
  invalid_event: "events.reasons.invalid_event",
  amount_overflow: "events.reasons.amount_overflow",
  invalid_format: "events.reasons.invalid_format",
  swap_fee_not_below_amount: "events.reasons.swap_fee_not_below_amount",
  swap_cash_asset: "events.reasons.swap_cash_asset",
  swap_same_asset: "events.reasons.swap_same_asset",
  swap_price_not_allowed: "events.reasons.swap_price_not_allowed",
} as const satisfies Record<RejectionReason, ParseKeysWithoutVariables>;

function isReason(value: unknown): value is RejectionReason {
  return typeof value === "string" && Object.hasOwn(reasonKeys, value);
}

export function rejectionReason(error: unknown): RejectionReason | null {
  if (errorKind(error) !== "rejected") {
    return null;
  }
  const { reason } = error as Partial<LedgerCommandError>;
  return isReason(reason) ? reason : null;
}

export function rejectionMessage(t: TFunction, reason: unknown) {
  return isReason(reason) ? t(reasonKeys[reason]) : t("errors.kind.rejected");
}

export function ledgerErrorMessage(
  t: TFunction,
  error: unknown,
  context: "record" | "reversal",
) {
  const kind = errorKind(error);
  if (kind === "invalid_query") {
    return t("events.invalidEntry");
  }
  if (kind !== "rejected") {
    return t(errorMessageKey(error));
  }
  const { reason, seq, new_seq: newSeq } = error as Partial<LedgerCommandError>;
  const text = rejectionMessage(t, reason);
  const breaksLaterEvent =
    context === "reversal" &&
    typeof seq === "number" &&
    typeof newSeq === "number" &&
    seq < newSeq;
  return breaksLaterEvent
    ? `${t("events.reasons.reversalBreaks", { seq })} ${text}`
    : text;
}
