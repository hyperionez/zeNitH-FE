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
import { setAmountsHidden } from "@/app/privacy";
import { EventDetail } from "@/features/events/EventDetail";
import { EventsTable } from "@/features/events/EventsTable";
import type { EventDto } from "@/features/events/types";
import { SummaryView } from "@/features/summary/SummaryView";
import type { SummaryDto, ValuationDto } from "@/features/summary/types";
import { formatQuantity, formatSignedUsd, formatUsd } from "@/lib/format";
import { commands } from "./commands";
import "./dialog";
import {
  backtest,
  emptyRefresh,
  holding,
  marketSettings,
} from "./market-fixtures";
import { renderAppAt, renderWithRouter } from "./render";

vi.mock("@/bindings", () => import("./commands"));

beforeEach(async () => {
  await i18next.changeLanguage("en");
});

afterEach(() => {
  setAmountsHidden(false);
  localStorage.removeItem("hide-amounts");
  localStorage.clear();
  vi.unstubAllGlobals();
});

const summary: SummaryDto = {
  cash: "48213.77",
  capital: "91357.13",
  realized_pnl: "-2468.35",
  positions: [
    {
      asset: "AAA",
      quantity: "3.1415926",
      cost: "7777.31",
      average_cost: "2475.62",
    },
  ],
  event_count: 7,
  head_seq: 7,
  head_chain_hash: "ab".repeat(32),
};

const valuation: ValuationDto = {
  cash: "48213.77",
  cash_weight: "0.86",
  holdings: [
    holding({
      asset: "AAA",
      quantity: "3.1415926",
      cost: "7777.31",
      price: "2500.5",
      priced_at: "2026-11-26T03:00:00Z",
      value: "7855.6",
      unrealized_pnl: "78.29",
      weight: "0.14",
      category: "defi",
    }),
  ],
  priced_value: "56069.37",
  total_value: "56069.37",
  unpriced_assets: [],
  is_partial: false,
  dust_count: 1,
  dust_value: "0.83",
  realized_pnl: "-2468.35",
  unrealized_pnl: "78.29",
  unrealized_pnl_ratio: "0.0101",
  priced_cost: "7777.31",
  unpriced_cost: "0",
  drift: [
    {
      asset: "AAA",
      current_weight: "0.14",
      target_weight: "0.2",
      drift: "-0.06",
    },
  ],
};

const loadedValuation = { data: valuation, isPending: false, error: null };

const event: EventDto = {
  seq: 7,
  event_id: null,
  event_type: "BUY",
  occurred_at: "2026-03-15T12:00:00Z",
  recorded_at: "2026-03-15T12:00:01Z",
  asset: "AAA",
  quantity: "0.8642",
  price_usd: "13579.24",
  amount_usd: "11735.31",
  fee_usd: "48.29",
  source: null,
  note: null,
  reverses_seq: null,
  reversed_by: null,
  leaf_hash: "cd".repeat(32),
  chain_hash: "ef".repeat(32),
  to_asset: null,
  to_quantity: null,
  hash_version: 1,
};

const shown = [
  formatSignedUsd(summary.realized_pnl),
  formatQuantity("3.1415926"),
  formatUsd("2475.62"),
  formatUsd("7855.6"),
  formatSignedUsd("78.29"),
  formatUsd("56069.37"),
  formatUsd("0.83"),
  formatQuantity("0.8642"),
  formatUsd("13579.24"),
  formatUsd("11735.31"),
  formatUsd("48.29"),
];

const raw = [
  "48213.77",
  "91357.13",
  "2468.35",
  "3.1415926",
  "7777.31",
  "2475.62",
  "7855.6",
  "78.29",
  "56069.37",
  "0.83",
  "0.8642",
  "13579.24",
  "11735.31",
  "48.29",
];

describe("hide amounts", () => {
  it("keeps every amount out of the summary, events table and event detail", async () => {
    renderWithRouter(
      <>
        <SummaryView
          summary={summary}
          valuation={loadedValuation}
          isPending={false}
          error={undefined}
          verifying={false}
          onVerify={vi.fn()}
        />
        <EventsTable events={[event]} />
        <EventDetail event={event} />
      </>,
    );
    await screen.findByRole("region", { name: "Holdings" });
    expect(screen.getAllByText(formatUsd("2500.5")).length).toBeGreaterThan(0);

    const visible = document.body.textContent;
    for (const text of shown) {
      expect(visible).toContain(text);
    }

    act(() => {
      setAmountsHidden(true);
    });

    const hidden = document.body.textContent;
    for (const text of [...shown, ...raw]) {
      expect(hidden).not.toContain(text);
    }
    expect(hidden).toContain(formatUsd("2500.5"));
    expect(hidden).toContain("14.0%");
  });
});

