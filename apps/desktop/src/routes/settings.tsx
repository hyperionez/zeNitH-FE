import { createFileRoute } from "@tanstack/react-router";
import { SettingsPage } from "@/features/settings/SettingsPage";

export const Route = createFileRoute("/settings")({
  staticData: { title: "page.settings.title" },
  component: SettingsPage,
});
