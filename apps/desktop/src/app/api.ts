import {
  queryOptions,
  useIsMutating,
  useMutation,
} from "@tanstack/react-query";
import { commands } from "@/bindings";

export type {
  BackupAttention,
  BackupCheckDto_Serialize as BackupCheckDto,
  BackupStatusDto_Serialize as BackupStatusDto,
  CommandErrorKind,
  DemoStatusDto,
  HealthDto_Serialize as HealthDto,
  HealthStatus,
  HoldingDto_Serialize as HoldingDto,
  NewsArticleDto_Serialize as NewsArticleDto,
  NewsDigestDto_Serialize as NewsDigestDto,
  PositionDto_Serialize as PositionDto,
  ValuationDto_Serialize as ValuationDto,
} from "@/bindings";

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
