import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearAll } from "@/app/notifications";
import { createQueryClient } from "@/app/router";
import { DataQualityCard } from "@/features/summary/DataQualityCard";
import { resetMarketRefreshState } from "@/features/summary/useMarketRefresh";
import type {
  AssetCoverageDto,
  PerformanceOverviewDto,
} from "@/features/summary/types";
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
vi.mock("recharts", () => ({
  Area: () => null,
  Bar: () => null,
  CartesianGrid: () => null,
  Cell: () => null,
  ComposedChart: () => null,
  Pie: () => null,
  PieChart: () => null,
  ReferenceArea: () => null,
  ReferenceLine: () => null,
  Tooltip: () => null,
  XAxis: () => null,
  YAxis: () => null,
}));

function readDialogMethod<K extends "showModal" | "close">(
  name: K,
): HTMLDialogElement[K] {
  const descriptor = Object.getOwnPropertyDescriptor(
    HTMLDialogElement.prototype,
    name,
  );
  return descriptor?.value as HTMLDialogElement[K];
}

const slow = { timeout: 10_000 };

function coverageRow(
  overrides: Partial<AssetCoverageDto> & { asset: string },
): AssetCoverageDto {
  return {
    held: true,
    targeted: false,
    is_benchmark: false,
    source: "binance",
    coin_id: null,
    stored_close: "100",
    stored_close_hour: "2026-11-26T03:00:00Z",
    first_close_day: "2026-11-01",
    last_close_day: "2026-11-26",
    missing_days: 0,
    status: "ok",
    ...overrides,
  };
}

const performanceWithCauses: PerformanceOverviewDto = {
  as_of: "2026-11-26T03:00:00Z",
  benchmark_asset: "BTC",
  value_now: "117628.82",
  held_at_cost: ["CCC"],
  periods: [
    {
      period: "month",
      start: "2026-11-01T00:00:00Z",
      starts_at_inception: false,
      start_value: "110000",
      change_usd: "7628.82",
      change_ratio: "0.07",
      net_flow_usd: "0",
      time_weighted_return: "0.07",
      benchmark_return: "0.04",
      excess_return: "0.03",
      partial: true,
      held_at_cost: ["CCC"],
      carried_prices: [{ asset: "BBB", close_day: "2026-11-25", age_days: 1 }],
    },
  ],
  daily: [
    {
      day: "2026-11-24",
      value: "115000",
      daily_return: "0.02",
      partial: true,
      partial_causes: [
        {
          asset: "CCC",
          reason: "held_at_cost",
          close_day: null,
          age_days: null,
        },
        {
          asset: "OLD",
          reason: "held_at_cost",
          close_day: null,
          age_days: null,
        },
      ],
    },
    {
      day: "2026-11-26",
      value: "117628.82",
      daily_return: "0.01",
      partial: true,
      partial_causes: [
        {
          asset: "BBB",
          reason: "carried_price",
          close_day: "2026-11-25",
          age_days: 1,
        },
      ],
    },
  ],
};

function stubScrollIntoView() {
  const spy = vi.fn();
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    writable: true,
    value: spy,
  });
  return spy;
}

beforeEach(async () => {
  vi.resetAllMocks();
  localStorage.clear();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  await i18next.changeLanguage("en");
  clearAll();
  resetMarketRefreshState();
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
  commands.getAssetMarketStats.mockResolvedValue([]);
  commands.getRebalancePlan.mockResolvedValue({
    priced_value: "1000",
    cash_after: "10",
    cash_short: false,
    unpriced_assets: [],
    legs: [],
  });
  commands.getPerformanceOverview.mockResolvedValue(performanceWithCauses);
  commands.getPriceCoverage.mockResolvedValue([
    coverageRow({ asset: "BBB", status: "ok" }),
    coverageRow({
      asset: "CCC",
      source: "coingecko",
      stored_close: null,
      stored_close_hour: null,
      missing_days: 4,
      status: "no_prices",
    }),
  ]);
});

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function renderSummaryAndFindFix(asset: string) {
  renderAppAt("/summary");
  return screen.findByRole("button", { name: `Fix ${asset}` }, slow);
}

