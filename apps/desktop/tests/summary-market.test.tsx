import { QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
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
import { DriftChart } from "@/features/risk/DriftChart";
import { TargetEditor } from "@/features/summary/TargetEditor";
import type { MarketRefreshDto, ValuationDto } from "@/features/summary/types";
import { resetMarketRefreshState } from "@/features/summary/useMarketRefresh";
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
  commands.allocationBacktest.mockImplementation((target) =>
    Promise.resolve(backtest(target.BBB === "0.4" ? "99.1" : "101.2")),
  );
});

afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(document, "visibilityState");
});

function refreshWith(prices: MarketRefreshDto["prices"]): MarketRefreshDto {
  return { ...emptyRefresh, prices };
}

async function renderSummary() {
  renderAppAt("/summary");
  return screen.findByRole("region", { name: "Holdings" }, slow);
}

function renderRiskHistory() {
  localStorage.setItem("risk-tab", "history");
  renderAppAt("/risk");
}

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
    renderRiskHistory();

    const heading = await screen.findByRole(
      "heading",
      { name: "Actual vs target over time" },
      slow,
    );
    await waitFor(() => {
      expect(heading.closest("section")).toHaveTextContent(
        "No target allocation yet. Set one with “Edit target allocation” to compare.",
      );
    });
    expect(commands.allocationBacktest).not.toHaveBeenCalled();
  });

  it("charts the stored target over the chosen window", async () => {
    const user = userEvent.setup();
    renderRiskHistory();

    const section = await screen.findByRole(
      "heading",
      { name: "Actual vs target over time" },
      slow,
    );
    await waitFor(() => {
      expect(commands.allocationBacktest).toHaveBeenCalledWith(
        { AAA: "0.250", BBB: "0.65" },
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
        { AAA: "0.250", BBB: "0.65" },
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

async function openEditor() {
  const user = userEvent.setup();
  await renderSummary();
  await user.click(
    await screen.findByRole("button", { name: "Edit target allocation" }, slow),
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

describe("target allocation editor", () => {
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

describe("target editor typed percentages", () => {
  async function typePercent(
    user: ReturnType<typeof userEvent.setup>,
    dialog: HTMLElement,
    asset: string,
    text: string,
  ) {
    await user.clear(percent(dialog, asset));
    if (text !== "") {
      await user.type(percent(dialog, asset), text);
    }
  }

  it.each([
    ["40.0", false, { AAA: "0.25", BBB: "0.4" }],
    ["0.1", false, { AAA: "0.25", BBB: "0.001" }],
    ["1,5", false, { AAA: "0.25", BBB: "0.015" }],
    ["75.0", false, { AAA: "0.25", BBB: "0.75" }],
    ["100", true, { BBB: "1" }],
  ])(
    "saves %j as the exact backend string",
    async (typed, removeOther, expected) => {
      commands.setTargetAllocation.mockResolvedValue(marketSettings);
      const { user, dialog } = await openEditor();
      if (removeOther) {
        await user.click(
          within(dialog).getByRole("button", { name: "Remove AAA" }),
        );
      }

      await typePercent(user, dialog, "BBB", typed);
      await user.click(within(dialog).getByRole("button", { name: "Done" }));

      await waitFor(() => {
        expect(dialog).not.toHaveAttribute("open");
      });
      expect(commands.setTargetAllocation).toHaveBeenCalledExactlyOnceWith(
        expected,
      );
    },
  );

  it.each([
    ["abc", "650"],
    ["101", "100"],
    ["-1", "650"],
    ["", "650"],
  ])(
    "refuses %j with an inline message and blocks closing",
    async (typed, lastValid) => {
      const { user, dialog } = await openEditor();

      await typePercent(user, dialog, "BBB", typed);
      await user.tab();

      const field = percent(dialog, "BBB");
      expect(field).toHaveValue(typed);
      expect(field).toHaveAttribute("aria-invalid", "true");
      expect(field).toHaveAccessibleDescription(
        "Error: Enter a percentage from 0 to 100 for BBB.",
      );
      expect(slider(dialog, "BBB")).toHaveValue(lastValid);

      await user.click(within(dialog).getByRole("button", { name: "Done" }));
      expect(dialog).toHaveAttribute("open");
      expect(
        within(dialog).getByRole("button", { name: "Discard changes" }),
      ).toHaveFocus();
      expect(commands.setTargetAllocation).not.toHaveBeenCalled();
    },
  );

  it("blocks a total of 100.1%", async () => {
    const { user, dialog } = await openEditor();

    await typePercent(user, dialog, "BBB", "75.1");
    expect(
      within(dialog).getByText("The total is 100.1%, more than 100%."),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Done" }));

    expect(dialog).toHaveAttribute("open");
    expect(commands.setTargetAllocation).not.toHaveBeenCalled();
  });

  it("shows the canonical value again after a valid entry loses focus", async () => {
    const { user, dialog } = await openEditor();

    await typePercent(user, dialog, "BBB", "40,50");
    expect(percent(dialog, "BBB")).toHaveValue("40,50");
    await user.tab();

    expect(percent(dialog, "BBB")).toHaveValue("40.5");
    expect(percent(dialog, "BBB")).toHaveAttribute("aria-invalid", "false");
  });
});

describe("target editor comparison debounce", () => {
  const draftCalls = (bbb: string) =>
    commands.allocationBacktest.mock.calls.filter(
      ([target]) => target.BBB === bbb,
    ).length;

  async function advance(ms: number) {
    await act(() => vi.advanceTimersByTimeAsync(ms));
  }

  it("asks for the draft 500 ms after the last edit and the previous target once", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    render(
      <QueryClientProvider client={createQueryClient()}>
        <TargetEditor
          stored={{ AAA: "0.25", BBB: "0.65" }}
          valuation={marketValuation}
          span="days90"
          onSpanChange={vi.fn()}
        />
      </QueryClientProvider>,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Edit target allocation" }),
    );
    await advance(0);
    expect(draftCalls("0.65")).toBe(1);
    const dialog = screen.getByRole("dialog", { name: "Target allocation" });

    fireEvent.change(slider(dialog, "BBB"), { target: { value: "400" } });
    await advance(499);
    expect(draftCalls("0.4")).toBe(0);
    await advance(1);
    expect(draftCalls("0.4")).toBe(1);

    fireEvent.change(slider(dialog, "BBB"), { target: { value: "450" } });
    await advance(300);
    fireEvent.change(slider(dialog, "BBB"), { target: { value: "500" } });
    await advance(499);
    expect(draftCalls("0.45")).toBe(0);
    expect(draftCalls("0.5")).toBe(0);
    await advance(1);
    expect(draftCalls("0.5")).toBe(1);
    expect(draftCalls("0.45")).toBe(0);
    expect(draftCalls("0.65")).toBe(1);
  });
});

describe("market attention details", () => {
  const needsCoin = (asset: string) => ({
    asset,
    outcome: {
      status: "needs_coin_id" as const,
      candidates: [
        { id: `${asset.toLowerCase()}-one`, symbol: asset, name: "One" },
      ],
    },
    gap_days_filled: null,
    gap_days_remaining: null,
  });
  const jump = (asset: string) => ({
    asset,
    outcome: {
      status: "jump_needs_confirmation" as const,
      hour: "2026-11-26T03:00:00Z",
      previous_close: "31415.92",
      candidate_close: "314159.2",
      inserted: 1,
    },
    gap_days_filled: null,
    gap_days_remaining: null,
  });

  it("asks for a coin for a target-only asset and hides jumps for unrelated assets", async () => {
    commands.getMarketSettings.mockResolvedValue({
      ...marketSettings,
      target_allocation: { ...marketSettings.target_allocation, TTT: "0.05" },
    });
    commands.refreshMarket.mockResolvedValue(
      refreshWith([needsCoin("TTT"), jump("ZZZ")]),
    );
    await renderSummary();

    expect(
      await screen.findByText(
        "The price for TTT needs a coin choice",
        undefined,
        slow,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/ZZZ/)).toBeNull();
  });

  it("shows jump and coin notices for the benchmark even when it is neither held nor targeted", async () => {
    commands.refreshMarket.mockResolvedValue(
      refreshWith([jump("BTC"), needsCoin("BTC")]),
    );
    await renderSummary();

    expect(
      await screen.findByText(
        "The price of BTC jumped sharply, please check",
        undefined,
        slow,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText("The price for BTC needs a coin choice"),
    ).toBeInTheDocument();
  });

  it("does nothing when the coin picker is cancelled", async () => {
    commands.refreshMarket.mockResolvedValue(refreshWith([needsCoin("AAA")]));
    const user = userEvent.setup();
    await renderSummary();

    await user.click(
      await screen.findByRole("button", { name: "Choose coin" }, slow),
    );
    const dialog = screen.getByRole("dialog", {
      name: "Choose the coin for AAA",
    });
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

    expect(dialog).not.toHaveAttribute("open");
    expect(commands.setCoinId).not.toHaveBeenCalled();
    expect(commands.refreshMarket).toHaveBeenCalledOnce();
    expect(
      screen.getByText("The price for AAA needs a coin choice"),
    ).toBeInTheDocument();
  });

  it("keeps the picker open with an inline error when saving the coin fails", async () => {
    commands.refreshMarket.mockResolvedValue(refreshWith([needsCoin("AAA")]));
    commands.setCoinId.mockRejectedValue({ kind: "invalid_settings" });
    const user = userEvent.setup();
    await renderSummary();

    await user.click(
      await screen.findByRole("button", { name: "Choose coin" }, slow),
    );
    const dialog = screen.getByRole("dialog", {
      name: "Choose the coin for AAA",
    });
    await user.click(within(dialog).getByRole("radio", { name: /One/ }));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "The choice could not be saved. Try again.",
    );
    expect(dialog).toHaveAttribute("open");
    expect(commands.refreshMarket).toHaveBeenCalledOnce();
  });

  it("removes the notice once a later refresh no longer asks", async () => {
    commands.refreshMarket
      .mockResolvedValueOnce(refreshWith([needsCoin("AAA")]))
      .mockResolvedValue(emptyRefresh);
    commands.setCoinId.mockResolvedValue(marketSettings);
    const user = userEvent.setup();
    await renderSummary();

    await user.click(
      await screen.findByRole("button", { name: "Choose coin" }, slow),
    );
    const dialog = screen.getByRole("dialog", {
      name: "Choose the coin for AAA",
    });
    await user.click(within(dialog).getByRole("radio", { name: /One/ }));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(
        screen.queryByText("The price for AAA needs a coin choice"),
      ).toBeNull();
    });
    expect(commands.refreshMarket).toHaveBeenCalledTimes(2);
  });

  it("keeps the jump dialog open when accepting fails", async () => {
    commands.refreshMarket.mockResolvedValue(refreshWith([jump("BBB")]));
    commands.previewSourceCloses.mockResolvedValue({ status: "not_listed" });
    commands.acceptPriceJump.mockRejectedValue({ kind: "price_source" });
    const user = userEvent.setup();
    await renderSummary();

    await user.click(
      await screen.findByRole("button", { name: "Check" }, slow),
    );
    const dialog = screen.getByRole("dialog", {
      name: "Check the price of BBB",
    });
    await user.click(
      within(dialog).getByRole("button", { name: "Accept this price" }),
    );

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "The price could not be accepted. Try again.",
    );
    expect(dialog).toHaveAttribute("open");
    expect(
      screen.getByText("The price of BBB jumped sharply, please check"),
    ).toBeInTheDocument();
  });
});
