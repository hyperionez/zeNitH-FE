import { createFileRoute } from "@tanstack/react-router";
import { RecordEventPage } from "@/features/events/RecordEventPage";

export const Route = createFileRoute("/events/new")({
  staticData: { title: "page.recordEvent.title" },
  component: RecordEventPage,
});