describe("partial-day Fix button end-to-end flow", () => {
  it("scrolls, focuses, and opens CoinIdDialog for an asset with a coverage problem", async () => {
    const scrollSpy = stubScrollIntoView();
    const user = userEvent.setup();
    const fixButton = await renderSummaryAndFindFix("CCC");

    const qualityCard = await screen.findByRole("article", {
      name: "Data quality",
    });
    const problemRow = await waitFor(() => {
      const row = qualityCard.querySelector<HTMLLIElement>(
        'li[data-asset="CCC"]',
      );
      if (row === null) {
        throw new Error("CCC row missing");
      }
      return row;
    });
    const rowFixButton = within(problemRow).getByRole("button", {
      name: "Fix",
    });
    const originalShowModal = readDialogMethod("showModal");
    let activeBeforeModal: Element | null = null;
    vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(
      function showModalSpy(this: HTMLDialogElement) {
        activeBeforeModal = document.activeElement;
        originalShowModal.call(this);
      },
    );

    await user.click(fixButton);

    const dialog = await screen.findByRole("dialog", {
      name: "Choose the coin for CCC",
    });
    expect(dialog).toHaveAttribute("open");
    expect(scrollSpy).toHaveBeenCalledWith({ block: "center" });
    expect(activeBeforeModal).toBe(rowFixButton);
    expect(
      within(dialog).getByRole("button", { name: "Cancel" }),
    ).toHaveFocus();
  });

  it("adds an ok-coverage row with the complete note and opens CoinIdDialog", async () => {
    const user = userEvent.setup();
    const fixButton = await renderSummaryAndFindFix("BBB");

    const qualityCard = await screen.findByRole("article", {
      name: "Data quality",
    });
    expect(qualityCard.querySelector('li[data-asset="BBB"]')).toBeNull();

    await user.click(fixButton);

    const dialog = await screen.findByRole("dialog", {
      name: "Choose the coin for BBB",
    });
    expect(dialog).toHaveAttribute("open");
    const row = qualityCard.querySelector<HTMLLIElement>(
      'li[data-asset="BBB"]',
    );
    expect(row).not.toBeNull();
    expect(row).toHaveTextContent("Stored closes are complete right now.");
  });

  it("renders a dedicated untracked row with explanation and opens CoinIdDialog", async () => {
    const user = userEvent.setup();
    const fixButton = await renderSummaryAndFindFix("OLD");

    await user.click(fixButton);

    const dialog = await screen.findByRole("dialog", {
      name: "Choose the coin for OLD",
    });
    expect(dialog).toHaveAttribute("open");
    const qualityCard = screen.getByRole("article", { name: "Data quality" });
    const row = qualityCard.querySelector<HTMLLIElement>(
      'li[data-asset="OLD"]',
    );
    expect(row).not.toBeNull();
    expect(row).toHaveTextContent(
      "Not held or targeted, so it is not in the price coverage list.",
    );
  });

  it("replaces the all-complete checkmark with the list when Fix is clicked", async () => {
    commands.getPriceCoverage.mockResolvedValue([
      coverageRow({ asset: "BBB", status: "ok" }),
    ]);
    const user = userEvent.setup();
    const fixButton = await renderSummaryAndFindFix("BBB");

    const qualityCard = await screen.findByRole("article", {
      name: "Data quality",
    });
    expect(
      await within(qualityCard).findByText(
        "Prices are complete for every held and targeted asset.",
      ),
    ).toBeInTheDocument();

    await user.click(fixButton);

    expect(
      await screen.findByRole("dialog", { name: "Choose the coin for BBB" }),
    ).toHaveAttribute("open");
    expect(
      within(qualityCard).queryByText(
        "Prices are complete for every held and targeted asset.",
      ),
    ).toBeNull();
    expect(qualityCard).toHaveTextContent("100.0%");
    expect(qualityCard).toHaveTextContent(
      "Stored closes are complete right now.",
    );
  });

  it("waits when coverage is still loading and opens CoinIdDialog once resolved", async () => {
    let resolveCoverage: (rows: AssetCoverageDto[]) => void = () => undefined;
    commands.getPriceCoverage.mockReturnValue(
      new Promise((resolve) => {
        resolveCoverage = resolve;
      }),
    );
    const user = userEvent.setup();
    const fixButton = await renderSummaryAndFindFix("CCC");

    await user.click(fixButton);
    expect(
      screen.queryByRole("dialog", { name: "Choose the coin for CCC" }),
    ).toBeNull();

    resolveCoverage([
      coverageRow({ asset: "BBB", status: "ok" }),
      coverageRow({ asset: "CCC", status: "gaps", missing_days: 2 }),
    ]);

    expect(
      await screen.findByRole("dialog", { name: "Choose the coin for CCC" }),
    ).toHaveAttribute("open");
  });

  it("re-triggers cleanly on a second click for the same asset and keeps row focus target mounted after close", async () => {
    const scrollSpy = stubScrollIntoView();
    const user = userEvent.setup();
    const fixButton = await renderSummaryAndFindFix("CCC");

    await user.click(fixButton);
    const dialog = await screen.findByRole("dialog", {
      name: "Choose the coin for CCC",
    });
    expect(dialog).toHaveAttribute("open");
    expect(scrollSpy).toHaveBeenCalledTimes(1);

    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(dialog).not.toHaveAttribute("open");

    const qualityCard = screen.getByRole("article", { name: "Data quality" });
    const row = qualityCard.querySelector<HTMLLIElement>(
      'li[data-asset="CCC"]',
    );
    if (row === null) {
      throw new Error("CCC row missing");
    }
    const rowFixButton = within(row).getByRole("button", {
      name: "Fix",
    });
    expect(rowFixButton.isConnected).toBe(true);

    const originalShowModal = readDialogMethod("showModal");
    let activeBeforeSecondOpen: Element | null = null;
    vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(
      function showModalSecond(this: HTMLDialogElement) {
        activeBeforeSecondOpen = document.activeElement;
        originalShowModal.call(this);
      },
    );

    await user.click(fixButton);
    expect(dialog).toHaveAttribute("open");
    expect(scrollSpy).toHaveBeenCalledTimes(2);
    expect(activeBeforeSecondOpen).toBe(rowFixButton);
  });

  it("restores focus cleanly after CoinIdDialog closes", async () => {
    const user = userEvent.setup();
    const fixButton = await renderSummaryAndFindFix("CCC");

    const qualityCard = await screen.findByRole("article", {
      name: "Data quality",
    });
    const row = await waitFor(() => {
      const candidate = qualityCard.querySelector<HTMLLIElement>(
        'li[data-asset="CCC"]',
      );
      if (candidate === null) {
        throw new Error("CCC row missing");
      }
      return candidate;
    });
    const rowFixButton = within(row).getByRole("button", { name: "Fix" });

    const originalShowModal = readDialogMethod("showModal");
    const originalClose = readDialogMethod("close");
    let previouslyFocused: HTMLElement | null = null;
    vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(
      function showModalWithFocus(this: HTMLDialogElement) {
        previouslyFocused =
          document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
        originalShowModal.call(this);
      },
    );
    vi.spyOn(HTMLDialogElement.prototype, "close").mockImplementation(
      function closeWithFocus(this: HTMLDialogElement, value?: string) {
        originalClose.call(this, value);
        if (previouslyFocused?.isConnected) {
          previouslyFocused.focus();
        }
      },
    );

    await user.click(fixButton);
    const dialog = await screen.findByRole("dialog", {
      name: "Choose the coin for CCC",
    });
    expect(
      within(dialog).getByRole("button", { name: "Cancel" }),
    ).toHaveFocus();

    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(dialog).not.toHaveAttribute("open");
    expect(rowFixButton).toHaveFocus();
  });

  it("does not display NaN% when fixing an untracked asset with no held or targeted assets", async () => {
    commands.getPriceCoverage.mockResolvedValue([]);
    const queryClient = createQueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <DataQualityCard
          onFixed={vi.fn()}
          fixRequest={{ asset: "OLD", sequence: 1 }}
        />
      </QueryClientProvider>,
    );

    const dialog = await screen.findByRole("dialog", {
      name: "Choose the coin for OLD",
    });
    expect(dialog).toHaveAttribute("open");
    const qualityCard = screen.getByRole("article", { name: "Data quality" });
    expect(qualityCard).not.toHaveTextContent("NaN%");
    const progress = within(qualityCard).queryByRole("progressbar");
    if (progress !== null) {
      expect(Number(progress.getAttribute("max"))).toBeGreaterThan(0);
    }
  });

  it("scrolls to the error card and does not unexpectedly open CoinIdDialog on a later refetch after an earlier coverage failure", async () => {
    const scrollSpy = stubScrollIntoView();
    commands.getPriceCoverage
      .mockRejectedValueOnce({ kind: "internal", message: "failed" })
      .mockResolvedValueOnce([
        coverageRow({ asset: "CCC", status: "gaps", missing_days: 2 }),
      ]);
    const queryClient = createQueryClient();
    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <DataQualityCard onFixed={vi.fn()} />
      </QueryClientProvider>,
    );

    const qualityCard = screen.getByRole("article", { name: "Data quality" });
    expect(
      await within(qualityCard).findByText("An internal error occurred."),
    ).toBeInTheDocument();

    rerender(
      <QueryClientProvider client={queryClient}>
        <DataQualityCard
          onFixed={vi.fn()}
          fixRequest={{ asset: "CCC", sequence: 1 }}
        />
      </QueryClientProvider>,
    );
    expect(scrollSpy).toHaveBeenCalledWith({ block: "center" });
    expect(
      screen.queryByRole("dialog", { name: "Choose the coin for CCC" }),
    ).toBeNull();

    await queryClient.refetchQueries({ queryKey: ["price-coverage"] });
    await waitFor(() => {
      expect(qualityCard.querySelector('li[data-asset="CCC"]')).not.toBeNull();
    });
    expect(
      screen.queryByRole("dialog", { name: "Choose the coin for CCC" }),
    ).toBeNull();
  });

  it("scrolls to the error card when a refetch fails after an earlier successful coverage load", async () => {
    const scrollSpy = stubScrollIntoView();
    commands.getPriceCoverage
      .mockResolvedValueOnce([
        coverageRow({ asset: "CCC", status: "gaps", missing_days: 2 }),
      ])
      .mockRejectedValueOnce({ kind: "internal", message: "failed" });
    const queryClient = createQueryClient();
    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <DataQualityCard onFixed={vi.fn()} />
      </QueryClientProvider>,
    );

    const qualityCard = screen.getByRole("article", { name: "Data quality" });
    await waitFor(() => {
      expect(qualityCard.querySelector('li[data-asset="CCC"]')).not.toBeNull();
    });

    await queryClient.refetchQueries({ queryKey: ["price-coverage"] });
    expect(
      await within(qualityCard).findByText("An internal error occurred."),
    ).toBeInTheDocument();
    expect(qualityCard.querySelector('li[data-asset="CCC"]')).toBeNull();

    rerender(
      <QueryClientProvider client={queryClient}>
        <DataQualityCard
          onFixed={vi.fn()}
          fixRequest={{ asset: "CCC", sequence: 1 }}
        />
      </QueryClientProvider>,
    );
    expect(scrollSpy).toHaveBeenCalledWith({ block: "center" });
    expect(
      screen.queryByRole("dialog", { name: "Choose the coin for CCC" }),
    ).toBeNull();
  });
});
