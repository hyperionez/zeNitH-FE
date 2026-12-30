import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "@/app/router";
import { routeTransitionTypes } from "@/app/route-transitions";
import { requestColdBootSplash } from "@/app/splash/preferences";
import { transitionColorScheme, useColorScheme } from "@/app/theme";
import { compoundingSeries } from "@/features/landing/compounding";
import { summaryQueryOptions } from "@/features/summary/api";
import { commands } from "./commands";
import "./dialog";
import { marketSummary } from "./market-fixtures";
import { renderAppAt } from "./render";

vi.mock("@/bindings", () => import("./commands"));

const slow = { timeout: 10_000 };

function stubMatchMedia(dark = false, reducedMotion = false) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches:
        (dark && query === "(prefers-color-scheme: dark)") ||
        (reducedMotion && query === "(prefers-reduced-motion: reduce)"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

beforeEach(async () => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  stubMatchMedia(false, false);
  await i18next.changeLanguage("en");
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  let meta = document.querySelector('meta[name="color-scheme"]');
  if (meta === null) {
    meta = document.createElement("meta");
    meta.setAttribute("name", "color-scheme");
    document.head.appendChild(meta);
  }
  meta.setAttribute("content", "light dark");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

describe("routeTransitionTypes", () => {
  it("returns false for initial load or same route", () => {
    expect(routeTransitionTypes(undefined, "/summary")).toBe(false);
    expect(routeTransitionTypes("/summary", "/summary")).toBe(false);
    expect(routeTransitionTypes("/assets/BTC", "/assets/BTC")).toBe(false);
  });

  it("returns landing when entering /landing and fade when leaving /landing", () => {
    expect(routeTransitionTypes("/summary", "/landing")).toEqual(["landing"]);
    expect(routeTransitionTypes("/risk", "/landing")).toEqual(["landing"]);
    expect(routeTransitionTypes("/landing", "/summary")).toEqual(["fade"]);
    expect(routeTransitionTypes("/landing", "/settings")).toEqual(["fade"]);
  });

  it("returns forward and backward based on page order and detail depth", () => {
    expect(routeTransitionTypes("/summary", "/assets")).toEqual(["forward"]);
    expect(routeTransitionTypes("/assets", "/assets/BTC")).toEqual(["forward"]);
    expect(routeTransitionTypes("/assets/BTC", "/events")).toEqual(["forward"]);
    expect(routeTransitionTypes("/events", "/risk")).toEqual(["forward"]);
    expect(routeTransitionTypes("/risk", "/settings")).toEqual(["forward"]);

    expect(routeTransitionTypes("/settings", "/verify")).toEqual(["backward"]);
    expect(routeTransitionTypes("/assets/BTC", "/assets")).toEqual([
      "backward",
    ]);
    expect(routeTransitionTypes("/risk", "/summary")).toEqual(["backward"]);
    expect(routeTransitionTypes("/assets/AAA", "/assets/BBB")).toBe(false);
    expect(routeTransitionTypes("/events/1", "/events/2")).toBe(false);
  });
});

describe("compoundingSeries", () => {
  it("returns exact contributed totals when annual return is 0%", () => {
    const series = compoundingSeries({
      initial: 0,
      monthly: 0,
      annualRatePercent: 0,
      years: 1,
    });
    expect(series).toEqual([
      { year: 0, contributed: 0, balance: 0 },
      { year: 1, contributed: 0, balance: 0 },
    ]);

    const zeroRate = compoundingSeries({
      initial: 10000,
      monthly: 500,
      annualRatePercent: 0,
      years: 5,
    });
    expect(zeroRate).toHaveLength(6);
    expect(zeroRate[0]).toEqual({
      year: 0,
      contributed: 10000,
      balance: 10000,
    });
    expect(zeroRate[5]).toEqual({
      year: 5,
      contributed: 40000,
      balance: 40000,
    });
  });

  it("compounds monthly at maximum slider bounds without NaN or Infinity", () => {
    const series = compoundingSeries({
      initial: 100000,
      monthly: 5000,
      annualRatePercent: 30,
      years: 30,
    });
    expect(series).toHaveLength(31);
    expect(series[0]).toEqual({
      year: 0,
      contributed: 100000,
      balance: 100000,
    });
    const finalYear = series.at(-1);
    expect(finalYear?.year).toBe(30);
    expect(finalYear?.contributed).toBe(100000 + 5000 * 12 * 30);
    expect(Number.isFinite(finalYear?.balance)).toBe(true);
    expect(finalYear?.balance ?? 0).toBeGreaterThan(
      finalYear?.contributed ?? 0,
    );
  });

  it("matches exact monthly compounding for one year", () => {
    const series = compoundingSeries({
      initial: 1200,
      monthly: 100,
      annualRatePercent: 12,
      years: 1,
    });
    let expected = 1200;
    for (let month = 0; month < 12; month += 1) {
      expected = expected * 1.01 + 100;
    }
    expect(series[1]?.balance).toBeCloseTo(expected, 8);
    expect(series[1]?.contributed).toBe(2400);
  });
});

describe("CommandPalette", () => {
  it("opens on Ctrl+K, navigates with arrow keys and Enter, hides assets until searched, and does not fetch summary", async () => {
    const queryClient = createQueryClient();
    queryClient.setQueryData(summaryQueryOptions.queryKey, marketSummary);
    renderAppAt("/risk", queryClient);
    await screen.findByRole("heading", { level: 1, name: "Risk" }, slow);
    expect(commands.getSummary).not.toHaveBeenCalled();

    fireEvent.keyDown(document, { key: "k", ctrlKey: true });

    const combobox = await screen.findByRole(
      "combobox",
      {
        name: "Search pages, actions, or assets",
      },
      slow,
    );
    expect(screen.queryByRole("group", { name: "Held assets" })).toBeNull();

    const firstActive = combobox.getAttribute("aria-activedescendant");
    fireEvent.keyDown(combobox, { key: "ArrowDown" });
    const secondActive = combobox.getAttribute("aria-activedescendant");
    expect(secondActive).not.toBe(firstActive);

    fireEvent.keyDown(combobox, { key: "ArrowUp" });
    expect(combobox.getAttribute("aria-activedescendant")).toBe(firstActive);

    fireEvent.change(combobox, { target: { value: "AAA" } });
    const assetsGroup = screen.getByRole("group", { name: "Held assets" });
    expect(assetsGroup).toHaveTextContent("AAA");
    expect(assetsGroup).not.toHaveTextContent("OLD");

    fireEvent.keyDown(combobox, { key: "Enter" });
    await waitFor(() => {
      expect(
        screen.queryByRole("combobox", {
          name: "Search pages, actions, or assets",
        }),
      ).toBeNull();
    });
    expect(commands.getSummary).not.toHaveBeenCalled();
  });

  it("ignores Ctrl+K while another modal dialog is open", async () => {
    const user = userEvent.setup();
    renderAppAt("/risk");
    await screen.findByRole("heading", { level: 1, name: "Risk" }, slow);

    await user.click(
      screen.getByRole("button", { name: /Helper menu and quick actions/ }),
    );
    await user.click(screen.getByRole("button", { name: "Record event" }));
    expect(
      await screen.findByRole("dialog", { name: "Record event" }, slow),
    ).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "k", ctrlKey: true });

    expect(
      screen.queryByRole("combobox", {
        name: "Search pages, actions, or assets",
      }),
    ).toBeNull();
  });

  it("ignores Ctrl+K while the splash overlay keeps the shell inert", async () => {
    vi.useFakeTimers();
    requestColdBootSplash();
    const router = renderAppAt("/risk");
    await act(async () => {
      await router.load();
    });
    expect(document.querySelector(".splash-overlay")).not.toBeNull();

    fireEvent.keyDown(document, { key: "k", ctrlKey: true });

    expect(
      screen.queryByRole("combobox", {
        name: "Search pages, actions, or assets",
      }),
    ).toBeNull();
  });
});

