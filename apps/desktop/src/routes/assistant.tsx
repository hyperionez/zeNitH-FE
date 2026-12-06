import { createFileRoute } from "@tanstack/react-router";
import { AssistantPage } from "@/features/assistant/AssistantPage";

export const Route = createFileRoute("/assistant")({
  staticData: { title: "page.assistant.title" },
  component: AssistantPage,
});
