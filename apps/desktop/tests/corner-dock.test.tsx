import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setAmountsHidden } from "@/app/privacy";
import css from "@/index.css?raw";
import { commands } from "./commands";
import "./dialog";
import { renderAppAt } from "./render";

vi.mock("@/bindings", () => import("./commands"));

const helperNames = ["Asisten AI", "Usulan", "Berita", "Pengaturan"];
const actionNames = [
  "Catat event",
  "Impor CSV",
  "Impor Screenshot",
  "Sembunyikan nominal",
];

beforeEach(async () => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  await i18next.changeLanguage("id");
  localStorage.clear();
  commands.countPendingProposalBatches.mockResolvedValue(0);
});

afterEach(() => {
  setAmountsHidden(false);
});

function dockTrigger() {
  return screen.findByRole("button", {
    name: /^(Tutup )?[Mm]enu helper dan aksi cepat/,
  });
}

describe("core navbar", () => {
  it("keeps exactly the four core tabs around the logo", async () => {
    renderAppAt("/risk");
    const navigation = await screen.findByRole("navigation", { name: "Utama" });

    const links = within(navigation).getAllByRole("link");
    expect(links.map((link) => link.textContent)).toEqual([
      "Ringkasan",
      "Aset",
      "Event",
      "Risiko",
    ]);
    expect(
      within(navigation).getByRole("link", { name: "Risiko" }),
    ).toHaveAttribute("aria-current", "page");
  });

  it("keeps room under the page content for the corner dock", async () => {
    renderAppAt("/summary");

    expect(await screen.findByRole("main")).toHaveClass("pb-24");
  });
});

describe("corner dock", () => {
  it("opens both arms from the trigger and closes them again", async () => {
    renderAppAt("/summary");
    const user = userEvent.setup();
    const trigger = await dockTrigger();

    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("group", { name: "Tab helper" })).toBeNull();

    await user.click(trigger);

    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(trigger).toHaveAccessibleName("Tutup menu helper dan aksi cepat");
    const helpers = screen.getByRole("group", { name: "Tab helper" });
    expect(
      within(helpers)
        .getAllByRole("link")
        .map((link) => link.getAttribute("aria-labelledby")),
    ).toHaveLength(4);
    for (const name of helperNames) {
      expect(within(helpers).getByRole("link", { name })).toBeInTheDocument();
    }
    const actions = screen.getByRole("group", { name: "Aksi cepat" });
    for (const name of actionNames) {
      expect(within(actions).getByRole("button", { name })).toBeInTheDocument();
    }

    await user.click(trigger);

    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("group", { name: "Aksi cepat" })).toBeNull();
  });

  it("names every icon from its semi-capsule tooltip", async () => {
    renderAppAt("/summary");
    const user = userEvent.setup();
    await user.click(await dockTrigger());

    const assistant = screen.getByRole("link", { name: "Asisten AI" });
    const tooltip = document.getElementById(
      assistant.getAttribute("aria-labelledby") ?? "",
    );
    expect(tooltip).toHaveAttribute("popover", "hint");
    expect(tooltip).toHaveClass("dock-tooltip");
    expect(tooltip).toHaveTextContent("Asisten AI");
    expect(assistant).toHaveAttribute("interestfor", tooltip?.id);
    expect(assistant).not.toHaveAttribute("aria-label");
  });

  it("closes the tooltip first, then the dock, and returns focus to the trigger", async () => {
    renderAppAt("/summary");
    const user = userEvent.setup();
    const trigger = await dockTrigger();
    await user.click(trigger);

    await user.tab();
    const focused = document.activeElement;
    expect(focused).toHaveAccessibleName("Asisten AI");
    const tooltip = document.getElementById(
      focused?.getAttribute("aria-labelledby") ?? "",
    );
    await waitFor(() => {
      expect(tooltip).toHaveAttribute("data-popover-open");
    });

    await user.keyboard("{Escape}");
    expect(tooltip).not.toHaveAttribute("data-popover-open");
    expect(trigger).toHaveAttribute("aria-expanded", "true");

    await user.keyboard("{Escape}");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveFocus();
  });

  it("navigates to a helper page and closes the dock", async () => {
    renderAppAt("/summary");
    const user = userEvent.setup();
    const trigger = await dockTrigger();
    await user.click(trigger);

    await user.click(screen.getByRole("link", { name: "Pengaturan" }));

    expect(
      await screen.findByRole("heading", { level: 1, name: "Pengaturan" }),
    ).toBeInTheDocument();
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveFocus();
  });

  it("toggles hidden amounts from the quick actions", async () => {
    renderAppAt("/summary");
    const user = userEvent.setup();
    await user.click(await dockTrigger());
    const hide = screen.getByRole("button", { name: "Sembunyikan nominal" });

    expect(hide).toHaveAttribute("aria-pressed", "false");
    await user.click(hide);

    expect(hide).toHaveAttribute("aria-pressed", "true");
    expect(localStorage.getItem("hide-amounts")).toBe("true");
  });

  it("opens the record event dialog from any page", async () => {
    renderAppAt("/risk");
    const user = userEvent.setup();
    const trigger = await dockTrigger();
    await user.click(trigger);

    await user.click(screen.getByRole("button", { name: "Catat event" }));

    expect(
      await screen.findByRole("dialog", { name: "Catat event" }),
    ).toBeInTheDocument();
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });
});

