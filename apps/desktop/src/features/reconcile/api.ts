import {
  infiniteQueryOptions,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { Channel } from "@tauri-apps/api/core";
import { commands } from "@/bindings";
import type {
  ExchangeIdDto,
  FindingKindDto,
  ResolutionStatusDto,
  StatementCsvPresetDto,
  SyncProgressDto,
} from "@/bindings";
import { invalidateReconciliation, reconcileQueryKey } from "@/app/api";

export type {
  AccountScopeDto,
  ExchangeCursorDto,
  ExchangeFindingValuesDto_Serialize as ExchangeFindingValuesDto,
  ExchangeIdDto,
  ExchangeSyncReportDto,
  FindingKindDto,
  ImportErrorCodeDto,
  ImportRowErrorDto_Serialize as ImportRowErrorDto,
  LedgerFindingValuesDto_Serialize as LedgerFindingValuesDto,
  ReconciliationCoverageDto_Serialize as ReconciliationCoverageDto,
  ReconciliationDiffDto_Serialize as ReconciliationDiffDto,
  ReconciliationFindingDto_Serialize as ReconciliationFindingDto,
  ReconciliationSummaryDto,
  ResolutionStatusDto,
  StatementCsvPresetDto,
  StatementImportReportDto_Serialize as StatementImportReportDto,
  SyncProgressDto,
  SyncStreamDto,
  WalletDeltaDto,
} from "@/bindings";

export {
  aiSettingsQueryOptions,
  exchangeStatusQueryOptions,
  invalidateReconciliation,
} from "@/app/api";

export const findingPageSize = 30;

export interface FindingFilters {
  kinds: FindingKindDto[];
  asset: string | null;
  exchange: ExchangeIdDto | null;
  includeResolved: boolean;
}

export function diffQueryOptions(filters: FindingFilters) {
  return infiniteQueryOptions({
    queryKey: [...reconcileQueryKey, "diff", filters],
    queryFn: ({ pageParam }) =>
      commands.getReconciliationDiff({
        exchange: filters.exchange,
        asset: filters.asset,
        kinds: filters.kinds.length === 0 ? null : filters.kinds,
        include_resolved: filters.includeResolved,
        limit: findingPageSize,
        cursor: pageParam,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  });
}

export function runBybitSync(
  from: string,
  to: string,
  onProgress: (progress: SyncProgressDto) => void,
) {
  const channel = new Channel<SyncProgressDto>();
  channel.onmessage = onProgress;
  return commands.syncBybit(from, to, channel);
}

export function chooseStatementCsv() {
  return commands.chooseStatementCsv();
}

export function useImportStatement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (preset: StatementCsvPresetDto) =>
      commands.importStatementCsv(preset),
    onSuccess: (outcome) =>
      outcome.outcome === "imported"
        ? invalidateReconciliation(queryClient)
        : undefined,
  });
}

export function useResolveFinding() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      fingerprint,
      status,
      note,
    }: {
      fingerprint: string;
      status: ResolutionStatusDto;
      note: string;
    }) =>
      commands.resolveReconciliationFinding(fingerprint, status, note, null),
    onSuccess: () => invalidateReconciliation(queryClient),
  });
}

export function useReopenFinding() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (fingerprint: string) =>
      commands.unresolveReconciliationFinding(fingerprint),
    onSuccess: () => invalidateReconciliation(queryClient),
  });
}

export function useCreateReconciliationProposals() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (fingerprints: string[]) =>
      commands.createReconciliationProposals(fingerprints, null),
    onSettled: () =>
      Promise.all([
        invalidateReconciliation(queryClient),
        queryClient.invalidateQueries({ queryKey: ["proposals"] }),
      ]),
  });
}
