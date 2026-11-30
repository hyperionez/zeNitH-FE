import { createFileRoute } from "@tanstack/react-router";
import { AssetDetailPage } from "@/features/assets/AssetDetailPage";

export const Route = createFileRoute("/assets/$symbol")({
  staticData: { title: "page.assetDetail.title" },
  component: AssetDetailPage,
});
