import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import i18next from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setAmountsHidden } from "@/app/privacy";
import { createQueryClient } from "@/app/router";
import { HoldingsTable } from "@/components/HoldingsTable";
import { targetWeights } from "@/features/summary/allocation";
import { AllocationDonut } from "@/features/summary/AllocationDonut";
import { DataQualityCard } from "@/features/summary/DataQualityCard";
import { IntegrityCard } from "@/features/summary/IntegrityCard";
import { OverviewKpis } from "@/features/summary/OverviewKpis";
import { PerformanceSection } from "@/features/summary/PerformanceSection";
import { compoundReturns } from "@/features/summary/returns";
import { Sparkline } from "@/features/summary/Sparkline";
import type {
  EventDto,
  PerformanceOverviewDto,
} from "@/features/summary/types";
import { compareDecimal } from "@/lib/decimal";
import { commands } from "./commands";
import "./dialog";
import { holding, marketSummary, marketValuation } from "./market-fixtures";
import { renderInRouterContext, renderWithRouter } from "./render";

vi.mock("@/bindings", () => import("./commands"));

function stubMotion(reducedMotion: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches:
        (!reducedMotion &&
          query === "(prefers-reduced-motion: no-preference)") ||
        (reducedMotion && query === "(prefers-reduced-motion: reduce)"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

const performanceFixture: PerformanceOverviewDto = {
  as_of: "2026-11-26T03:00:00Z",
  benchmark_asset: "BTC",
  value_now: "117628.82",
  held_at_cost: [],
  periods: [
    {
      period: "month",
      start: "2026-11-01T00:00:00Z",
      starts_at_inception: false,
      start_value: "105000",
      time_weighted_return: "0.12",
      benchmark_return: "0.08",
      excess_return: "0.04",
      change_usd: "12000",
      change_ratio: "0.12",
      net_flow_usd: "0",
      partial: false,
      held_at_cost: [],
      carried_prices: [],
    },
    {
      period: "week",
      start: "2026-11-20T00:00:00Z",
      starts_at_inception: false,
      start_value: "112000",
      time_weighted_return: "0.05",
      benchmark_return: "0.03",
      excess_return: "0.02",
      change_usd: "5000",
      change_ratio: "0.05",
      net_flow_usd: "0",
      partial: false,
      held_at_cost: [],
      carried_prices: [],
    },
    {
      period: "day",
      start: "2026-11-25T00:00:00Z",
      starts_at_inception: false,
      start_value: "116500",
      time_weighted_return: "0.01",
      benchmark_return: "0.005",
      excess_return: "0.005",
      change_usd: "1100",
      change_ratio: "0.01",
      net_flow_usd: "0",
      partial: false,
      held_at_cost: [],
      carried_prices: [],
    },
  ],
  daily: [
    { day: "2026-11-21", value: "100000", daily_return: "0.1", partial: false },
    {
      day: "2026-11-22",
      value: "110000",
      daily_return: "-0.05",
      partial: false,
    },
    { day: "2026-11-23", value: "104500", daily_return: "0.02", partial: true },
  ],
};

function makeEvent(seq: number): EventDto {
  return {
    seq,
    event_id: null,
    event_type: "BUY",
    occurred_at: `2026-11-2${String(seq)}T10:00:00Z`,
    recorded_at: `2026-11-2${String(seq)}T10:00:01Z`,
    asset: "AAA",
    quantity: "1",
    price_usd: "100",
    amount_usd: "100",
    fee_usd: "0",
    source: null,
    note: null,
    reverses_seq: null,
    reversed_by: null,
    leaf_hash: String(seq).padStart(2, "0").repeat(32),
    chain_hash: String(seq + 10)
      .padStart(2, "0")
      .repeat(32),
    to_asset: null,
    to_quantity: null,
    hash_version: 1,
  };
}

beforeEach(async () => {
  vi.clearAllMocks();
  localStorage.clear();
  setAmountsHidden(false);
  stubMotion(true);
  await i18next.changeLanguage("en");
});

afterEach(() => {
  setAmountsHidden(false);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("compareDecimal", () => {
  it("handles signs, zeroes, long fractions, and precision beyond Number.MAX_SAFE_INTEGER", () => {
    expect(compareDecimal("0", "-0")).toBe(0);
    expect(compareDecimal("0.000", "-0.00")).toBe(0);
    expect(compareDecimal(" -1.50 ", "-1.5")).toBe(0);
    expect(Object.is(compareDecimal("-1.5", "-1.50"), -0)).toBe(false);

    expect(compareDecimal("-10", "-2")).toBe(-1);
    expect(compareDecimal("-2", "-10")).toBe(1);
    expect(compareDecimal("-0.0001", "0.0001")).toBe(-1);
    expect(compareDecimal("1.2", "1.12")).toBe(1);
    expect(compareDecimal("0.000000000000000001", "0.000000000000000002")).toBe(
      -1,
    );
    expect(
      compareDecimal("9007199254740993123456789", "9007199254740993123456788"),
    ).toBe(1);
  });
});

describe("HoldingsTable sorting", () => {
  const sortableValuation = {
    ...marketValuation,
    holdings: [
      holding({
        asset: "BBB",
        quantity: "2",
        cost: "3141.59",
        price: "100",
        value: "200",
        unrealized_pnl: "50",
        weight: "0.2",
      }),
      holding({
        asset: "AAA",
        quantity: "1",
        cost: "10",
        price: "500",
        value: "500",
        unrealized_pnl: "-20",
        weight: "0.5",
      }),
      holding({
        asset: "CCC",
        quantity: "10",
        cost: "40",
        price: null,
        value: null,
        unrealized_pnl: null,
        weight: null,
      }),
    ],
  };

  function rowAssets() {
    const region = screen.getByRole("region", { name: "Holdings" });
    return within(region)
      .getAllByRole("row")
      .slice(1)
      .map((row) => within(row).getByRole("rowheader").textContent);
  }

  it("cycles sort direction, keeps nulls last in both directions, and updates aria-sort", async () => {
    const user = userEvent.setup();
    renderWithRouter(
      <HoldingsTable
        valuation={sortableValuation}
        positions={marketSummary.positions}
      />,
    );
    await screen.findByRole("region", { name: "Holdings" });
    expect(rowAssets()).toEqual(["BBB", "AAA", "CCC"]);

    const priceButton = screen.getByRole("button", { name: "Price" });
    const priceHeader = priceButton.closest("th") as HTMLElement;
    expect(priceHeader).not.toHaveAttribute("aria-sort");

    await user.click(priceButton);
    expect(priceHeader).toHaveAttribute("aria-sort", "descending");
    expect(rowAssets()).toEqual(["AAA", "BBB", "CCC"]);

    await user.click(priceButton);
    expect(priceHeader).toHaveAttribute("aria-sort", "ascending");
    expect(rowAssets()).toEqual(["BBB", "AAA", "CCC"]);

    await user.click(priceButton);
    expect(priceHeader).not.toHaveAttribute("aria-sort");
    expect(rowAssets()).toEqual(["BBB", "AAA", "CCC"]);

    const assetButton = screen.getByRole("button", { name: "Asset" });
    const assetHeader = assetButton.closest("th") as HTMLElement;
    await user.click(assetButton);
    expect(assetHeader).toHaveAttribute("aria-sort", "ascending");
    expect(rowAssets()).toEqual(["AAA", "BBB", "CCC"]);

    await user.click(assetButton);
    expect(assetHeader).toHaveAttribute("aria-sort", "descending");
    expect(rowAssets()).toEqual(["CCC", "BBB", "AAA"]);

    await user.click(assetButton);
    expect(assetHeader).not.toHaveAttribute("aria-sort");
    expect(rowAssets()).toEqual(["BBB", "AAA", "CCC"]);
  });

  it("disables Value and Unrealized PnL sort and resets active amount sort when amounts are hidden", async () => {
    const user = userEvent.setup();
    renderWithRouter(
      <HoldingsTable
        valuation={sortableValuation}
        positions={marketSummary.positions}
      />,
    );
    await screen.findByRole("region", { name: "Holdings" });

    const valueButton = screen.getByRole("button", { name: "Value" });
    const unrealizedButton = screen.getByRole("button", {
      name: "Unrealized PnL",
    });
    await user.click(valueButton);
    expect(rowAssets()).toEqual(["AAA", "BBB", "CCC"]);

    act(() => {
      setAmountsHidden(true);
    });

    expect(valueButton).toBeDisabled();
    expect(unrealizedButton).toBeDisabled();
    expect(valueButton.closest("th")).not.toHaveAttribute("aria-sort");
    expect(rowAssets()).toEqual(["BBB", "AAA", "CCC"]);
  });

  it("matches empty-state colSpan to the rendered column count", () => {
    const emptyValuation = { ...sortableValuation, holdings: [] };
    const { rerender } = renderInRouterContext(
      <HoldingsTable valuation={emptyValuation} positions={[]} />,
    );
    expect(
      screen.getByText("No open positions yet.").closest("td"),
    ).toHaveAttribute("colspan", "7");

    rerender(
      <HoldingsTable
        valuation={emptyValuation}
        positions={[]}
        weekChanges={new Map()}
      />,
    );
    expect(
      screen.getByText("No open positions yet.").closest("td"),
    ).toHaveAttribute("colspan", "8");
  });
});

describe("compoundReturns and PerformanceSection", () => {
  it("treats null returns as zero and compounds ratios accurately", () => {
    expect(compoundReturns([])).toEqual([]);
    const result = compoundReturns(["0.1", null, "-0.05"]);
    expect(result[0]).toBeCloseTo(0.1, 10);
    expect(result[1]).toBeCloseTo(0.1, 10);
    expect(result[2]).toBeCloseTo(1.1 * 0.95 - 1, 10);
  });

  it("persists chart mode and falls back to daily on invalid localStorage value", async () => {
    localStorage.setItem("overview-performance-mode", "invalid-mode");
    const user = userEvent.setup();
    render(<PerformanceSection overview={performanceFixture} />);

    expect(screen.getByRole("radio", { name: "Daily bars" })).toBeChecked();

    await user.click(screen.getByRole("radio", { name: "Cumulative" }));
    expect(screen.getByRole("radio", { name: "Cumulative" })).toBeChecked();
    expect(localStorage.getItem("overview-performance-mode")).toBe(
      "cumulative",
    );

    await user.click(screen.getByRole("radio", { name: "Daily bars" }));
    expect(localStorage.getItem("overview-performance-mode")).toBeNull();
  });

  it("persists period selection when switching period options", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <PerformanceSection overview={performanceFixture} />,
    );
    const chartWrapper = container.querySelector(".recharts-wrapper");
    expect(chartWrapper).not.toBeNull();

    await user.click(screen.getByRole("radio", { name: "7D" }));
    expect(screen.getByRole("radio", { name: "7D" })).toBeChecked();
    expect(localStorage.getItem("overview-period")).toBe("week");
  });
});

describe("countUp, OverviewKpis, and Sparkline", () => {
  it("skips count-up when reduced motion is preferred and hides sparkline with fewer than 2 points", () => {
    const requestFrame = vi.fn(() => 1);
    vi.stubGlobal("requestAnimationFrame", requestFrame);
    stubMotion(true);

    renderWithRouter(
      <OverviewKpis
        valuation={marketValuation}
        performance={{
          ...performanceFixture,
          daily: [performanceFixture.daily[0]],
        }}
      />,
    );

    expect(requestFrame).not.toHaveBeenCalled();
    expect(document.querySelector(".overview-sparkline")).toBeNull();
  });

  it("does not run count-up animation frames while amounts are hidden", async () => {
    vi.resetModules();
    localStorage.setItem("hide-amounts", "true");
    const requestFrame = vi.fn(() => 1);
    const cancelFrame = vi.fn();
    vi.stubGlobal("requestAnimationFrame", requestFrame);
    vi.stubGlobal("cancelAnimationFrame", cancelFrame);
    stubMotion(false);

    const { OverviewKpis: FreshKpis } =
      await import("@/features/summary/OverviewKpis");
    renderInRouterContext(
      <FreshKpis
        valuation={marketValuation}
        performance={performanceFixture}
      />,
    );

    expect(requestFrame).not.toHaveBeenCalled();
  });

  it("runs count-up once per session and does not re-trigger on valuation updates", async () => {
    vi.resetModules();
    const frames: FrameRequestCallback[] = [];
    const requestFrame = vi.fn((callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    });
    vi.stubGlobal("requestAnimationFrame", requestFrame);
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    stubMotion(false);

    const { OverviewKpis: FreshKpis } =
      await import("@/features/summary/OverviewKpis");
    const { rerender, unmount } = renderInRouterContext(
      <FreshKpis
        valuation={marketValuation}
        performance={performanceFixture}
      />,
    );

    expect(requestFrame).toHaveBeenCalledTimes(1);
    act(() => {
      frames.at(-1)?.(performance.now() + 600);
    });
    const callsAfterFirst = requestFrame.mock.calls.length;

    rerender(
      <FreshKpis
        valuation={{ ...marketValuation, priced_value: "118000.00" }}
        performance={{ ...performanceFixture, value_now: "118000.00" }}
      />,
    );
    expect(requestFrame).toHaveBeenCalledTimes(callsAfterFirst);

    unmount();
    renderInRouterContext(
      <FreshKpis
        valuation={marketValuation}
        performance={performanceFixture}
      />,
    );
    expect(requestFrame).toHaveBeenCalledTimes(callsAfterFirst);
  });

  it("renders a neutral dashed line with no value data in Sparkline when hidden", () => {
    const { container, rerender } = render(
      <Sparkline
        daily={performanceFixture.daily}
        hidden={true}
        label="since range start"
      />,
    );
    expect(container.querySelector("line")).not.toBeNull();
    expect(container.querySelector("polyline")).toBeNull();

    rerender(
      <Sparkline
        daily={performanceFixture.daily}
        hidden={false}
        label="since range start"
      />,
    );
    const svg = container.querySelector("svg");
    if (svg === null) {
      throw new Error("sparkline svg is missing");
    }
    expect(container.querySelector("polyline")).not.toBeNull();
    vi.spyOn(svg, "getBoundingClientRect").mockReturnValue(
      DOMRect.fromRect({ x: 0, y: 0, width: 160, height: 28 }),
    );
    fireEvent.pointerMove(svg, { clientX: 160 });
    expect(container.textContent).toContain("since range start");
    fireEvent.pointerLeave(svg);
    expect(container.textContent).not.toContain("since range start");
  });
});

describe("targetWeights and AllocationDonut", () => {
  it("adds unallocated remainder when target sum is below 100% and groups by category", () => {
    const byAsset = targetWeights(
      { AAA: "0.25", BBB: "0.5" },
      marketValuation,
      false,
    );
    expect(byAsset).toEqual([
      { key: "AAA", basisPoints: 2500 },
      { key: "BBB", basisPoints: 5000 },
      { key: "unallocated", basisPoints: 2500 },
    ]);

    const byCategory = targetWeights(
      { AAA: "0.25", BBB: "0.45", USDT: "0.2", NEWCOIN: "0.1" },
      marketValuation,
      true,
    );
    expect(byCategory).toEqual([
      { key: "meme", basisPoints: 2500 },
      { key: "layer1", basisPoints: 4500 },
      { key: "stablecoin", basisPoints: 2000 },
      { key: "other", basisPoints: 1000 },
      { key: "unallocated", basisPoints: 0 },
    ]);
  });

  it("renders unallocated slice in preview mode and updates center readout on legend focus without React key spread errors", () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    render(
      <AllocationDonut
        valuation={marketValuation}
        target={{ AAA: "0.3", BBB: "0.4" }}
      />,
    );
    expect(screen.getByText("100%")).toBeInTheDocument();
    const unallocatedButton = screen.getByRole("button", {
      name: "Not allocated",
    });
    expect(unallocatedButton).toBeInTheDocument();

    fireEvent.focus(unallocatedButton);
    expect(screen.getAllByText("Not allocated")).toHaveLength(2);
    fireEvent.blur(unallocatedButton);
    expect(screen.getByText("100%")).toBeInTheDocument();
    expect(
      consoleError.mock.calls.some((args) =>
        String(args[0]).includes('containing a "key" prop'),
      ),
    ).toBe(false);
  });
});

describe("DataQualityCard", () => {
  it("animates the 100% checkmark even without IntersectionObserver and replays on click", async () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    commands.getPriceCoverage.mockResolvedValue([
      {
        asset: "AAA",
        held: true,
        targeted: true,
        is_benchmark: false,
        source: "binance",
        coin_id: null,
        stored_close: "100",
        stored_close_hour: "2026-11-26T03:00:00Z",
        first_close_day: "2026-11-01",
        last_close_day: "2026-11-26",
        missing_days: 0,
        status: "ok",
      },
    ]);
    const queryClient = createQueryClient();
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={queryClient}>
        <DataQualityCard onFixed={vi.fn()} />
      </QueryClientProvider>,
    );

    const replayButton = await screen.findByRole("button", {
      name: "Replay the complete status animation",
    });
    const wrapper = replayButton.closest<HTMLElement>(".dq-complete");
    if (wrapper === null) {
      throw new Error("complete wrapper is missing");
    }
    expect(wrapper).toHaveClass("dq-animated");

    await user.click(replayButton);
    expect(wrapper).toHaveClass("dq-animated");
  });

  it("shows progress bar and percentage when coverage is partial", async () => {
    commands.getPriceCoverage.mockResolvedValue([
      {
        asset: "AAA",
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
      },
      {
        asset: "CCC",
        held: true,
        targeted: false,
        is_benchmark: false,
        source: "coingecko",
        coin_id: null,
        stored_close: null,
        stored_close_hour: null,
        first_close_day: null,
        last_close_day: null,
        missing_days: 3,
        status: "gaps",
      },
    ]);
    const queryClient = createQueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <DataQualityCard onFixed={vi.fn()} />
      </QueryClientProvider>,
    );

    const bar = await screen.findByRole("progressbar", {
      name: "Assets with complete prices",
    });
    expect(bar).toHaveAttribute("value", "1");
    expect(bar).toHaveAttribute("max", "2");
    expect(screen.getByText("50.0%")).toBeInTheDocument();
  });
});

