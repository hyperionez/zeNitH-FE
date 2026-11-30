import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/assets")({
  staticData: { title: "page.assets.title" },
});
