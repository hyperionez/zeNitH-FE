import { createFileRoute, stripSearchParams } from "@tanstack/react-router";
import { validateEventSearch } from "@/features/events/search";

export const Route = createFileRoute("/events")({
  staticData: { title: "page.events.title" },
  validateSearch: validateEventSearch,
  search: { middlewares: [stripSearchParams({ types: [] })] },
});
