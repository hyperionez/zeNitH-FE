import { createFileRoute } from "@tanstack/react-router";
import { AssistantPage } from "@/features/assistant/AssistantPage";
import { validateAssistantSearch } from "@/features/assistant/search";

export const Route = createFileRoute("/assistant")({
  staticData: { title: "page.assistant.title" },
  validateSearch: validateAssistantSearch,
  component: AssistantPage,
});
