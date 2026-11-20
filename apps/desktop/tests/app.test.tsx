import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { createAppRouter } from "@/app/router";

vi.mock("@/bindings", () => ({
  commands: { appVersion: () => Promise.resolve("9.9.9-test") },
}));

function renderAppAt(path: string) {
  const router = createAppRouter({
    history: createMemoryHistory({ initialEntries: [path] }),
    queryClient: new QueryClient(),
  });
  render(<RouterProvider router={router} />);
}

describe("app shell", () => {
  it("navigates to the Event page from the sidebar", async () => {
    renderAppAt("/summary");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("link", { name: "Event" }));

    expect(
      await screen.findByText("Riwayat event ledger akan tampil di sini."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Event" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "Ringkasan" })).not.toHaveAttribute(
      "aria-current",
    );
    expect(
      screen.getByRole("navigation", { name: "Navigasi utama" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: "Event" }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(document.title).toBe("Event | zeNitH");
    });
  });

  it("moves focus to the page heading from the skip link", async () => {
    renderAppAt("/summary");
    const user = userEvent.setup();
    const heading = await screen.findByRole("heading", {
      level: 1,
      name: "Ringkasan",
    });

    await user.tab();
    const skipLink = screen.getByRole("link", {
      name: "Lewati ke konten utama",
    });
    expect(skipLink).toHaveFocus();

    await user.keyboard("{Enter}");
    expect(heading).toHaveFocus();
  });

  it("titles the page from the route's own static data", async () => {
    renderAppAt("/risk");

    expect(
      await screen.findByRole("heading", { level: 1, name: "Risiko" }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(document.title).toBe("Risiko | zeNitH");
    });
  });

  it("names unknown routes in the page heading", async () => {
    renderAppAt("/missing");

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Halaman tidak ditemukan",
      }),
    ).toBeInTheDocument();
  });

  it("shows the app version in the header", async () => {
    renderAppAt("/summary");

    expect(await screen.findByText("v9.9.9-test")).toBeInTheDocument();
  });
});