describe("hide amounts toggle", () => {
  const summaryAmounts = [
    formatUsd(summary.cash),
    formatUsd(summary.capital),
    formatSignedUsd(summary.realized_pnl),
    "48213.77",
    "91357.13",
    "2468.35",
    "48,213.77",
    "91,357.13",
    "2,468.35",
  ];

  function expectNoAmountAnywhere() {
    const html = document.body.innerHTML;
    for (const text of summaryAmounts) {
      expect(html).not.toContain(text);
    }
    for (const element of document.body.querySelectorAll("*")) {
      for (const attribute of element.attributes) {
        for (const text of summaryAmounts) {
          expect(attribute.value).not.toContain(text);
        }
      }
    }
  }

  function stubMatchMedia() {
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
  }

  const announcers = () =>
    `${document.getElementById("announcer-polite")?.textContent ?? ""} ${
      document.getElementById("announcer-assertive")?.textContent ?? ""
    }`;

  afterEach(() => {
    commands.getSummary.mockReset();
  });

  it("toggles every amount off from the eye button in the KPI strip", async () => {
    const user = userEvent.setup();
    renderWithRouter(
      <SummaryView
        summary={summary}
        valuation={loadedValuation}
        isPending={false}
        error={undefined}
        verifying={false}
        onVerify={vi.fn()}
      />,
    );

    const toggle = await screen.findByRole("button", {
      name: "Hide amounts",
    });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(
      screen.getByRole("button", { name: /^Total value \$56,069\.37/ }),
    ).toBeInTheDocument();

    await user.click(toggle);

    expect(toggle).toHaveAttribute("aria-pressed", "true");
    const strip = toggle.closest(".overview-kpis");
    expect(strip).not.toBeNull();
    expect(
      within(strip as HTMLElement).getAllByText("Amount hidden"),
    ).toHaveLength(3);
    expectNoAmountAnywhere();
  });

  it("toggles with Ctrl+H and announces the state without any amount", async () => {
    stubMatchMedia();
    commands.getSummary.mockResolvedValue(summary);
    commands.getValuation.mockResolvedValue(valuation);
    renderAppAt("/summary");
    await screen.findByText(formatSignedUsd(summary.realized_pnl));

    const shortcut = fireEvent.keyDown(document, { key: "h", ctrlKey: true });

    expect(shortcut).toBe(false);
    expect(localStorage.getItem("hide-amounts")).toBe("true");
    await waitFor(() => {
      expect(document.getElementById("announcer-polite")).toHaveTextContent(
        "Amounts hidden",
      );
    });
    expectNoAmountAnywhere();
    for (const text of summaryAmounts) {
      expect(announcers()).not.toContain(text);
    }

    fireEvent.keyDown(document, { key: "h", ctrlKey: true, repeat: true });
    fireEvent.keyDown(document, { key: "h", ctrlKey: true, isComposing: true });
    expect(localStorage.getItem("hide-amounts")).toBe("true");

    fireEvent.keyDown(document, { key: "H", ctrlKey: true });
    expect(localStorage.getItem("hide-amounts")).toBeNull();
    await waitFor(() => {
      expect(document.getElementById("announcer-polite")).toHaveTextContent(
        "Amounts shown",
      );
    });
  });

  it.each([
    { key: "h", ctrlKey: true, shiftKey: true },
    { key: "h", ctrlKey: true, altKey: true },
    { key: "h", metaKey: true },
    { key: "h" },
  ])("ignores %o", async (init) => {
    stubMatchMedia();
    renderAppAt("/risk");
    await screen.findByRole("heading", { level: 1, name: "Risk" });

    expect(fireEvent.keyDown(document, init)).toBe(true);
    expect(localStorage.getItem("hide-amounts")).toBeNull();
  });

  it("toggles from a focused input as well", async () => {
    stubMatchMedia();
    renderAppAt("/settings");
    const host = await screen.findByRole("textbox", { name: /Host/ });
    host.focus();

    expect(fireEvent.keyDown(host, { key: "h", ctrlKey: true })).toBe(false);
    expect(localStorage.getItem("hide-amounts")).toBe("true");
  });

  it("stops listening once the layout unmounts", async () => {
    stubMatchMedia();
    renderAppAt("/risk");
    await screen.findByRole("heading", { level: 1, name: "Risk" });

    cleanup();

    expect(fireEvent.keyDown(document, { key: "h", ctrlKey: true })).toBe(true);
    expect(localStorage.getItem("hide-amounts")).toBeNull();
  });

  it("offers the same state as a switch in Settings", async () => {
    stubMatchMedia();
    const user = userEvent.setup();
    renderAppAt("/settings");

    const toggle = await screen.findByRole("switch", { name: "Hide amounts" });
    expect(toggle).toHaveAttribute("aria-checked", "false");
    expect(toggle).toHaveAccessibleDescription(/Ctrl\+H/);

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-checked", "true");
    expect(localStorage.getItem("hide-amounts")).toBe("true");

    act(() => {
      setAmountsHidden(false);
    });
    expect(toggle).toHaveAttribute("aria-checked", "false");
  });
});

