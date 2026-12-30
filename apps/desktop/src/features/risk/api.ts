import {
  queryOptions,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import {
  commands,
  type BacktestWindowInput,
  type ConfirmTransactionAnomalyInput_Deserialize as ConfirmTransactionAnomalyInput,
  type RiskWindowInput,
  type UnconfirmTransactionAnomalyInput,
} from "@/bindings";

export type {
  AnomalyReportDto_Serialize as AnomalyReportDto,
  ConfirmTransactionAnomalyInput_Deserialize as ConfirmTransactionAnomalyInput,
  MarketAnomalyDto_Serialize as MarketAnomalyDto,
  TransactionAnomalyCodeDto,
  TransactionAnomalyConfirmationDto_Serialize as TransactionAnomalyConfirmationDto,
  TransactionAnomalyDto_Serialize as TransactionAnomalyDto,
  TransactionAnomalyStatusDto,
  UnconfirmTransactionAnomalyInput,
  AllocationDriftDto_Serialize as AllocationDriftDto,
  AssetRiskAttributionDto_Serialize as AssetRiskAttributionDto,
  BtcFactorDto_Serialize as BtcFactorDto,
  EffectiveBetsDto_Serialize as EffectiveBetsDto,
  ForecastRiskAttributionDto_Serialize as ForecastRiskAttributionDto,
  PortfolioRiskAttributionDto_Serialize as PortfolioRiskAttributionDto,
  TailCountDto,
  CorrelationReportDto,
  ExclusionDto,
  AssetForecastDto_Serialize as AssetForecastDto,
  AssetTrackRecordDto_Serialize as AssetTrackRecordDto,
  ForecastAnchorDto,
  ForecastRiskDto_Serialize as ForecastRiskDto,
  LevelForecastDto_Serialize as LevelForecastDto,
  PortfolioForecastDto_Serialize as PortfolioForecastDto,
  ForwardRiskDto_Serialize as ForwardRiskDto,
  MarketRegimeDto_Serialize as MarketRegimeDto,
  MarketSettingsDto,
  PerformanceHistoryDto_Serialize as PerformanceHistoryDto,
  ReturnAttributionDto_Serialize as ReturnAttributionDto,
  RiskMetricsDto_Serialize as RiskMetricsDto,
  RiskReportDto_Serialize as RiskReportDto,
  RegimeSnapshotDto_Serialize as RegimeSnapshotDto,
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

export const forecastRiskQueryOptions = queryOptions({
  queryKey: ["forecast-risk"],
  queryFn: () => commands.getForecastRisk(),
  refetchInterval: 600_000,
  refetchIntervalInBackground: false,
});

export const marketRegimeQueryOptions = queryOptions({
  queryKey: ["market-regime"],
  queryFn: () => commands.getMarketRegime(),
  refetchInterval: 600_000,
  refetchIntervalInBackground: false,
});

export const forecastRiskAttributionQueryOptions = queryOptions({
  queryKey: ["forecast-risk-attribution"],
  queryFn: () => commands.getForecastRiskAttribution(),
  refetchInterval: 600_000,
  refetchIntervalInBackground: false,
});

export const anomalyReportQueryKey = ["anomaly-report"] as const;

export const anomalyReportQueryOptions = queryOptions({
  queryKey: anomalyReportQueryKey,
  queryFn: () => commands.getAnomalyReport(),
  refetchInterval: 600_000,
  refetchIntervalInBackground: false,
});

export function useConfirmTransactionAnomaly() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ConfirmTransactionAnomalyInput) =>
      commands.confirmTransactionAnomaly(input),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: anomalyReportQueryKey }),
  });
}

export function useUnconfirmTransactionAnomaly() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UnconfirmTransactionAnomalyInput) =>
      commands.unconfirmTransactionAnomaly(input),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: anomalyReportQueryKey }),
  });
}
