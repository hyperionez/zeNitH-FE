import { CircleAlert, Info, Scale, type LucideIcon } from "lucide-react";
import type { FindingKindDto } from "./api";

export type FindingFamily = "action" | "minor" | "info";

const families = {
  unmatched_exchange_fill: "action",
  unmatched_ledger_event: "action",
  duplicate_ledger_event: "action",
  missing_cash_leg_or_type_mismatch: "action",
  wallet_balance_gap: "action",
  base_fee_quantity_delta: "minor",
  fee_mismatch: "minor",
  amount_mismatch: "minor",
  timestamp_drift: "info",
  unrecorded_fee_drift: "info",
} as const satisfies Record<FindingKindDto, FindingFamily>;

export const findingKinds = Object.keys(families) as FindingKindDto[];

export const familyIcons: Record<FindingFamily, LucideIcon> = {
  action: CircleAlert,
  minor: Scale,
  info: Info,
};

const familyTones: Record<FindingFamily, string> = {
  action: "text-caution",
  minor: "text-link",
  info: "text-muted-foreground",
};

export function findingFamily(kind: FindingKindDto): FindingFamily {
  return families[kind];
}

export function familyTone(family: FindingFamily) {
  return familyTones[family];
}

export function isFindingKind(value: unknown): value is FindingKindDto {
  return typeof value === "string" && Object.hasOwn(families, value);
}
