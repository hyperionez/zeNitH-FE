import { createFileRoute } from "@tanstack/react-router";
import { ReconcilePage } from "@/features/reconcile/ReconcilePage";
import { validateReconcileSearch } from "@/features/reconcile/search";

export const Route = createFileRoute("/reconcile")({
  staticData: { title: "nav.reconcile" },
  validateSearch: validateReconcileSearch,
  component: ReconcilePage,
});
