import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearAll } from "@/app/notifications";
import { setAmountsHidden } from "@/app/privacy";
import { topMovers } from "@/features/summary/movers";
import { readStoredPeriod, storePeriod } from "@/features/summary/period";
import type { AssetMarketStatsDto } from "@/features/summary/types";
import { resetMarketRefreshState } from "@/features/summary/useMarketRefresh";
import { commands } from "./commands";
import "./dialog";
import {
  backtest,
  emptyRefresh,
  marketSettings,
  marketSummary,
  marketValuation,
} from "./market-fixtures";
import { renderAppAt } from "./render";

vi.mock("@/bindings", () => import("./commands"));

const slow = { timeout: 10_000 };

function stats(
  asset: string,
  change: string | null,
  held = true,
  pnl: string | null = null,
): AssetMarketStatsDto {
  return {
    asset,
    held,
    targeted: false,
    is_benchmark: false,
    last_price: "1",
    priced_at: "2026-11-26T03:00:00Z",
    change_24h: change,
    change_7d: null,
    change_30d: null,
    pnl_24h_usd: pnl,
    pnl_24h_bps: null,
  };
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
  resetMarketRefreshState();
  setAmountsHidden(false);
  commands.getSummary.mockResolvedValue(marketSummary);
  commands.verifyLedger.mockResolvedValue({
    status: "ok",
    head_seq: 9,
    head_chain_hash: marketSummary.head_chain_hash,
    checked_at: "2026-11-26T03:00:00Z",
    tampered_seq: null,
    reason: null,
  });
  commands.getValuation.mockResolvedValue(marketValuation);
  commands.getMarketSettings.mockResolvedValue(marketSettings);
  commands.refreshMarket.mockResolvedValue(emptyRefresh);
  commands.allocationBacktest.mockResolvedValue(backtest("101.2"));
  commands.getAssetMarketStats.mockResolvedValue([
    stats("AAA", "0.032", true, "12.3"),
    stats("BBB", "-0.015", true, "-4.5"),
  ]);
  commands.getRebalancePlan.mockResolvedValue({
    priced_value: "1000",
    cash_after: "10.5",
    cash_short: true,
    unpriced_assets: [],
    legs: [
      {
        asset: "AAA",
        price: "2",
        priced_at: "2026-11-26T03:00:00Z",
        stale: false,
        current_value: "300",
        current_weight: "0.3",
        target_weight: "0.25",
        target_value: "250",
        value_delta: "-50",
        quantity_delta: "-25",
        skipped: null,
        scaled_to_cash: false,
      },
    ],
  });
  commands.getPriceCoverage.mockResolvedValue([]);
});

afterEach(() => {
  vi.unstubAllGlobals();
  setAmountsHidden(false);
});

describe("overview cards", () => {
  it("hides the 24h PnL amount of top movers with Ctrl+H while the percent stays", async () => {
    renderAppAt("/summary");
    const movers = await screen.findByRole(
      "article",
      { name: "Top movers (24h)" },
      slow,
    );
    await waitFor(() => {
      expect(movers).toHaveTextContent("+$12.30");
    });
    expect(movers).toHaveTextContent("+3.2%");

    fireEvent.keyDown(document, { key: "h", ctrlKey: true });

    await waitFor(() => {
      expect(movers).not.toHaveTextContent("$");
    });
    expect(movers).toHaveTextContent("+3.2%");
    expect(movers).toHaveTextContent("−1.5%");
    expect(within(movers).getAllByText("Amount hidden")).toHaveLength(2);
  });

  it("shows the rebalance legs in a dialog without any execute action", async () => {
    const user = userEvent.setup();
    renderAppAt("/summary");
    const card = await screen.findByRole(
      "article",
      { name: "Rebalance" },
      slow,
    );
    await user.click(
      await within(card).findByRole("button", { name: "View trades" }),
    );
    const dialog = screen.getByRole("dialog", { name: "Rebalance plan" });
    expect(dialog).toHaveTextContent("Sell");
    expect(
      within(dialog)
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual(["Close"]);
  });

  it("shows the three latest headlines and links to the news page", async () => {
    commands.getNews.mockResolvedValue({
      articles: [1, 2, 3, 4].map((index) => ({
        source: "Alpha",
        title: `Headline ${String(index)}`,
        link: `https://news.test/${String(index)}`,
        published_at: "2026-11-26T02:00:00.000000Z",
        summary: null,
      })),
      failed_sources: [],
    });
    renderAppAt("/summary");
    const card = await screen.findByRole(
      "article",
      { name: "Market intelligence" },
      slow,
    );

    const headlines = await within(card).findAllByRole("listitem", {}, slow);
    expect(headlines.map((item) => item.textContent)).toEqual([
      expect.stringContaining("Headline 1"),
      expect.stringContaining("Headline 2"),
      expect.stringContaining("Headline 3"),
    ]);
    expect(
      within(card).getByRole("link", { name: "See all news" }),
    ).toHaveAttribute("href", "/news");
  });
});

describe("overview helpers", () => {
  it("picks three gainers and three losers among held assets by 24h change", () => {
    const { gainers, losers } = topMovers([
      stats("UP1", "0.01"),
      stats("UP2", "0.25"),
      stats("UP3", "0.1"),
      stats("UP4", "0.05"),
      stats("FLAT", "0"),
      stats("DOWN1", "-0.3"),
      stats("DOWN2", "-0.02"),
      stats("DOWN3", "-0.1"),
      stats("DOWN4", "-0.01"),
      stats("NOTHELD", "0.9", false),
      stats("NOPRICE", null),
    ]);
    expect(gainers.map((mover) => mover.asset)).toEqual(["UP2", "UP3", "UP4"]);
    expect(losers.map((mover) => mover.asset)).toEqual([
      "DOWN1",
      "DOWN3",
      "DOWN2",
    ]);
  });

  it("reads and writes the stored period without crashing when storage throws", () => {
    const broken = () => {
      throw new Error("storage blocked");
    };
    vi.stubGlobal("localStorage", {
      getItem: broken,
      setItem: broken,
      removeItem: broken,
    });
    expect(readStoredPeriod()).toBe("month");
    expect(() => {
      storePeriod("year");
    }).not.toThrow();
    expect(() => {
      storePeriod("month");
    }).not.toThrow();
  });
});
