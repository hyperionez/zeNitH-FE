import {
  ArrowLeftRight,
  Blocks,
  Brain,
  Circle,
  CircleDollarSign,
  Gamepad2,
  Landmark,
  Laugh,
  Layers,
  Waypoints,
  type LucideIcon,
} from "lucide-react";
import { useTranslation } from "react-i18next";

export const categoryCodes = [
  "stablecoin",
  "rwa",
  "meme",
  "layer2",
  "layer1",
  "ai",
  "gaming",
  "exchange",
  "defi",
  "other",
] as const;

export type CategoryCode = (typeof categoryCodes)[number];

export type CategoryGroup =
  "stable" | "infrastructure" | "application" | "speculative" | "other";

export const categoryIdentity = {
  stablecoin: { icon: CircleDollarSign, group: "stable" },
  rwa: { icon: Landmark, group: "stable" },
  layer1: { icon: Blocks, group: "infrastructure" },
  layer2: { icon: Layers, group: "infrastructure" },
  defi: { icon: Waypoints, group: "application" },
  exchange: { icon: ArrowLeftRight, group: "application" },
  ai: { icon: Brain, group: "application" },
  gaming: { icon: Gamepad2, group: "application" },
  meme: { icon: Laugh, group: "speculative" },
  other: { icon: Circle, group: "other" },
} as const satisfies Record<
  CategoryCode,
  { icon: LucideIcon; group: CategoryGroup }
>;

export function categoryOf(code: string | null): CategoryCode {
  return categoryCodes.find((known) => known === code) ?? "other";
}

export function CategoryBadge({ code }: { code: string | null }) {
  const { t } = useTranslation();
  const category = categoryOf(code);
  const { icon: Icon, group } = categoryIdentity[category];
  return (
    <span
      data-category-group={group}
      className="inline-flex items-center gap-1 rounded-md bg-(--category-color)/12 px-1.5 py-0.5 text-xs font-normal whitespace-nowrap text-foreground ring-1 ring-(--category-color)/45 ring-inset"
    >
      <Icon className="size-3" />
      {t(`summary.categories.${category}`)}
    </span>
  );
}
