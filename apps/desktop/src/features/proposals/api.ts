import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { commands } from "@/bindings";
import type {
  ImportCsvInput_Deserialize,
  ImportFileKindDto,
  ImportScreenshotInput_Deserialize,
  ListProposalsInput_Deserialize,
  ProposalBatchCursorDto,
  UpdateProposalDraftInput_Deserialize,
} from "@/bindings";
import { invalidateLedger, invalidateReconciliation } from "@/app/api";
import type { ProposalStatusFilter } from "./search";

export type {
  CsvPresetDto,
  ImportErrorCodeDto,
  ImportOutcomeDto_Serialize as ImportOutcomeDto,
  ImportRowErrorDto_Serialize as ImportRowErrorDto,
  ProposalBatchDto_Serialize as ProposalBatchDto,
  ProposalBatchPreviewDto_Serialize as ProposalBatchPreviewDto,
  ProposalItemDto_Serialize as ProposalItemDto,
  ProposalItemErrorDto_Serialize as ProposalItemErrorDto,
  ProposalSourceDto,
  ProposalWarningDto_Serialize as ProposalWarningDto,
  UpdateProposalDraftInput_Deserialize as UpdateProposalDraftInput,
} from "@/bindings";

export {
  aiSettingsQueryOptions,
  pendingProposalCountQueryOptions,
  tradeAmount,
} from "@/app/api";

export function chooseImportFile(kind: ImportFileKindDto) {
  return commands.chooseImportFile(kind);
}

export const proposalPageSize = 50;

function listInput(
  status: ProposalStatusFilter,
  cursor: ProposalBatchCursorDto | null,
): ListProposalsInput_Deserialize {
  return {
    ...(status === "all" ? {} : { status }),
    limit: proposalPageSize,
    ...(cursor === null
      ? {}
      : { before_sort_at: cursor.sort_at, before_batch_id: cursor.batch_id }),
  };
}

export function proposalListQueryOptions(status: ProposalStatusFilter) {
  return infiniteQueryOptions({
    queryKey: ["proposals", "list", status],
    queryFn: ({ pageParam }) =>
      commands.listProposals(listInput(status, pageParam)),
    initialPageParam: null as ProposalBatchCursorDto | null,
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  });
}

export function proposalBatchQueryOptions(batchId: string) {
  return queryOptions({
    queryKey: ["proposals", "batch", batchId],
    queryFn: () => commands.getProposalBatch(batchId),
  });
}

export function proposalPreviewQueryOptions(batchId: string) {
  return queryOptions({
    queryKey: ["proposals", "preview", batchId],
    queryFn: () => commands.previewProposalBatch(batchId),
  });
}

export function invalidateProposals(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: ["proposals"] });
}

export function useApproveProposalBatch(batchId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => commands.approveProposalBatch(batchId),
    onSettled: () =>
      Promise.all([
        invalidateProposals(queryClient),
        invalidateLedger(queryClient),
      ]),
  });
}

export function useRejectProposalBatch(batchId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => commands.rejectProposalBatch(batchId),
    onSettled: () =>
      Promise.all([
        invalidateProposals(queryClient),
        invalidateReconciliation(queryClient),
      ]),
  });
}

export function useUpdateProposalDraft() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateProposalDraftInput_Deserialize) =>
      commands.updateProposalDraft(input),
    onSettled: () => invalidateProposals(queryClient),
  });
}

export function useImportFile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (
      input:
        | { kind: "csv"; input: ImportCsvInput_Deserialize }
        | { kind: "screenshot"; input: ImportScreenshotInput_Deserialize },
    ) =>
      input.kind === "csv"
        ? commands.importCsvFile(input.input)
        : commands.importScreenshotFile(input.input),
    onSuccess: (outcome) =>
      outcome.outcome === "imported"
        ? invalidateProposals(queryClient)
        : undefined,
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: ["llm-telemetry"] }),
  });
}
