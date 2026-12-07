import { fireEvent, screen, within } from "@testing-library/react";
import i18next from "i18next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearAll } from "@/app/notifications";
import { setAmountsHidden } from "@/app/privacy";
import { commands } from "./commands";
import { marketSummary, marketValuation } from "./market-fixtures";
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
  setAmountsHidden(false);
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
      change_30d: null,
      pnl_24h_usd: null,
      pnl_24h_bps: null,
    },
  ]);
  commands.getAssetChart.mockResolvedValue({
    asset: "AAA",
    start: "2026-11-18T00:00:00.000000Z",
    end: "2026-11-21T00:00:00.000000Z",
    points: [
      { at: "2026-11-18T00:00:00.000000Z", close: "0.0001" },
      { at: "2026-11-19T00:00:00.000000Z", close: "0.00011" },
      { at: "2026-11-20T00:00:00.000000Z", close: "0.00012345" },
    ],
    trades: [
      {
        seq: 4,
        occurred_at: "2026-11-19T12:00:00.000000Z",
        event_type: "BUY",
        quantity: "1.5",
        price_usd: "5184.87",
        held_quantity: "1.5",
        average_cost: "5184.87",
        swap_role: null,
        counter_asset: null,
      },
    ],
  });
});

describe("assets", () => {
  it("lists every holding with a link to its detail page", async () => {
    renderAppAt("/assets");

    const region = await screen.findByRole(
      "region",
      { name: "Holdings" },
      slow,
    );
    expect(within(region).getByRole("link", { name: "BBB" })).toHaveAttribute(
      "href",
      "/assets/BBB",
    );
    expect(within(region).getAllByRole("row")).toHaveLength(4);
  });

  it("shows the asset position, market changes and trades with links to events", async () => {
    renderAppAt("/assets/AAA");

    const trail = await screen.findByRole("navigation", {
      name: "Breadcrumbs",
    });
    expect(
      within(trail).getByRole("link", { name: "Assets" }),
    ).not.toHaveAttribute("aria-current");
    expect(within(trail).getByRole("link", { name: "AAA" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(await screen.findByText("+3.4%", {}, slow)).toBeInTheDocument();
    expect(screen.getByText("−12.0%")).toBeInTheDocument();

    const position = screen.getByRole("article", { name: "Position" });
    expect(position).toHaveTextContent("$5,184.87");
    expect(position).toHaveTextContent("−$1,234.10");

    const trades = await screen.findByRole(
      "region",
      { name: "AAA trades" },
      slow,
    );
    expect(within(trades).getByRole("link", { name: /2026/ })).toHaveAttribute(
      "href",
      "/events/4",
    );
    expect(
      await screen.findByText(/1 trade marked/, {}, slow),
    ).toBeInTheDocument();
    expect(commands.getAssetChart).toHaveBeenCalledWith("AAA", "quarter");
  });

  it("hides average cost, trades and position amounts with Ctrl+H", async () => {
    renderAppAt("/assets/AAA");
    await screen.findByText(/1 trade marked/, {}, slow);

    fireEvent.keyDown(document, { key: "h", ctrlKey: true });

    expect(document.body).not.toHaveTextContent("5,184.87");
    expect(document.body).not.toHaveTextContent("1,234.10");
    expect(
      screen.getByText(/Average cost and trades are hidden with amounts/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/trade marked/)).toBeNull();
  });

  it("omits swap legend items when no swap marker is in range", async () => {
    renderAppAt("/assets/AAA");
    await screen.findByText(/1 trade marked/, {}, slow);

    expect(screen.queryByText("Swap in")).toBeNull();
    expect(screen.queryByText("Swap out")).toBeNull();
  });

  it("shows swap legend items and counter_asset labels for swap trades", async () => {
    commands.getAssetChart.mockResolvedValue({
      asset: "AAA",
      start: "2026-11-18T00:00:00.000000Z",
      end: "2026-11-21T00:00:00.000000Z",
      points: [
        { at: "2026-11-18T00:00:00.000000Z", close: "100" },
        { at: "2026-11-19T00:00:00.000000Z", close: "110" },
        { at: "2026-11-20T00:00:00.000000Z", close: "120" },
      ],
      trades: [
        {
          seq: 10,
          occurred_at: "2026-11-19T06:00:00.000000Z",
          event_type: "SWAP",
          quantity: "2",
          price_usd: "108",
          held_quantity: "2",
          average_cost: "108",
          swap_role: "incoming",
          counter_asset: "CCC",
        },
        {
          seq: 11,
          occurred_at: "2026-11-19T18:00:00.000000Z",
          event_type: "SWAP",
          quantity: "1",
          price_usd: "115",
          held_quantity: "1",
          average_cost: "108",
          swap_role: "outgoing",
          counter_asset: "BBB",
        },
      ],
    });

    renderAppAt("/assets/AAA");
    await screen.findByText(/2 trades marked/, {}, slow);

    expect(screen.getByText("Swap in")).toBeInTheDocument();
    expect(screen.getByText("Swap out")).toBeInTheDocument();

    const trades = screen.getByRole("region", { name: "AAA trades" });
    expect(within(trades).getByText("Swap in ← CCC")).toBeInTheDocument();
    expect(within(trades).getByText("Swap out → BBB")).toBeInTheDocument();
  });
});
