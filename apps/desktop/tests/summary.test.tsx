import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SummaryView } from "@/features/summary/SummaryView";
import type { SummaryDto } from "@/features/summary/types";
import { holding, marketSummary, marketValuation } from "./market-fixtures";
import { renderInRouterContext, renderWithRouter } from "./render";

beforeEach(async () => {
  await i18next.changeLanguage("en");
});

const summary: SummaryDto = {
  cash: "100.5",
  capital: "1000",
  realized_pnl: "-12.25",
  positions: [
    {
      asset: "AAA",
      quantity: "1.123456789012345678",
      cost: "50",
      average_cost: "44.5",
    },
    { asset: "BBB", quantity: "0", cost: "0", average_cost: null },
  ],
  event_count: 7,
  head_seq: 7,
  head_chain_hash: "0123456789abcdef".repeat(4),
};

const base = {
  isPending: false,
  error: undefined,
  verifying: false,
  onVerify: vi.fn(),
  valuation: { data: marketValuation, isPending: false, error: null },
};

const loaded = { ...base, summary: marketSummary };

describe("SummaryView", () => {
  it("asks for a connection when there is no data", async () => {
    renderWithRouter(<SummaryView {...base} />);

    expect(
      await screen.findByRole("heading", { name: "Database not connected" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open Settings" })).toHaveAttribute(
      "href",
      "/settings",
    );
  });

  it("shows the empty state for a ledger without events", async () => {
    renderWithRouter(
      <SummaryView
        {...base}
        summary={{ ...summary, event_count: 0, positions: [] }}
      />,
    );

    expect(
      await screen.findByRole("heading", { name: "The ledger is empty" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Open Settings" }),
    ).toBeInTheDocument();
  });

  it("announces a load error", async () => {
    renderWithRouter(
      <SummaryView
        {...base}
        error={{ kind: "db_unavailable", message: "x" }}
      />,
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The database cannot be reached.",
    );
  });

  it("renders KPIs, positions and the integrity line", async () => {
    const onVerify = vi.fn();
    const user = userEvent.setup();
    renderWithRouter(
      <SummaryView
        {...base}
        onVerify={onVerify}
        summary={summary}
        verification={{
          status: "tampered",
          head_seq: 7,
          head_chain_hash: summary.head_chain_hash,
          checked_at: "2026-03-15T12:00:00Z",
          tampered_seq: 5,
          reason: "chain mismatch",
        }}
      />,
    );

    expect(await screen.findByText("−$2,468.35")).toHaveClass("text-loss");
    expect(screen.getByText("#7")).toBeInTheDocument();
    expect(screen.getByText("012345…cdef")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Chain broken at #5");

    await user.click(screen.getByRole("button", { name: "Verify again" }));
    expect(onVerify).toHaveBeenCalledOnce();
  });

  it("shows a failed verification with a retry instead of checking forever", async () => {
    const onVerify = vi.fn();
    const user = userEvent.setup();
    renderWithRouter(
      <SummaryView
        {...base}
        onVerify={onVerify}
        summary={summary}
        verificationError={{ kind: "db_unavailable", message: "x" }}
      />,
    );

    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent(
      "Verification failed. The database cannot be reached.",
    );
    expect(status).not.toHaveTextContent("Checking…");

    await user.click(screen.getByRole("button", { name: "Verify again" }));
    expect(onVerify).toHaveBeenCalledOnce();
  });
});

describe("SummaryView market value", () => {
  it("leads with the priced value until the overview counts unpriced assets at cost", async () => {
    const { rerender } = renderInRouterContext(<SummaryView {...loaded} />);

    const hideButton = await screen.findByRole("button", {
      name: "Hide amounts",
    });
    expect(hideButton).toHaveAttribute("aria-pressed", "false");
    const strip = hideButton.closest<HTMLElement>(".overview-kpis");
    if (strip === null) {
      throw new Error("KPI strip is missing");
    }
    const totalTile = within(strip).getByRole("button", {
      name: /^Total value \$117,588\.82/,
    });
    expect(totalTile).toHaveTextContent("Partial: 1 asset has no price yet");
    expect(
      within(strip).getByRole("button", { name: /^Unrealized PnL/ }),
    ).toHaveTextContent("Unrealized PnL +$58,456.15+536.5% of cost");
    expect(
      within(strip).getByRole("link", { name: /^Realized PnL/ }),
    ).toHaveTextContent("Realized PnL −$2,468.35");

    rerender(
      <SummaryView
        {...loaded}
        performance={{
          as_of: "2026-11-26T03:00:00Z",
          benchmark_asset: "BTC",
          value_now: "117628.82",
          held_at_cost: ["CCC"],
          periods: [],
          daily: [],
        }}
      />,
    );
    expect(totalTile).toHaveTextContent("$117,628.82");
    expect(totalTile).toHaveTextContent("1 unpriced asset counted at cost");
  });

  it("uses the total value when every asset is priced", async () => {
    renderWithRouter(
      <SummaryView
        {...loaded}
        valuation={{
          ...loaded.valuation,
          data: {
            ...marketValuation,
            total_value: "117600.11",
            is_partial: false,
            unpriced_assets: [],
          },
        }}
      />,
    );

    const totalTile = await screen.findByRole("button", {
      name: /^Total value \$117,600\.11/,
    });
    expect(totalTile).not.toHaveTextContent("Partial");
  });

  it("shows a skeleton while the valuation loads", async () => {
    renderWithRouter(
      <SummaryView {...loaded} valuation={{ isPending: true, error: null }} />,
    );

    expect(await screen.findByText("Loading…")).toHaveAttribute(
      "role",
      "status",
    );
    expect(screen.queryByRole("region", { name: "Holdings" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Hide amounts/ })).toBeNull();
  });
});

describe("SummaryView holdings", () => {
  function holdingRows() {
    const region = screen.getByRole("region", { name: "Holdings" });
    return within(region).getAllByRole("row").slice(1);
  }

  it("keeps the backend order and joins the average cost by asset", async () => {
    renderWithRouter(<SummaryView {...loaded} />);
    await screen.findByRole("region", { name: "Holdings" });

    const rows = holdingRows();
    expect(
      rows.map((row) => within(row).getByRole("rowheader").textContent),
    ).toEqual(["BBBLayer 1", "AAAMeme", "CCC"]);
    const cells = (row: HTMLElement) =>
      within(row)
        .getAllByRole("cell")
        .map((cell) => cell.textContent);
    expect(cells(rows[0])).toEqual([
      "2",
      "$31,415.92",
      "$1,570.79",
      "$62,831.84",
      "60.0%",
      "+$59,690.25",
    ]);
    expect(cells(rows[1])[0]).toBe("1.5");
    expect(cells(rows[1])[2]).toBe("$5,184.87");
    expect(within(rows[1]).getByText("−$1,234.10")).toHaveClass("text-loss");
    expect(within(rows[0]).getByText("+$59,690.25")).toHaveClass("text-gain");
  });

  it("marks stale and unpriced prices in words", async () => {
    renderWithRouter(<SummaryView {...loaded} />);
    await screen.findByRole("region", { name: "Holdings" });

    const [fresh, stale, unpriced] = holdingRows();
    expect(fresh).not.toHaveTextContent("price as of");
    expect(stale).toHaveTextContent("$0.0001235");
    expect(stale).toHaveTextContent(/price as of Nov 20, 2026/);
    expect(unpriced).toHaveTextContent("no price yet");
    expect(within(unpriced).getAllByText("—")).toHaveLength(3);
  });

  it("notes hidden dust under the table", async () => {
    renderWithRouter(<SummaryView {...loaded} />);

    expect(
      await screen.findByText(/2 assets worth under \$1 are hidden · total/),
    ).toHaveTextContent("$1.37");
  });

  it("aligns numeric headers with their cells", async () => {
    renderWithRouter(<SummaryView {...loaded} />);
    const region = await screen.findByRole("region", { name: "Holdings" });

    const headers = within(region).getAllByRole("columnheader");
    expect(headers[0]).not.toHaveClass("text-end");
    for (const header of headers.slice(1)) {
      expect(header).toHaveClass("text-end");
    }
    for (const row of within(region).getAllByRole("row").slice(1)) {
      const cells = within(row).getAllByRole("cell");
      expect(cells).toHaveLength(headers.length - 1);
      expect(within(row).getByRole("rowheader")).not.toHaveClass("text-end");
      for (const cell of cells) {
        expect(cell).toHaveClass("text-end");
      }
    }
    expect(region.querySelectorAll("col")).toHaveLength(7);
  });

  it("renders an 8-decimal quantity exactly and a dash without an average cost", async () => {
    renderWithRouter(
      <SummaryView
        {...loaded}
        valuation={{
          ...loaded.valuation,
          data: {
            ...marketValuation,
            holdings: [
              holding({
                asset: "AAA",
                quantity: "1.12345678",
                cost: "50",
                price: "10",
                value: "11.23",
                weight: "1",
              }),
              holding({
                asset: "NEW",
                quantity: "3",
                cost: "0",
                price: "2",
                value: "6",
                weight: "0",
              }),
            ],
          },
        }}
      />,
    );
    await screen.findByRole("region", { name: "Holdings" });

    const [precise, unknownCost] = holdingRows();
    const cellText = (row: HTMLElement) =>
      within(row)
        .getAllByRole("cell")
        .map((cell) => cell.textContent);
    expect(cellText(precise)[0]).toBe("1.12345678");
    expect(cellText(unknownCost)[2]).toBe("—");
  });

  it("updates values in place without announcing them", () => {
    const { rerender } = renderInRouterContext(<SummaryView {...loaded} />);
    const priceCell = screen.getByText("$31,415.92").closest("td");
    expect(document.querySelector(".value-changed")).toBeNull();

    const next = {
      ...marketValuation,
      holdings: marketValuation.holdings.map((entry) =>
        entry.asset === "BBB"
          ? { ...entry, price: "31500", value: "63000" }
          : entry,
      ),
    };
    rerender(
      <SummaryView
        {...loaded}
        valuation={{ ...loaded.valuation, data: next }}
      />,
    );

    expect(screen.getByText("$31,500.00").closest("td")).toBe(priceCell);
    expect(
      screen.getByText("$31,500.00").closest(".value-changed"),
    ).not.toBeNull();
    expect(
      screen.getByText("$63,000.00").closest(".value-changed"),
    ).not.toBeNull();
    expect(screen.getByText("60.0%").closest(".value-changed")).toBeNull();
    expect(document.querySelector("[aria-live]")).toBeNull();
  });
});
