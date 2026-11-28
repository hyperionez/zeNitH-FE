import type { ReactNode } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearAll } from "@/app/notifications";
import { createQueryClient } from "@/app/router";
import { AllocationDonut } from "@/features/summary/AllocationDonut";
import { DriftChart } from "@/features/summary/DriftChart";
import type { MarketRefreshDto, ValuationDto } from "@/features/summary/types";
import {
  nextRefreshAt,
  useMarketRefresh,
} from "@/features/summary/useMarketRefresh";
import { formatScaled, parseScaled } from "@/lib/scaled";
import { commands } from "./commands";
import "./dialog";
import {
  backtest,
  emptyRefresh,
  holding,
  marketSettings,
  marketSummary,
  marketValuation,
} from "./market-fixtures";
import { renderAppAt } from "./render";

vi.mock("@/bindings", () => import("./commands"));

const slow = { timeout: 10_000 };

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
  commands.allocationBacktest.mockImplementation((target) =>
    Promise.resolve(backtest(target.BBB === "0.4" ? "99.1" : "101.2")),
  );
});

afterEach(() => {
  vi.useRealTimers();
});

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });
  document.dispatchEvent(new Event("visibilitychange"));
}

function refreshWith(prices: MarketRefreshDto["prices"]): MarketRefreshDto {
  return { ...emptyRefresh, prices };
}

async function renderSummary() {
  renderAppAt("/summary");
  return screen.findByRole("region", { name: "Holdings" }, slow);
}

describe("scaled decimals", () => {
  it("parses decimal strings into integers without floating point", () => {
    expect(parseScaled("0.4", 3)).toBe(400);
    expect(parseScaled("0.0005", 3)).toBe(1);
    expect(parseScaled("0.00049", 3)).toBe(0);
    expect(parseScaled("1", 3)).toBe(1000);
    expect(parseScaled("40.05", 1)).toBe(401);
    expect(parseScaled("-0.05", 4)).toBe(-500);
    expect(parseScaled("abc", 3)).toBeNull();
    expect(parseScaled("", 3)).toBeNull();
  });

  it("formats integers back to the backend's decimal strings", () => {
    expect(formatScaled(400, 3)).toBe("0.4");
    expect(formatScaled(1000, 3)).toBe("1");
    expect(formatScaled(5, 3)).toBe("0.005");
    expect(formatScaled(0, 3)).toBe("0");
    expect(formatScaled(455, 1)).toBe("45.5");
    expect(formatScaled(-500, 4)).toBe("-0.05");
  });
});

describe("background market refresh", () => {
  function renderRefresh() {
    const queryClient = createQueryClient();
    return renderHook(() => useMarketRefresh(true), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      ),
    });
  }

  it("aims at two minutes past the next full hour", () => {
    expect(nextRefreshAt(Date.parse("2026-11-26T10:30:00Z"))).toBe(
      Date.parse("2026-11-26T11:02:00Z"),
    );
    expect(nextRefreshAt(Date.parse("2026-11-26T10:01:00Z"))).toBe(
      Date.parse("2026-11-26T10:02:00Z"),
    );
    expect(nextRefreshAt(Date.parse("2026-11-26T10:02:00Z"))).toBe(
      Date.parse("2026-11-26T11:02:00Z"),
    );
  });

  it("runs on mount, after the next hour, and pauses while hidden", async () => {
    vi.useFakeTimers({ now: Date.parse("2026-11-26T10:30:00Z") });
    setVisibility("visible");
    const view = renderRefresh();
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(commands.refreshMarket).toHaveBeenCalledTimes(1);

    await act(() => vi.advanceTimersByTimeAsync(31 * 60_000 + 59_000));
    expect(commands.refreshMarket).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(commands.refreshMarket).toHaveBeenCalledTimes(2);

    act(() => {
      setVisibility("hidden");
    });
    await act(() => vi.advanceTimersByTimeAsync(2 * 3_600_000));
    expect(commands.refreshMarket).toHaveBeenCalledTimes(2);

    act(() => {
      setVisibility("visible");
    });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(commands.refreshMarket).toHaveBeenCalledTimes(3);
    expect(view.result.current.report).toEqual(emptyRefresh);

    view.unmount();
    await act(() => vi.advanceTimersByTimeAsync(3 * 3_600_000));
    expect(commands.refreshMarket).toHaveBeenCalledTimes(3);
  });

  it("resumes on the next slot when it comes back before the slot", async () => {
    vi.useFakeTimers({ now: Date.parse("2026-11-26T10:30:00Z") });
    setVisibility("visible");
    renderRefresh();
    await act(() => vi.advanceTimersByTimeAsync(0));
    act(() => {
      setVisibility("hidden");
    });
    await act(() => vi.advanceTimersByTimeAsync(10 * 60_000));
    act(() => {
      setVisibility("visible");
    });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(commands.refreshMarket).toHaveBeenCalledTimes(1);

    await act(() => vi.advanceTimersByTimeAsync(22 * 60_000));
    expect(commands.refreshMarket).toHaveBeenCalledTimes(2);
  });

  it("never runs two refreshes at once", async () => {
    vi.useFakeTimers({ now: Date.parse("2026-11-26T10:30:00Z") });
    setVisibility("visible");
    let finish: (report: MarketRefreshDto) => void = () => undefined;
    commands.refreshMarket.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const view = renderRefresh();
    await act(() => vi.advanceTimersByTimeAsync(0));

    act(() => {
      view.result.current.requestRefresh();
      view.result.current.requestRefresh();
    });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(commands.refreshMarket).toHaveBeenCalledTimes(1);

    await act(async () => {
      finish(emptyRefresh);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(commands.refreshMarket).toHaveBeenCalledTimes(2);
  });
});

