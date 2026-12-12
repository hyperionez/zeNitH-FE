import type { TFunction } from "i18next";
import { isEventType } from "@/components/events/event-types";
import type { ProposalBatchDto, ProposalItemDto } from "./api";

const sourceKeys = {
  "import:csv": "proposals.sources.csv",
  "import:screenshot": "proposals.sources.screenshot",
  "proposal:mcp": "proposals.sources.mcp",
  "proposal:assistant": "proposals.sources.assistant",
  "proposal:reconciliation": "proposals.sources.reconciliation",
} as const;

export function sourceLabel(t: TFunction, source: string) {
  return Object.hasOwn(sourceKeys, source)
    ? t(sourceKeys[source as keyof typeof sourceKeys])
    : t("proposals.sources.other");
}

export function batchTitle(t: TFunction, batch: ProposalBatchDto) {
  return `${sourceLabel(t, batch.source)} · ${t("proposals.draftCount", { count: batch.item_count })}`;
}

export function typeLabel(t: TFunction, type: string) {
  return isEventType(type) ? t(`events.types.${type}`) : type;
}

export function typeCounts(t: TFunction, items: ProposalItemDto[]) {
  const counts = new Map<string, number>();
  for (const item of items) {
    counts.set(item.event_type, (counts.get(item.event_type) ?? 0) + 1);
  }
  return Array.from(
    counts,
    ([type, count]) => `${typeLabel(t, type)} ${String(count)}`,
  );
}

export const shownAssets = 3;

export function assetSummary(t: TFunction, items: ProposalItemDto[]) {
  const assets = Array.from(
    new Set(
      items.flatMap((item) =>
        [item.asset, item.to_asset].filter((asset) => asset !== null),
      ),
    ),
  );
  const rest = assets.length - shownAssets;
  const listed = assets.slice(0, shownAssets).join(", ");
  return rest > 0
    ? `${listed} ${t("proposals.moreAssets", { count: rest })}`
    : listed;
}

export function resultingSeqs(batch: ProposalBatchDto) {
  return batch.items.flatMap((item) =>
    item.resulting_seq === null ? [] : [item.resulting_seq],
  );
}

export function isFromModel(source: string) {
  return source === "proposal:assistant" || source === "proposal:mcp";
}
