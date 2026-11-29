import { queryOptions } from "@tanstack/react-query";
import {
  commands,
  type BacktestWindowInput,
  type RiskWindowInput,
} from "@/bindings";

export type {
  AllocationDriftDto_Serialize as AllocationDriftDto,
  CorrelationReportDto,
  ExclusionDto,
  ForwardRiskDto_Serialize as ForwardRiskDto,
  MarketSettingsDto,
  PerformanceHistoryDto_Serialize as PerformanceHistoryDto,
  ReturnAttributionDto_Serialize as ReturnAttributionDto,
  RiskMetricsDto_Serialize as RiskMetricsDto,
  RiskReportDto_Serialize as RiskReportDto,
  RiskWindowInput,
  StressReportDto_Serialize as StressReportDto,
  StressResultDto_Serialize as StressResultDto,
  StressScenarioDto_Serialize as StressScenarioDto,
  ValuationDto_Serialize as ValuationDto,
} from "@/bindings";

export const valuationQueryOptions = queryOptions({
  queryKey: ["valuation"],
  queryFn: () => commands.getValuation(),
  refetchInterval: 10_000,
  refetchIntervalInBackground: false,
});

export const marketSettingsQueryOptions = queryOptions({
  queryKey: ["market-settings"],
  queryFn: () => commands.getMarketSettings(),
});

export function allocationBacktestQueryOptions(
  target: Record<string, string>,
  window: BacktestWindowInput,
) {
  return queryOptions({
    queryKey: ["allocation-backtest", window, target],
    queryFn: () => commands.allocationBacktest(target, window),
  });
}

export function riskReportQueryOptions(window: RiskWindowInput) {
  return queryOptions({
    queryKey: ["risk-report", window],
    queryFn: () => commands.getRiskReport(window),
  });
}

export const stressTestQueryOptions = queryOptions({
  queryKey: ["stress-test"],
  queryFn: () => commands.getStressTest(),
});

export function correlationQueryOptions(window: RiskWindowInput) {
  return queryOptions({
    queryKey: ["asset-correlations", window],
    queryFn: () => commands.getAssetCorrelations(window),
  });
}

export function performanceHistoryQueryOptions(window: RiskWindowInput) {
  return queryOptions({
    queryKey: ["performance-history", window],
    queryFn: () => commands.getPerformanceHistory(window),
  });
}

export function attributionQueryOptions(window: RiskWindowInput) {
  return queryOptions({
    queryKey: ["return-attribution", window],
    queryFn: () => commands.getReturnAttribution(window),
  });
}