describe("hide amounts on the live summary page", () => {
  afterEach(() => {
    vi.resetAllMocks();
  });

  it("keeps money out of the headline, holdings, dust note, charts, data tables and the jump dialog", async () => {
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    commands.getSummary.mockResolvedValue(summary);
    commands.verifyLedger.mockRejectedValue({ kind: "db_unavailable" });
    commands.getValuation.mockResolvedValue(valuation);
    commands.getMarketSettings.mockResolvedValue(marketSettings);
    commands.refreshMarket.mockResolvedValue({
      ...emptyRefresh,
      prices: [
        {
          asset: "AAA",
          outcome: {
            status: "jump_needs_confirmation",
            hour: "2026-11-26T03:00:00Z",
            previous_close: "2500.5",
            candidate_close: "25005",
            inserted: 1,
          },
          gap_days_filled: null,
          gap_days_remaining: null,
        },
      ],
    });
    commands.previewSourceCloses.mockResolvedValue({
      status: "found",
      source: "binance",
      closes: [{ hour: "2026-11-26T03:00:00Z", close: "25005" }],
    });
    commands.allocationBacktest.mockResolvedValue(backtest("101.2"));
    setAmountsHidden(true);
    const user = userEvent.setup();
    renderAppAt("/summary");

    const breakdown = await screen.findByRole(
      "region",
      { name: "Allocation breakdown" },
      { timeout: 10_000 },
    );
    expect(breakdown).toHaveTextContent("86.0%");
    expect(screen.getByText("100%")).toBeInTheDocument();
    const hideButton = screen.getByRole("button", { name: "Hide amounts" });
    expect(hideButton).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.getByRole("button", { name: /^Total value Amount hidden/ }),
    ).toBeInTheDocument();

    for (const toggle of screen.queryAllByText("Show data table")) {
      await user.click(toggle);
    }
    await user.click(screen.getByRole("button", { name: "Check" }));
    const jumpDialog = screen.getByRole("dialog", {
      name: "Check the price of AAA",
    });
    expect(
      await within(jumpDialog).findByRole("region", {
        name: "Closes from binance",
      }),
    ).toHaveTextContent(formatUsd("25005"));

    const names: string[] = [];
    for (const role of [
      "button",
      "dialog",
      "region",
      "heading",
      "img",
      "cell",
      "rowheader",
      "columnheader",
      "radio",
    ]) {
      screen.queryAllByRole(role, {
        name: (name) => {
          names.push(name);
          return true;
        },
      });
    }
    expect(names.length).toBeGreaterThan(20);
    for (const name of names) {
      for (const text of [...shown, ...raw]) {
        expect(name).not.toContain(text);
      }
    }

    const html = document.body.innerHTML;
    for (const text of [...shown, ...raw]) {
      expect(html).not.toContain(text);
    }
    for (const element of document.body.querySelectorAll("*")) {
      for (const attribute of element.attributes) {
        for (const text of [...shown, ...raw]) {
          expect(attribute.value).not.toContain(text);
        }
      }
    }
  });
});