describe("IntegrityCard chain strip", () => {
  it("renders no chain strip when recentEvents is empty", async () => {
    renderWithRouter(
      <IntegrityCard
        summary={marketSummary}
        recentEvents={[]}
        verificationError={null}
        verifying={false}
        onVerify={vi.fn()}
      />,
    );

    await screen.findByRole("heading", { name: "Ledger integrity" });
    expect(
      screen.queryByRole("list", { name: "Latest events in the chain" }),
    ).toBeNull();
  });

  it("sorts recent events ascending, updates inspector on block click, marks tampered block, and runs wave after ok re-verify", async () => {
    const user = userEvent.setup();
    const events = [makeEvent(5), makeEvent(3), makeEvent(4)];
    const onVerify = vi.fn();
    const { rerender } = renderInRouterContext(
      <IntegrityCard
        summary={marketSummary}
        recentEvents={events}
        verification={{
          status: "tampered",
          head_seq: 5,
          head_chain_hash: marketSummary.head_chain_hash,
          checked_at: "2026-11-26T03:00:00Z",
          tampered_seq: 4,
          reason: "mismatch",
        }}
        verificationError={null}
        verifying={false}
        onVerify={onVerify}
      />,
    );

    const strip = screen.getByRole("list", {
      name: "Latest events in the chain",
    });
    const blocks = within(strip).getAllByRole("button");
    expect(blocks.map((button) => button.textContent)).toEqual([
      expect.stringContaining("#3"),
      expect.stringContaining("#4"),
      expect.stringContaining("#5"),
    ]);
    expect(blocks[1]).toHaveAttribute("data-tampered");
    expect(blocks[2]).toHaveAttribute("aria-pressed", "true");

    await user.click(blocks[0]);
    expect(blocks[0]).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.getByRole("link", { name: "Open event detail" }),
    ).toHaveAttribute("href", "/events/3");

    await user.click(screen.getByRole("button", { name: "Verify again" }));
    expect(onVerify).toHaveBeenCalledOnce();

    rerender(
      <IntegrityCard
        summary={marketSummary}
        recentEvents={events}
        verification={undefined}
        verificationError={null}
        verifying={true}
        onVerify={onVerify}
      />,
    );
    rerender(
      <IntegrityCard
        summary={marketSummary}
        recentEvents={events}
        verification={{
          status: "ok",
          head_seq: 5,
          head_chain_hash: marketSummary.head_chain_hash,
          checked_at: "2026-11-26T03:01:00Z",
          tampered_seq: null,
          reason: null,
        }}
        verificationError={null}
        verifying={false}
        onVerify={onVerify}
      />,
    );

    await waitFor(() => {
      const updated = within(
        screen.getByRole("list", { name: "Latest events in the chain" }),
      ).getAllByRole("button");
      expect(updated[0]).toHaveAttribute("data-wave");
    });
  });
});
