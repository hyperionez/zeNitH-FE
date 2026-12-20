import { useEffect, useRef } from "react";
import {
  queryOptions,
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { commands } from "@/bindings";

export type {
  AiSettingsDto_Serialize as AiSettingsDto,
  AnchorAlarmDto_Serialize as AnchorAlarmDto,
  AnchorBatchDto_Serialize as AnchorBatchDto,
  AnchorBatchStatus,
  AnchorStatusDto_Serialize as AnchorStatusDto,
  EventProofDto_Serialize as EventProofDto,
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

const anchorRunningPollMs = 3_000;
const anchorSchedulePollMs = 60 * 60_000;

export const anchorStatusQueryKey = ["anchor-status"] as const;
export const anchorBatchesQueryKey = ["anchor-batches"] as const;

export const anchorStatusQueryOptions = queryOptions({
  queryKey: anchorStatusQueryKey,
  queryFn: () => commands.ensureScheduledAnchor(),
  staleTime: 60_000,
  refetchInterval: (query) =>
    query.state.data?.running === true
      ? anchorRunningPollMs
      : anchorSchedulePollMs,
  refetchIntervalInBackground: true,
  refetchOnWindowFocus: false,
});

export const anchorBatchesQueryOptions = queryOptions({
  queryKey: anchorBatchesQueryKey,
  queryFn: () => commands.listAnchorBatches(),
});

export const signerBalanceQueryOptions = queryOptions({
  queryKey: ["anchor-signer-balance"],
  queryFn: () => commands.getSignerBalance(),
  staleTime: 60_000,
  retry: false,
});

export function refreshAnchorData(queryClient: QueryClient) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: anchorBatchesQueryKey }),
    queryClient.invalidateQueries({
      queryKey: signerBalanceQueryOptions.queryKey,
    }),
  ]);
}

export function useAnchorStatus() {
  const queryClient = useQueryClient();
  const status = useQuery(anchorStatusQueryOptions);
  const running = status.data?.running === true;
  const wasRunning = useRef(running);
  useEffect(() => {
    if (wasRunning.current && !running) {
      void refreshAnchorData(queryClient);
    }
    wasRunning.current = running;
  }, [queryClient, running]);
  return status;
}

export function useVerifyEventAnchor() {
  return useMutation({
    mutationFn: (seq: number) => commands.verifyEventAnchor(seq),
  });
}

export function useExportEventProof() {
  return useMutation({
    mutationFn: (seq: number) => commands.exportEventProof(seq),
  });
}

export function useOpenExplorer(onFailed: (error: unknown) => void) {
  return useMutation({
    mutationFn: (url: string) => commands.openAnchorExplorer(url),
    onError: onFailed,
  });
}
