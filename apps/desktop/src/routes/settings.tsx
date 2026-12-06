import { createFileRoute } from "@tanstack/react-router";
import { SettingsPage } from "@/features/settings/SettingsPage";
import { validateSettingsSearch } from "@/features/settings/search";

export const Route = createFileRoute("/settings")({
  staticData: { title: "page.settings.title" },
  validateSearch: validateSettingsSearch,
  component: SettingsPage,
});
