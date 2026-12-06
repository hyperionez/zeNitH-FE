import { createFileRoute } from "@tanstack/react-router";
import { ProposalBatchPage } from "@/features/proposals/ProposalBatchPage";
import { validateProposalBatchSearch } from "@/features/proposals/search";

export const Route = createFileRoute("/proposals/$batchId")({
  staticData: { title: "page.proposalBatch.title" },
  validateSearch: validateProposalBatchSearch,
  component: ProposalBatchPage,
});
