import { createFileRoute } from "@tanstack/react-router";
import { ProposalsPage } from "@/features/proposals/ProposalsPage";

export const Route = createFileRoute("/proposals/")({
  staticData: { title: "page.proposals.title" },
  component: ProposalsPage,
});
