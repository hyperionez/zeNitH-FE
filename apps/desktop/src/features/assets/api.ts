import { queryOptions } from "@tanstack/react-query";
import { commands, type AssetChartPeriod } from "@/bindings";

export type {
  AssetChartDto_Serialize as AssetChartDto,
  AssetChartPeriod,
  AssetMarketStatsDto_Serialize as AssetMarketStatsDto,
  CostBasisPointDto_Serialize as CostBasisPointDto,
  SummaryDto_Serialize as SummaryDto,
  ValuationDto_Serialize as ValuationDto,
} from "@/bindings";

export const summaryQueryOptions = queryOptions({
  queryKey: ["summary"],
  queryFn: () => commands.getSummary(),
});

export const valuationQueryOptions = queryOptions({
  queryKey: ["valuation"],
  queryFn: () => commands.getValuation(),
  refetchInterval: 10_000,
  refetchIntervalInBackground: false,
});

export const assetMarketStatsQueryOptions = queryOptions({
  queryKey: ["asset-market-stats"],
  queryFn: () => commands.getAssetMarketStats(),
  refetchInterval: 10_000,
  refetchIntervalInBackground: false,
});

export function assetChartQueryOptions(
  asset: string,
  period: AssetChartPeriod,
) {
  return queryOptions({
    queryKey: ["asset-chart", asset, period],
    queryFn: () => commands.getAssetChart(asset, period),
  });
}