describe("theme synchronization and matchMedia resilience", () => {
  function TwoThemeReaders() {
    const first = useColorScheme();
    const second = useColorScheme();
    return (
      <div>
        <span data-testid="first-scheme">{first.rendered}</span>
        <span data-testid="second-scheme">{second.rendered}</span>
        <button
          type="button"
          onClick={() => {
            first.setOverride("dark");
          }}
        >
          Force dark
        </button>
      </div>
    );
  }

  it("keeps multiple useColorScheme instances synchronized", async () => {
    const user = userEvent.setup();
    render(<TwoThemeReaders />);

    expect(screen.getByTestId("first-scheme")).toHaveTextContent("light");
    expect(screen.getByTestId("second-scheme")).toHaveTextContent("light");

    await user.click(screen.getByRole("button", { name: "Force dark" }));

    expect(screen.getByTestId("first-scheme")).toHaveTextContent("dark");
    expect(screen.getByTestId("second-scheme")).toHaveTextContent("dark");
    expect(
      document
        .querySelector('meta[name="color-scheme"]')
        ?.getAttribute("content"),
    ).toBe("dark");
  });

  it("synchronizes theme between Settings, Landing StudioDock, and CommandPalette", async () => {
    const user = userEvent.setup();
    renderAppAt("/settings");

    await user.click(
      await screen.findByRole("button", { name: "Switch to dark theme" }, slow),
    );
    expect(localStorage.getItem("color-scheme")).toBe("dark");

    await user.click(screen.getByRole("link", { name: "Open zeNitH home" }));
    expect(
      await screen.findByRole("radio", { name: "Ink" }, slow),
    ).toBeChecked();

    await user.click(screen.getByRole("radio", { name: "Paper" }));
    expect(localStorage.getItem("color-scheme")).toBeNull();
    expect(screen.getByRole("radio", { name: "Paper" })).toBeChecked();
  });

  it("applies transitionColorScheme safely when window.matchMedia is missing", async () => {
    vi.stubGlobal("matchMedia", undefined);
    const apply = vi.fn();

    await expect(transitionColorScheme(null, apply)).resolves.toBeUndefined();
    expect(apply).toHaveBeenCalledOnce();
  });
});
