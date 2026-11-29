import { signOf } from "@/lib/format";
import type { AssetMarketStatsDto } from "./types";

export const moversPerSide = 3;

export interface Mover {
  asset: string;
  change: string;
  pnl: string | null;
}

export function topMovers(stats: AssetMarketStatsDto[]) {
  const moved: Mover[] = stats.flatMap((entry) =>
    entry.held && entry.change_24h !== null
      ? [
          {
            asset: entry.asset,
            change: entry.change_24h,
            pnl: entry.pnl_24h_usd,
          },
        ]
      : [],
  );
  const byChange = (sign: "positive" | "negative") =>
    moved
      .filter((mover) => signOf(mover.change) === sign)
      .sort((left, right) =>
        sign === "positive"
          ? Number(right.change) - Number(left.change)
          : Number(left.change) - Number(right.change),
      )
      .slice(0, moversPerSide);
  return { gainers: byChange("positive"), losers: byChange("negative") };
}
