import { queryOptions } from "@tanstack/react-query";
import { commands } from "@/bindings";

export type {
  PositionDto_Serialize as PositionDto,
  SummaryDto_Serialize as SummaryDto,
  VerificationDto_Serialize as VerificationDto,
} from "@/bindings";

export const summaryQueryOptions = queryOptions({
  queryKey: ["summary"],
  queryFn: () => commands.getSummary(),
});

export const verificationQueryOptions = queryOptions({
  queryKey: ["verification"],
  queryFn: () => commands.verifyLedger(),
  staleTime: Infinity,
  gcTime: Infinity,
});