describe("pending proposals count", () => {
  it("shows the count on the trigger while closed and on Proposals while open", async () => {
    commands.countPendingProposalBatches.mockResolvedValue(3);
    renderAppAt("/summary");
    const user = userEvent.setup();

    const trigger = await screen.findByRole("button", {
      name: "Menu helper dan aksi cepat, 3 menunggu tinjauan",
    });
    const badge = within(trigger).getByText("3");
    expect(badge).toHaveAttribute("aria-hidden", "true");

    await user.click(trigger);

    expect(within(trigger).queryByText("3")).toBeNull();
    const proposals = screen.getByRole("link", {
      name: "Usulan, 3 menunggu tinjauan",
    });
    expect(within(proposals).getByText("3")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
  });

  it("caps the count at 9+ and hides it at zero", async () => {
    commands.countPendingProposalBatches.mockResolvedValue(12);
    renderAppAt("/summary");

    const trigger = await screen.findByRole("button", {
      name: "Menu helper dan aksi cepat, 12 menunggu tinjauan",
    });
    expect(within(trigger).getByText("9+")).toBeInTheDocument();
  });

  it("shows no count when nothing waits", async () => {
    renderAppAt("/summary");

    const trigger = await screen.findByRole("button", {
      name: "Menu helper dan aksi cepat",
    });
    await waitFor(() => {
      expect(commands.countPendingProposalBatches).toHaveBeenCalled();
    });
    expect(trigger.querySelector("[aria-hidden='true'].nav-count")).toBeNull();
  });
});

describe("active helper pill", () => {
  it("names the helper page while the dock is closed", async () => {
    renderAppAt("/news");
    const user = userEvent.setup();
    const trigger = await dockTrigger();

    const pill = await waitFor(() => {
      const element = document.querySelector("[data-active-helper]");
      expect(element).not.toBeNull();
      return element;
    });
    expect(pill).toHaveTextContent("Berita");

    await user.click(trigger);

    expect(document.querySelector("[data-active-helper]")).toBeNull();
    expect(screen.getByRole("link", { name: "Berita" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("stays away from core pages", async () => {
    renderAppAt("/summary");
    await dockTrigger();

    expect(document.querySelector("[data-active-helper]")).toBeNull();
  });
});

describe("toast placement", () => {
  it("stacks toasts from the top right corner, clear of the dock", () => {
    const toastRule = /\.toast \{([\s\S]*?)\n {2}\}/.exec(css)?.[1] ?? "";

    expect(toastRule).toContain("top: 4rem;");
    expect(toastRule).toContain("inset-inline-end: 1rem;");
    expect(toastRule).not.toContain("bottom: 1rem;");
    expect(toastRule).toContain("top: calc(anchor(bottom) + 0.5rem);");
  });
});
