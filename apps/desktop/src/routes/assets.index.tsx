import { createFileRoute } from "@tanstack/react-router";
import { AssetsPage } from "@/features/assets/AssetsPage";

export const Route = createFileRoute("/assets/")({
  staticData: { title: "page.assets.title" },
  component: AssetsPage,
});
