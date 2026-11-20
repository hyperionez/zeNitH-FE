import { createFileRoute } from "@tanstack/react-router";
import { RiskPage } from "@/features/risk/RiskPage";

export const Route = createFileRoute("/risk")({
  staticData: { title: "page.risk.title" },
  component: RiskPage,
});