describe("market attention", () => {
  it("asks for a coin only for held or targeted assets and stays silent on failures", async () => {
    commands.refreshMarket.mockResolvedValue(
      refreshWith([
        {
          asset: "AAA",
          outcome: {
            status: "needs_coin_id",
            candidates: [
              { id: "aaa-one", symbol: "aaa", name: "Alpha One" },
              { id: "aaa-two", symbol: "aaa", name: "Alpha Two" },
            ],
          },
          gap_days_filled: null,
          gap_days_remaining: null,
        },
        {
          asset: "ZZZ",
          outcome: { status: "needs_coin_id", candidates: [] },
          gap_days_filled: null,
          gap_days_remaining: null,
        },
        {
          asset: "BBB",
          outcome: {
            status: "failed",
            failure: "network",
            http_status: null,
            retryable: true,
          },
          gap_days_filled: null,
          gap_days_remaining: null,
        },
      ]),
    );
    commands.setCoinId.mockResolvedValue(marketSettings);
    const user = userEvent.setup();
    await renderSummary();

    const notice = await screen.findByText(
      "The price for AAA needs a coin choice",
    );
    expect(screen.queryByText(/ZZZ/)).toBeNull();
    expect(screen.queryByText(/network|failed/i)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();

    await user.click(
      screen.getByRole("button", {
        name: "Choose coin",
      }),
    );
    expect(notice.closest("li")).toContainElement(
      screen.getByRole("button", { name: "Choose coin" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "Choose the coin for AAA",
    });
    await user.click(within(dialog).getByRole("radio", { name: /Alpha Two/ }));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(commands.setCoinId).toHaveBeenCalledWith("AAA", "aaa-two");
    });
    await waitFor(() => {
      expect(commands.refreshMarket).toHaveBeenCalledTimes(2);
    });
    expect(dialog).not.toHaveAttribute("open");
  });

  it("asks to confirm a price jump with both closes", async () => {
    const hour = "2026-11-26T03:00:00Z";
    commands.refreshMarket.mockResolvedValue(
      refreshWith([
        {
          asset: "BBB",
          outcome: {
            status: "jump_needs_confirmation",
            hour,
            previous_close: "31415.92",
            candidate_close: "314159.2",
            inserted: 3,
          },
          gap_days_filled: null,
          gap_days_remaining: null,
        },
      ]),
    );
    commands.previewSourceCloses.mockResolvedValue({
      status: "found",
      source: "binance",
      closes: [{ hour, close: "314159.2" }],
    });
    commands.acceptPriceJump.mockResolvedValue({ status: "up_to_date" });
    const user = userEvent.setup();
    await renderSummary();

    await user.click(
      await screen.findByRole("button", { name: "Check" }, slow),
    );
    const dialog = screen.getByRole("dialog", {
      name: "Check the price of BBB",
    });
    expect(dialog).toHaveAccessibleDescription(/only stored after you confirm/);
    expect(dialog).toHaveTextContent("$31,415.92");
    expect(dialog).toHaveTextContent("$314,159.20");
    expect(
      await within(dialog).findByRole("region", {
        name: "Closes from binance",
      }),
    ).toHaveTextContent("$314,159.20");
    expect(commands.previewSourceCloses).toHaveBeenCalledWith(
      "BBB",
      "2026-11-25T21:00:00.000Z",
      hour,
    );

    await user.click(
      within(dialog).getByRole("button", { name: "Accept this price" }),
    );
    await waitFor(() => {
      expect(commands.acceptPriceJump).toHaveBeenCalledWith(
        "BBB",
        hour,
        "314159.2",
      );
    });
    await waitFor(() => {
      expect(
        screen.queryByText("The price of BBB jumped sharply, please check"),
      ).toBeNull();
    });
  });
});

