import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearAll } from "@/app/notifications";
import type { NewsArticleDto } from "@/app/types";
import { commands } from "./commands";
import { holding, marketSummary, marketValuation } from "./market-fixtures";
import { renderAppAt } from "./render";

vi.mock("@/bindings", () => import("./commands"));

const slow = { timeout: 10_000 };

function makeArticle(
  index: number,
  source: string,
  title: string,
  summary: string | null = `Summary for ${title}`,
): NewsArticleDto {
  return {
    source,
    title,
    link: `https://news.test/${String(index)}`,
    published_at: `2026-11-2${String(index)}T08:00:00.000000Z`,
    summary,
  };
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

beforeEach(async () => {
  vi.resetAllMocks();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  await i18next.changeLanguage("en");
  clearAll();
  commands.getSummary.mockResolvedValue(marketSummary);
  commands.getValuation.mockResolvedValue(marketValuation);
  commands.getAssetMarketStats.mockResolvedValue([
    {
      asset: "AAA",
      held: true,
      targeted: true,
      is_benchmark: false,
      last_price: "0.00012345",
      priced_at: "2026-11-20T03:00:00Z",
      change_24h: "0.034",
      change_7d: "-0.12",
      change_30d: "0.05",
      pnl_24h_usd: null,
      pnl_24h_bps: null,
    },
    {
      asset: "BBB",
      held: true,
      targeted: true,
      is_benchmark: false,
      last_price: "31415.92",
      priced_at: "2026-11-26T03:00:00Z",
      change_24h: "-0.025",
      change_7d: "0.04",
      change_30d: "0.18",
      pnl_24h_usd: null,
      pnl_24h_bps: null,
    },
  ]);
  commands.getAssetChart.mockResolvedValue({
    asset: "AAA",
    start: "2026-11-18T00:00:00.000000Z",
    end: "2026-11-21T00:00:00.000000Z",
    points: [
      { at: "2026-11-18T00:00:00.000000Z", close: "100" },
      { at: "2026-11-19T00:00:00.000000Z", close: "110" },
    ],
    trades: [],
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("NewsPage filters, empty state, and scroll edges", () => {
  it("filters by source and search query together and resets filters from no-match state", async () => {
    const user = userEvent.setup();
    commands.getNews.mockResolvedValue({
      articles: [
        makeArticle(1, "Alpha", "Bitcoin breaks out", "Spot demand rises"),
        makeArticle(2, "Beta", "Ethereum upgrade", "Rollup fees drop"),
        makeArticle(3, "Alpha", "Solana throughput", "Validator update"),
      ],
      failed_sources: [],
    });
    renderAppAt("/news");

    const list = await screen.findByRole("list", {}, slow);
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);

    const sourceGroup = screen.getByRole("group", { name: "Filter by source" });
    await user.click(
      within(sourceGroup).getByRole("button", { name: "Alpha" }),
    );
    expect(
      within(screen.getByRole("list")).getAllByRole("listitem"),
    ).toHaveLength(2);

    const searchInput = screen.getByRole("searchbox", { name: "Search news" });
    await user.type(searchInput, "validator");
    expect(
      within(screen.getByRole("list")).getAllByRole("listitem"),
    ).toHaveLength(1);
    expect(screen.getByText("Solana throughput")).toBeInTheDocument();

    await user.clear(searchInput);
    await user.type(searchInput, "nonexistent");
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.getByText("No stories match.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Reset filter" }));
    expect(
      within(screen.getByRole("list")).getAllByRole("listitem"),
    ).toHaveLength(3);
  });

  it("shows empty state and retries when articles list is empty", async () => {
    const user = userEvent.setup();
    commands.getNews.mockResolvedValue({
      articles: [],
      failed_sources: [],
    });
    renderAppAt("/news");

    expect(
      await screen.findByText("No news yet.", {}, slow),
    ).toBeInTheDocument();
    expect(screen.queryByRole("searchbox")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(commands.getNews).toHaveBeenCalledTimes(2);
  });

  it("updates previous/next aria-disabled across scroll edges and resets them when filtered list becomes empty", async () => {
    const user = userEvent.setup();
    commands.getNews.mockResolvedValue({
      articles: [
        makeArticle(1, "Alpha", "Article One"),
        makeArticle(2, "Beta", "Article Two"),
      ],
      failed_sources: [],
    });
    renderAppAt("/news");

    const list = await screen.findByRole("list", {}, slow);
    const previousButton = screen.getByRole("button", {
      name: "Previous stories",
    });
    const nextButton = screen.getByRole("button", { name: "Next stories" });

    Object.defineProperty(list, "clientWidth", {
      configurable: true,
      value: 400,
    });
    Object.defineProperty(list, "scrollWidth", {
      configurable: true,
      value: 1200,
    });
    Object.defineProperty(list, "scrollLeft", {
      configurable: true,
      writable: true,
      value: 200,
    });

    fireEvent.scroll(list);
    expect(previousButton).toHaveAttribute("aria-disabled", "false");
    expect(nextButton).toHaveAttribute("aria-disabled", "false");

    list.scrollLeft = 800;
    fireEvent.scroll(list);
    expect(previousButton).toHaveAttribute("aria-disabled", "false");
    expect(nextButton).toHaveAttribute("aria-disabled", "true");

    list.scrollLeft = 200;
    fireEvent.scroll(list);
    expect(previousButton).toHaveAttribute("aria-disabled", "false");
    expect(nextButton).toHaveAttribute("aria-disabled", "false");

    const searchInput = screen.getByRole("searchbox", { name: "Search news" });
    await user.type(searchInput, "zzzzz-no-match");

    expect(screen.queryByRole("list")).toBeNull();
    expect(previousButton).toHaveAttribute("aria-disabled", "true");
    expect(nextButton).toHaveAttribute("aria-disabled", "true");
  });
});

describe("AssetRolodex and AssetDetailPage", () => {
  it("handles a single asset with no deck arrows, back edges, or upcoming chips", async () => {
    commands.getValuation.mockResolvedValue({
      ...marketValuation,
      holdings: [
        holding({
          asset: "AAA",
          quantity: "1.5",
          price: "10",
          value: "15",
          weight: "1",
        }),
      ],
    });
    renderAppAt("/assets/AAA");

    const picker = await screen.findByRole(
      "combobox",
      { name: "Choose asset" },
      slow,
    );
    expect(within(picker).getAllByRole("option")).toHaveLength(1);
    expect(
      screen.queryByRole("navigation", { name: "Switch asset" }),
    ).toBeNull();
    expect(document.querySelectorAll(".asset-edge")).toHaveLength(0);
    expect(document.querySelectorAll(".asset-chip")).toHaveLength(0);
  });

  it("renders one back edge, one chip, and wraps arrows with two assets", async () => {
    const user = userEvent.setup();
    commands.getValuation.mockResolvedValue({
      ...marketValuation,
      holdings: [
        holding({
          asset: "BBB",
          quantity: "2",
          price: "20",
          value: "40",
          weight: "0.5",
        }),
        holding({
          asset: "AAA",
          quantity: "1",
          price: "40",
          value: "40",
          weight: "0.5",
        }),
      ],
    });
    const router = renderAppAt("/assets/AAA");

    const deckNav = await screen.findByRole(
      "navigation",
      { name: "Switch asset" },
      slow,
    );
    expect(deckNav).toHaveTextContent("1 / 2");
    expect(document.querySelectorAll(".asset-edge")).toHaveLength(1);
    expect(document.querySelectorAll(".asset-chip")).toHaveLength(1);

    await user.click(
      within(deckNav).getByRole("link", { name: "Next asset: BBB" }),
    );
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/assets/BBB");
    });
    expect(
      screen.getByRole("navigation", { name: "Switch asset" }),
    ).toHaveTextContent("2 / 2");

    await user.click(screen.getByRole("link", { name: "Previous asset: AAA" }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/assets/AAA");
    });
  });

  it("includes an unheld asset in alphabetical deck order and navigates via picker and chip", async () => {
    const user = userEvent.setup();
    const router = renderAppAt("/assets/ZZZ");

    const position = await screen.findByRole(
      "article",
      { name: "Position" },
      slow,
    );
    expect(
      await within(position).findByText(
        "You do not hold this asset right now.",
        {},
        slow,
      ),
    ).toBeInTheDocument();

    const picker = screen.getByRole("combobox", { name: "Choose asset" });
    expect(
      within(picker)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["AAA", "BBB", "CCC", "ZZZ"]);
    expect(
      screen.getByRole("navigation", { name: "Switch asset" }),
    ).toHaveTextContent("4 / 4");

    await user.selectOptions(picker, "BBB");
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/assets/BBB");
    });

    const chip = document.querySelector<HTMLAnchorElement>(".asset-chip");
    if (chip === null) {
      throw new Error("asset chip is missing");
    }
    expect(chip).not.toBeNull();
    expect(chip).toHaveTextContent("CCC");
    await user.click(chip);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/assets/CCC");
    });
  });

  it("activates IntersectionObserver sticky fallback when CSS scroll-state is unsupported", async () => {
    let observerCallback: IntersectionObserverCallback = () => undefined;
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: IntersectionObserverCallback) {
          observerCallback = callback;
        }
        observe = vi.fn();
        disconnect = vi.fn();
      },
    );
    renderAppAt("/assets/AAA");

    await screen.findByRole("combobox", { name: "Choose asset" }, slow);
    const sticky = document.querySelector<HTMLElement>(".asset-rolodex-sticky");
    if (sticky === null) {
      throw new Error("sticky header is missing");
    }
    expect(sticky).not.toHaveAttribute("data-stuck");

    act(() => {
      observerCallback(
        [{ isIntersecting: false } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    });
    expect(sticky).toHaveAttribute("data-stuck");

    act(() => {
      observerCallback(
        [{ isIntersecting: true } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    });
    expect(sticky).not.toHaveAttribute("data-stuck");
  });

  it("shows skeletons while loading and isolates valuation, summary, and chart errors", async () => {
    const pendingValuation = deferred<typeof marketValuation>();
    const pendingChart =
      deferred<Awaited<ReturnType<typeof commands.getAssetChart>>>();
    commands.getValuation.mockReturnValue(pendingValuation.promise);
    commands.getAssetChart.mockReturnValue(pendingChart.promise);

    renderAppAt("/assets/AAA");
    const position = await screen.findByRole(
      "article",
      { name: "Position" },
      slow,
    );
    expect(position).toHaveAttribute("aria-busy", "true");
    cleanup();

    commands.getValuation.mockRejectedValue({
      kind: "internal",
      message: "valuation failed",
    });
    commands.getAssetChart.mockRejectedValue({
      kind: "price_source",
      message: "source down",
    });
    renderAppAt("/assets/AAA");

    const alerts = await screen.findAllByRole("alert", {}, slow);
    expect(alerts.map((alert) => alert.textContent)).toEqual(
      expect.arrayContaining([
        "An internal error occurred.",
        "The price source could not be reached or returned invalid data.",
      ]),
    );
  });

  it("surfaces a get_summary error in PositionCard when valuation has no holding for the asset", async () => {
    commands.getValuation.mockResolvedValue({
      ...marketValuation,
      holdings: [],
    });
    commands.getSummary.mockRejectedValue({
      kind: "internal",
      message: "summary failed",
    });
    renderAppAt("/assets/AAA");

    const position = await screen.findByRole(
      "article",
      { name: "Position" },
      slow,
    );
    expect(
      await within(position).findByRole("alert", {}, slow),
    ).toHaveTextContent("An internal error occurred.");
  });

  it("surfaces a get_summary error in PositionCard even when valuation has a holding", async () => {
    commands.getSummary.mockRejectedValue({
      kind: "internal",
      message: "summary failed",
    });
    renderAppAt("/assets/AAA");

    const position = await screen.findByRole(
      "article",
      { name: "Position" },
      slow,
    );
    expect(
      await within(position).findByRole("alert", {}, slow),
    ).toHaveTextContent("An internal error occurred.");
    expect(position).toHaveTextContent("1.5");
  });
});
