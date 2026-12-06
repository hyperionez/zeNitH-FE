import { screen, waitFor } from "@testing-library/react";
import i18next from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderAppAt } from "./render";

vi.mock("@/bindings", () => import("./commands"));

const scrollIntoView = vi.fn();

beforeEach(async () => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  await i18next.changeLanguage("id");
  Element.prototype.scrollIntoView = scrollIntoView;
});

afterEach(() => {
  scrollIntoView.mockReset();
});

describe("settings section search param", () => {
  it("scrolls to and focuses the requested section heading", async () => {
    renderAppAt("/settings?section=demo");

    const heading = await screen.findByRole("heading", {
      level: 2,
      name: "Mode demo",
    });
    await waitFor(() => {
      expect(heading).toHaveFocus();
    });
    expect(heading).toHaveAttribute("tabindex", "-1");
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" });
  });

  it.each([
    ["ai", "Asisten AI"],
    ["mcp", "Akses klien MCP lokal"],
  ])("focuses the %s section heading", async (section, name) => {
    renderAppAt(`/settings?section=${section}`);

    const heading = await screen.findByRole("heading", { level: 2, name });
    await waitFor(() => {
      expect(heading).toHaveFocus();
    });
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" });
  });

  it("keeps the section in view after the router resets the scroll", async () => {
    const scrolls: string[] = [];
    vi.spyOn(window, "scrollTo").mockImplementation(() => {
      scrolls.push("window");
    });
    scrollIntoView.mockImplementation(function (this: Element) {
      scrolls.push(this.id);
    });
    renderAppAt("/settings?section=mcp");

    const heading = await screen.findByRole("heading", {
      level: 2,
      name: "Akses klien MCP lokal",
    });
    await waitFor(() => {
      expect(scrolls).toContain("window");
    });
    await waitFor(() => {
      expect(scrolls.at(-1)).toBe(heading.id);
    });
    expect(heading).toHaveFocus();
  });

  it("ignores an unknown section", async () => {
    renderAppAt("/settings?section=unknown");

    await screen.findByRole("heading", { level: 2, name: "Mode demo" });
    expect(document.activeElement).toBe(document.body);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});
