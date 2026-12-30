import {
  queryOptions,
  useMutation,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { commands, type BacktestWindowInput } from "@/bindings";

export type {
  AllocationDriftDto_Serialize as AllocationDriftDto,
  AssetCoverageDto_Serialize as AssetCoverageDto,
  AssetMarketStatsDto_Serialize as AssetMarketStatsDto,
  AssetRefreshDto_Serialize as AssetRefreshDto,
  BacktestDto_Serialize as BacktestDto,
  BacktestPointDto_Serialize as BacktestPointDto,
  BacktestWindowInput,
  CategoryOutcomeDto_Serialize as CategoryOutcomeDto,
  CategoryRefreshDto_Serialize as CategoryRefreshDto,
  CoinCandidateDto,
  EventDto_Serialize as EventDto,
  HoldingDto_Serialize as HoldingDto,
  MarketRefreshDto_Serialize as MarketRefreshDto,
  MarketSettingsDto,
  PerformanceOverviewDto_Serialize as PerformanceOverviewDto,
  PerformancePeriodDto,
  PeriodPerformanceDto_Serialize as PeriodPerformanceDto,
  PositionDto_Serialize as PositionDto,
  PriceFailureDto,
  RebalanceLegDto_Serialize as RebalanceLegDto,
  RebalancePlanDto_Serialize as RebalancePlanDto,
  RefreshOutcomeDto_Serialize as RefreshOutcomeDto,
  SourceCloseDto,
  SourcePreviewDto,
  SummaryDto_Serialize as SummaryDto,
  ValuationDto_Serialize as ValuationDto,
  VerificationDto_Serialize as VerificationDto,
} from "@/bindings";

export type TargetAllocation = Record<string, string>;

export const summaryQueryOptions = queryOptions({
  queryKey: ["summary"],
  queryFn: () => commands.getSummary(),
});

export const recentEventsQueryOptions = queryOptions({
  queryKey: ["events", "recent"],
  queryFn: () => commands.listEvents({ event_types: [] }, 1, 5),
});

export const verificationQueryOptions = queryOptions({
  queryKey: ["verification"],
  queryFn: () => commands.verifyLedger(),
  staleTime: Infinity,
  gcTime: Infinity,
});

export const valuationQueryOptions = queryOptions({
  queryKey: ["valuation"],
  queryFn: () => commands.getValuation(),
  refetchInterval: 10_000,
  refetchIntervalInBackground: false,
});

export const performanceOverviewQueryOptions = queryOptions({
  queryKey: ["performance-overview"],
  queryFn: () => commands.getPerformanceOverview(),
  refetchInterval: 10_000,
  refetchIntervalInBackground: false,
});

export const assetMarketStatsQueryOptions = queryOptions({
  queryKey: ["asset-market-stats"],
  queryFn: () => commands.getAssetMarketStats(),
  refetchInterval: 10_000,
  refetchIntervalInBackground: false,
});

export const rebalancePlanQueryOptions = queryOptions({
  queryKey: ["rebalance-plan"],
  queryFn: () => commands.getRebalancePlan(),
});

export const priceCoverageQueryOptions = queryOptions({
  queryKey: ["price-coverage"],
  queryFn: () => commands.getPriceCoverage(),
});

export const marketSettingsQueryOptions = queryOptions({
  queryKey: ["market-settings"],
  queryFn: () => commands.getMarketSettings(),
});

export function allocationBacktestQueryOptions(
  target: TargetAllocation,
  window: BacktestWindowInput,
) {
  return queryOptions({
    queryKey: ["allocation-backtest", window, target],
    queryFn: () => commands.allocationBacktest(target, window),
  });
}

export function previewSourceClosesQueryOptions(
  asset: string,
  hourFrom: string,
  hourTo: string,
) {
  return queryOptions({
    queryKey: ["source-closes", asset, hourFrom, hourTo],
    queryFn: () => commands.previewSourceCloses(asset, hourFrom, hourTo),
  });
}

const marketQueryKeys = [
  ["valuation"],
  ["market-settings"],
  ["allocation-backtest"],
  ["performance-overview"],
  ["asset-market-stats"],
  ["rebalance-plan"],
  ["price-coverage"],
  ["risk-report"],
  ["stress-test"],
  ["asset-correlations"],
  ["performance-history"],
  ["return-attribution"],
  ["asset-chart"],
];

export function invalidateMarket(queryClient: QueryClient) {
  return Promise.all(
    marketQueryKeys.map((queryKey) =>
      queryClient.invalidateQueries({ queryKey }),
    ),
  );
}

export function useRefreshMarket() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: ["refresh-market"],
    mutationFn: () => commands.refreshMarket(),
    onSettled: () => invalidateMarket(queryClient),
  });
}

export function useSetCoinId() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ asset, coinId }: { asset: string; coinId: string }) =>
      commands.setCoinId(asset, coinId),
    onSuccess: (settings) => {
      queryClient.setQueryData(marketSettingsQueryOptions.queryKey, settings);
      return invalidateMarket(queryClient);
    },
  });
}

export function useSetTargetAllocation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (target: TargetAllocation) =>
      commands.setTargetAllocation(target),
    onSuccess: (settings) => {
      queryClient.setQueryData(marketSettingsQueryOptions.queryKey, settings);
      return invalidateMarket(queryClient);
    },
  });
}

export function useAcceptPriceJump() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      asset,
      hour,
      expectedClose,
    }: {
      asset: string;
      hour: string;
      expectedClose: string;
    }) => commands.acceptPriceJump(asset, hour, expectedClose),
    onSuccess: () => invalidateMarket(queryClient),
  });
}
