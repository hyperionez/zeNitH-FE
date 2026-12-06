import { createFileRoute } from "@tanstack/react-router";
import { validateProposalsSearch } from "@/features/proposals/search";

export const Route = createFileRoute("/proposals")({
  staticData: { title: "page.proposals.title" },
  validateSearch: validateProposalsSearch,
});