describe("allocation charts", () => {
  const many: ValuationDto = {
    ...marketValuation,
    cash_weight: "0.01",
    holdings: [
      ["A1", "0.2", "layer1"],
      ["A2", "0.15", "layer1"],
      ["A3", "0.14", "defi"],
      ["A4", "0.13", "meme"],
      ["A5", "0.12", "ai"],
      ["A6", "0.11", "gaming"],
      ["A7", "0.06", "rwa"],
      ["A8", "0.05", "other"],
      ["A9", "0.03", null],
    ].map(([asset, weight, category]) =>
      holding({
        asset: String(asset),
        weight,
        value: "1",
        price: "1",
        category,
      }),
    ),
  };

  it("folds everything past the top seven into Other and can group by category", async () => {
    const user = userEvent.setup();
    render(<AllocationDonut valuation={many} />);

    const table = screen.getByRole("region", { name: "Allocation breakdown" });
    const rows = () =>
      within(table)
        .getAllByRole("row")
        .slice(1)
        .map((row) => row.textContent);
    expect(rows()).toEqual([
      "A120.0%",
      "A215.0%",
      "A314.0%",
      "A413.0%",
      "A512.0%",
      "A611.0%",
      "A76.0%",
      "Other9.0%",
    ]);
    expect(
      screen.getByText("Largest: A1 at 20.0%, 8 groups in total."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("img", { name: "Current allocation" }),
    ).toHaveAccessibleDescription("Largest: A1 at 20.0%, 8 groups in total.");

    await user.click(screen.getByRole("radio", { name: "Category" }));
    expect(rows()).toEqual([
      "Layer 135.0%",
      "DeFi14.0%",
      "Meme13.0%",
      "AI12.0%",
      "Gaming11.0%",
      "Real-world asset6.0%",
      "Stablecoin1.0%",
      "Other8.0%",
    ]);
  });

  it("compares actual and target weights with a signed difference", async () => {
    const user = userEvent.setup();
    render(<DriftChart drift={marketValuation.drift} />);

    expect(
      screen.getByRole("heading", { name: "Actual vs target weight" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/2 assets compared/)).toBeInTheDocument();
    await user.click(screen.getByText("Show data table"));
    const table = screen.getByRole("region", {
      name: "Actual vs target weight (data)",
    });
    const rows = within(table)
      .getAllByRole("row")
      .slice(1)
      .map((row) => row.textContent);
    expect(rows).toEqual(["AAA30.0%25.0%+5.0%", "BBB60.0%65.0%−5.0%"]);
  });

  it("invites setting a target when there is none", async () => {
    commands.getMarketSettings.mockResolvedValue({
      ...marketSettings,
      target_allocation: {},
    });
    await renderSummary();

    const heading = await screen.findByRole(
      "heading",
      { name: "Actual vs target over time" },
      slow,
    );
    expect(heading.closest("section")).toHaveTextContent(
      "No target allocation yet. Set one with “Edit target allocation” to compare.",
    );
    expect(commands.allocationBacktest).not.toHaveBeenCalled();
  });

  it("charts the stored target over the chosen window", async () => {
    const user = userEvent.setup();
    await renderSummary();

    const section = await screen.findByRole(
      "heading",
      { name: "Actual vs target over time" },
      slow,
    );
    await waitFor(() => {
      expect(commands.allocationBacktest).toHaveBeenCalledWith(
        { AAA: "0.25", BBB: "0.65" },
        "days90",
      );
    });
    const block = section.closest("section") ?? document.body;
    expect(
      await within(block).findByText(
        "On Nov 25, 2026: Actual 103.50 · Target 101.20 (start = 100).",
      ),
    ).toBeInTheDocument();
    expect(block).toHaveTextContent("1 day uses incomplete prices.");

    await user.click(within(block).getByRole("radio", { name: "365 days" }));
    await waitFor(() => {
      expect(commands.allocationBacktest).toHaveBeenCalledWith(
        { AAA: "0.25", BBB: "0.65" },
        "days365",
      );
    });

    await user.click(within(block).getByText("Show data table"));
    const table = await within(block).findByRole("region", {
      name: "Actual vs target over time (data)",
    });
    expect(within(table).getAllByRole("row")).toHaveLength(3);
  });
});

describe("target allocation editor", () => {
  async function openEditor() {
    const user = userEvent.setup();
    await renderSummary();
    await user.click(
      await screen.findByRole(
        "button",
        { name: "Edit target allocation" },
        slow,
      ),
    );
    const dialog = screen.getByRole<HTMLDialogElement>("dialog", {
      name: "Target allocation",
    });
    return { user, dialog };
  }

  const slider = (dialog: HTMLElement, asset: string) =>
    within(dialog).getByRole("slider", { name: asset });
  const percent = (dialog: HTMLElement, asset: string) =>
    within(dialog).getByRole("textbox", {
      name: `${asset} target in percent`,
    });

  it("keeps the slider and the number in sync and shows the remainder", async () => {
    const { user, dialog } = await openEditor();

    expect(slider(dialog, "BBB")).toHaveValue("650");
    expect(slider(dialog, "BBB")).toHaveAttribute("aria-valuetext", "65.0%");
    expect(dialog).toHaveTextContent("Not allocated10.0%");

    fireEvent.change(slider(dialog, "BBB"), { target: { value: "400" } });
    expect(percent(dialog, "BBB")).toHaveValue("40");
    expect(slider(dialog, "BBB")).toHaveAttribute("aria-valuetext", "40.0%");
    expect(dialog).toHaveTextContent("Not allocated35.0%");

    await user.clear(percent(dialog, "AAA"));
    await user.type(percent(dialog, "AAA"), "45.5");
    expect(slider(dialog, "AAA")).toHaveValue("455");
    expect(slider(dialog, "AAA")).toHaveAttribute("aria-valuetext", "45.5%");
  });

  it("closes without saving when nothing changed", async () => {
    const { user, dialog } = await openEditor();

    await user.click(within(dialog).getByRole("button", { name: "Done" }));

    expect(dialog).not.toHaveAttribute("open");
    expect(commands.setTargetAllocation).not.toHaveBeenCalled();
  });

  it("saves once on close with the backend's fraction strings", async () => {
    commands.setTargetAllocation.mockResolvedValue({
      ...marketSettings,
      target_allocation: { AAA: "0.25", BBB: "0.4" },
    });
    const { user, dialog } = await openEditor();

    fireEvent.change(slider(dialog, "BBB"), { target: { value: "400" } });
    await user.type(within(dialog).getByLabelText("Add asset"), "ccc{Enter}");
    fireEvent.change(slider(dialog, "CCC"), { target: { value: "1" } });
    await user.keyboard("{Escape}");

    await waitFor(() => {
      expect(dialog).not.toHaveAttribute("open");
    });
    expect(commands.setTargetAllocation).toHaveBeenCalledOnce();
    expect(commands.setTargetAllocation).toHaveBeenCalledWith({
      AAA: "0.25",
      BBB: "0.4",
      CCC: "0.001",
    });
    expect(
      await within(
        screen.getByRole("region", { name: "Notifications" }),
      ).findByText("Target allocation saved"),
    ).toBeInTheDocument();
  });

  it("blocks closing an over-allocated draft until it is fixed or discarded", async () => {
    const { user, dialog } = await openEditor();

    fireEvent.change(slider(dialog, "BBB"), { target: { value: "900" } });
    const error = within(dialog).getByText(
      "The total is 115.0%, more than 100%.",
    );
    expect(slider(dialog, "BBB")).toHaveAccessibleDescription(
      /The total is 115\.0%/,
    );
    expect(error).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Done" }));
    expect(dialog).toHaveAttribute("open");
    const discard = within(dialog).getByRole("button", {
      name: "Discard changes",
    });
    expect(discard).toHaveFocus();

    await user.click(discard);
    expect(dialog).not.toHaveAttribute("open");
    expect(commands.setTargetAllocation).not.toHaveBeenCalled();
  });

  it("keeps the draft and shows the backend message when saving fails", async () => {
    commands.setTargetAllocation.mockRejectedValue({
      kind: "invalid_settings",
      message: 'simbol aset "C-C" tidak valid',
    });
    const { user, dialog } = await openEditor();

    fireEvent.change(slider(dialog, "BBB"), { target: { value: "500" } });
    await user.click(within(dialog).getByRole("button", { name: "Done" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      'The target allocation is not valid. (simbol aset "C-C" tidak valid)',
    );
    expect(dialog).toHaveAttribute("open");
    expect(slider(dialog, "BBB")).toHaveValue("500");
  });

  it("reopens with the draft after a forced close fails to save", async () => {
    commands.setTargetAllocation.mockRejectedValue({
      kind: "db_unavailable",
      message: "down",
    });
    const { dialog } = await openEditor();

    fireEvent.change(slider(dialog, "BBB"), { target: { value: "500" } });
    act(() => {
      dialog.close();
    });

    await waitFor(() => {
      expect(dialog).toHaveAttribute("open");
    });
    expect(slider(dialog, "BBB")).toHaveValue("500");
    expect(within(dialog).getByRole("alert")).toHaveTextContent(
      "The database cannot be reached.",
    );
  });

  it("restores the stored target", async () => {
    const { user, dialog } = await openEditor();

    fireEvent.change(slider(dialog, "BBB"), { target: { value: "100" } });
    await user.click(
      within(dialog).getByRole("button", { name: "Remove AAA" }),
    );
    expect(within(dialog).queryByRole("slider", { name: "AAA" })).toBeNull();

    await user.click(within(dialog).getByRole("button", { name: "Restore" }));
    expect(slider(dialog, "BBB")).toHaveValue("650");
    expect(slider(dialog, "AAA")).toHaveValue("250");
  });

  it("rejects an empty or duplicate symbol when adding", async () => {
    const { user, dialog } = await openEditor();

    await user.click(within(dialog).getByRole("button", { name: "Add" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent(
      "Enter an asset symbol.",
    );
    await user.type(within(dialog).getByLabelText("Add asset"), "bbb{Enter}");
    expect(within(dialog).getByRole("alert")).toHaveTextContent(
      "This asset is already in the target.",
    );
  });

  it("compares previous and new targets, requesting the new one after a pause", async () => {
    const { dialog } = await openEditor();
    const comparison = within(dialog).getByRole("region", {
      name: "Comparison",
    });
    expect(within(comparison).getAllByRole("row")[1]).toHaveTextContent(
      "AAA25.0%25.0%30.0%",
    );

    fireEvent.change(slider(dialog, "BBB"), { target: { value: "400" } });
    expect(within(comparison).getAllByRole("row")[2]).toHaveTextContent(
      "BBB65.0%40.0%60.0%",
    );
    expect(commands.allocationBacktest).not.toHaveBeenCalledWith(
      { AAA: "0.25", BBB: "0.4" },
      "days90",
    );

    await waitFor(() => {
      expect(commands.allocationBacktest).toHaveBeenCalledWith(
        { AAA: "0.25", BBB: "0.4" },
        "days90",
      );
    });
    expect(
      await within(dialog).findByText(
        "On Nov 25, 2026: Actual 103.50 · Previous target 101.20 · New target 99.10 (start = 100).",
      ),
    ).toBeInTheDocument();
  });

  it("ignores cancel and close events that bubble from inside the panel", async () => {
    const { dialog } = await openEditor();
    fireEvent.change(slider(dialog, "BBB"), { target: { value: "900" } });

    const inner = slider(dialog, "BBB");
    expect(
      fireEvent(
        inner,
        new Event("cancel", { bubbles: true, cancelable: true }),
      ),
    ).toBe(true);
    fireEvent(inner, new Event("close", { bubbles: true }));

    expect(dialog).toHaveAttribute("open");
    expect(
      within(dialog).queryByRole("button", { name: "Discard changes" }),
    ).toBeNull();
    expect(commands.setTargetAllocation).not.toHaveBeenCalled();
  });
});
