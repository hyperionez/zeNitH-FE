import { createFileRoute } from "@tanstack/react-router";
import { EventDetailPage } from "@/features/events/EventDetailPage";
import { parseSeq } from "@/features/events/search";

export const Route = createFileRoute("/events/$seq")({
  staticData: { title: "page.eventDetail.title" },
  params: {
    parse: ({ seq }) => ({ seq: parseSeq(seq) }),
    stringify: ({ seq }) => ({ seq: String(seq) }),
  },
  component: EventDetailPage,
});
