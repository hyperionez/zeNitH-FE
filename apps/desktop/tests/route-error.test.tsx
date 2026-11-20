import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { createAppRouter, createQueryClient } from "@/app/router";

vi.mock("@/bindings", () => import("./commands"));

vi.mock("@/features/events/EventsPage", () => ({
  EventsPage: () => {
    throw new Error("Gagal memuat event");
  },
}));

it("announces a route error as an alert", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const router = createAppRouter({
    history: createMemoryHistory({ initialEntries: ["/events"] }),
    queryClient: createQueryClient(),
  });
  render(<RouterProvider router={router} />);

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Gagal memuat event",
  );
});
