import {
  queryOptions,
  useIsMutating,
  useMutation,
  type QueryClient,
} from "@tanstack/react-query";
import { commands } from "@/bindings";

export type {
  AiSettingsDto_Serialize as AiSettingsDto,
  AssistantReplyDto_Serialize as AssistantReplyDto,
  BackupAttention,
  BackupCheckDto_Serialize as BackupCheckDto,
  BackupStatusDto_Serialize as BackupStatusDto,
  ChatTurnDto,
  CommandErrorKind,
  CommandError_Serialize as LedgerCommandError,
  DemoStatusDto,
  EventDraftInput_Deserialize as EventDraftInput,
  ExchangeCursorDto,
  ExchangeErrorReason,
  ExchangeKeyInfoDto_Serialize as ExchangeKeyInfoDto,
  ExchangeStatusDto_Serialize as ExchangeStatusDto,
  HealthDto_Serialize as HealthDto,
  HealthStatus,
  HoldingDto_Serialize as HoldingDto,
  LlmTelemetryDto_Serialize as LlmTelemetryDto,
  NewsArticleDto_Serialize as NewsArticleDto,
  NewsDigestDto_Serialize as NewsDigestDto,
  PositionDto_Serialize as PositionDto,
  PreviewDto_Serialize as PreviewDto,
  QuickPromptIdDto,
  RejectionReason,
  SyncProgressDto,
  SyncStreamDto,
  ValuationDto_Serialize as ValuationDto,
} from "@/bindings";

export const { tradeAmount, previewEvent, recordEvent } = commands;

const ledgerQueryKeys = [
  ["events"],
  ["summary"],
  ["verification"],
  ["health"],
  ["valuation"],
  ["allocation-backtest"],
  ["asset-chart"],
  ["proposals", "preview"],
  ["reconcile"],
];

export function invalidateLedger(queryClient: QueryClient) {
  return Promise.all(
    ledgerQueryKeys.map((queryKey) =>
      queryClient.invalidateQueries({ queryKey }),
    ),
  );
}

export const appVersionQueryOptions = queryOptions({
  queryKey: ["app-version"],
  queryFn: () => commands.appVersion(),
});

export const newsQueryOptions = queryOptions({
  queryKey: ["news"],
  queryFn: () => commands.getNews(),
  staleTime: 15 * 60_000,
  refetchInterval: 15 * 60_000,
  refetchIntervalInBackground: false,
});

export const pendingProposalCountQueryOptions = queryOptions({
  queryKey: ["proposals", "pending-count"],
  queryFn: () => commands.countPendingProposalBatches(),
  refetchInterval: 30_000,
  refetchIntervalInBackground: false,
});

export const reconcileQueryKey = ["reconcile"] as const;

export const reconcileOpenCountQueryOptions = queryOptions({
  queryKey: [...reconcileQueryKey, "open-count"],
  queryFn: () => commands.countOpenReconciliationFindings(),
  refetchInterval: 30_000,
  refetchIntervalInBackground: false,
});

export const exchangeStatusQueryOptions = queryOptions({
  queryKey: ["exchange-status"],
  queryFn: () => commands.getExchangeStatus(),
});

export function invalidateReconciliation(queryClient: QueryClient) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: reconcileQueryKey }),
    queryClient.invalidateQueries({
      queryKey: exchangeStatusQueryOptions.queryKey,
    }),
  ]);
}

export const aiSettingsQueryOptions = queryOptions({
  queryKey: ["ai-settings"],
  queryFn: () => commands.getAiSettings(),
});

export function llmTelemetryQueryOptions(days: number) {
  return queryOptions({
    queryKey: ["llm-telemetry", days],
    queryFn: () => commands.getLlmTelemetry(days),
  });
}

export const mcpLaunchInfoQueryOptions = queryOptions({
  queryKey: ["mcp-launch-info"],
  queryFn: () => commands.getMcpLaunchInfo(),
  staleTime: Infinity,
});

export const demoModeMutationKey = ["demo-mode"] as const;

export function useDemoSwitching() {
  return useIsMutating({ mutationKey: demoModeMutationKey }) > 0;
}

export const demoStatusQueryOptions = queryOptions({
  queryKey: ["demo-status"],
  queryFn: () => commands.getDemoStatus(),
});

export const backupStatusQueryOptions = queryOptions({
  queryKey: ["backup-status"],
  queryFn: () => commands.ensureScheduledBackup(),
  staleTime: 60_000,
  refetchInterval: 60 * 60_000,
  refetchIntervalInBackground: true,
  refetchOnWindowFocus: false,
});

export function useOpenNewsArticle(onFailed: (error: unknown) => void) {
  return useMutation({
    mutationFn: (link: string) => commands.openNewsArticle(link),
    onError: onFailed,
  });
}
