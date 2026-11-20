import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import i18next from "i18next";
import { detectLanguage } from "@/app/i18n";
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

let systemDark = false;

beforeEach(async () => {
  systemDark = false;
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(prefers-color-scheme: dark)" && systemDark,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  await i18next.changeLanguage("id");
  localStorage.clear();
  document.head.innerHTML = '<meta name="color-scheme" content="light dark" />';
});

describe("app shell", () => {
  it("navigates to the Event page from the navbar", async () => {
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
      screen.getByRole("navigation", { name: "Utama" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: "Event" }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(document.title).toBe("Event | zeNitH");
    });
  });

  it("names icon-only nav items and marks only the active one", async () => {
    renderAppAt("/risk");

    const active = await screen.findByRole("link", { name: "Risiko" });
    expect(active).toHaveAttribute("aria-current", "page");
    for (const name of ["Ringkasan", "Event", "Pengaturan"]) {
      expect(screen.getByRole("link", { name })).not.toHaveAttribute(
        "aria-current",
      );
    }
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

  it("shows the app version on the Settings page", async () => {
    renderAppAt("/settings");

    expect(await screen.findByText("v9.9.9-test")).toBeInTheDocument();
    expect(screen.getByText("Versi")).toBeInTheDocument();
  });
});

describe("language switch", () => {
  it("translates the nav, title and html lang, and persists the choice", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    renderAppAt("/settings");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("radio", { name: "English" }));

    expect(
      await screen.findByRole("link", { name: "Summary" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("navigation", { name: "Primary" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 1, name: "Settings" }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(document.title).toBe("Settings | zeNitH");
    });
    expect(document.documentElement.lang).toBe("en");
    expect(setItem).toHaveBeenCalledWith("locale", "en");
    expect(screen.getByRole("radio", { name: "English" })).toBeChecked();

    expect(detectLanguage()).toBe("en");
    setItem.mockRestore();
  });
});

describe("theme toggle", () => {
  const meta = () =>
    document
      .querySelector('meta[name="color-scheme"]')
      ?.getAttribute("content");

  it("stores an override that diverges from the system and removes it on return", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const removeItem = vi.spyOn(Storage.prototype, "removeItem");
    renderAppAt("/settings");
    const user = userEvent.setup();

    await user.click(
      await screen.findByRole("button", { name: "Ganti ke tema gelap" }),
    );

    expect(setItem).toHaveBeenCalledWith("color-scheme", "dark");
    expect(localStorage.getItem("color-scheme")).toBe("dark");
    expect(meta()).toBe("dark");
    expect(screen.getByText("Pilihan manual")).toBeInTheDocument();
    const toLight = screen.getByRole("button", {
      name: "Ganti ke tema terang",
    });
    expect(toLight).toHaveFocus();

    await user.click(toLight);

    expect(removeItem).toHaveBeenCalledWith("color-scheme");
    expect(localStorage.getItem("color-scheme")).toBeNull();
    expect(meta()).toBe("light dark");
    expect(screen.getByText("Mengikuti sistem")).toBeInTheDocument();
    setItem.mockRestore();
    removeItem.mockRestore();
  });

  it("stores light when the system is dark", async () => {
    systemDark = true;
    renderAppAt("/settings");
    const user = userEvent.setup();

    await user.click(
      await screen.findByRole("button", { name: "Ganti ke tema terang" }),
    );

    expect(localStorage.getItem("color-scheme")).toBe("light");
    expect(meta()).toBe("light");
  });

  it("keeps a stored override when the system later matches it", async () => {
    localStorage.setItem("color-scheme", "dark");
    systemDark = true;
    renderAppAt("/settings");

    expect(
      await screen.findByRole("button", { name: "Ganti ke tema terang" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Pilihan manual")).toBeInTheDocument();
    expect(localStorage.getItem("color-scheme")).toBe("dark");
  });
});
