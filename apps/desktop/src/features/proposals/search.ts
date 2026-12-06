import type { SearchSchemaInput } from "@tanstack/react-router";

export const proposalStatusFilters = [
  "pending",
  "approved",
  "rejected",
  "all",
] as const;

export type ProposalStatusFilter = (typeof proposalStatusFilters)[number];

export interface ProposalsSearch {
  status: ProposalStatusFilter;
}

export interface ProposalBatchSearch {
  issues: boolean;
  page: number;
}

function isStatusFilter(value: unknown): value is ProposalStatusFilter {
  return proposalStatusFilters.some((known) => known === value);
}

export function validateProposalsSearch(
  search: Partial<ProposalsSearch> & SearchSchemaInput,
): ProposalsSearch {
  return {
    status: isStatusFilter(search.status) ? search.status : "pending",
  };
}

export function validateProposalBatchSearch(
  search: Partial<ProposalBatchSearch> & SearchSchemaInput,
): ProposalBatchSearch {
  const page = Number(search.page);
  const issues: unknown = search.issues;
  return {
    issues: issues === true || issues === 1 || issues === "1",
    page: Number.isSafeInteger(page) && page >= 1 ? page : 1,
  };
}
