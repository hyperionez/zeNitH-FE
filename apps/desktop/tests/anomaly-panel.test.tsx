import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AnomalyPanel } from "@/features/risk/AnomalyPanel";
import type {
  AnomalyReportDto,
  MarketAnomalyDto,
  TransactionAnomalyDto,
} from "@/features/risk/api";
import {
  buildMarketAnomalyStrip,
  defaultFilter,
  ecodGroupStatus,
  excessBarPercent,
  filterCounts,
  filterTransactionAnomalies,
  gapParts,
  rowStatus,
  tailPercentile,
} from "@/features/risk/anomalies";
import { commands } from "./commands";

vi.mock("@/bindings", () => import("./commands"));

function renderAnomalyPanel() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const root = createRootRoute({
    component: () => (
      <QueryClientProvider client={client}>
        <AnomalyPanel />
        <Outlet />
      </QueryClientProvider>
    ),
  });
  const index = createRoute({
    getParentRoute: () => root,
    path: "/",
    component: () => null,
  });
  const eventDetail = createRoute({
    getParentRoute: () => root,
    path: "/events/$seq",
    component: () => null,
  });
  const router = createRouter({
    routeTree: root.addChildren([index, eventDetail]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  return render(<RouterProvider router={router} />);
}

const sampleTxItems: TransactionAnomalyDto[] = [
  {
    seq: 42,
    occurred_at: "2026-12-19T08:00:00Z",
    event_type: "BUY",
    asset: "BTC",
    layer: "rule",
    code: "price_deviation",
    observed_value: "0.085",
    threshold_value: "0.05",
    top_feature: null,
    top_feature_percentile: null,
    peer_seq: null,
    confirmation: null,
  },
  {
    seq: 41,
    occurred_at: "2026-12-18T12:00:00Z",
    event_type: "BUY",
    asset: "ETH",
    layer: "rule",
    code: "near_duplicate",
    observed_value: "125",
    threshold_value: "300",
    top_feature: null,
    top_feature_percentile: null,
    peer_seq: 40,
    confirmation: {
      seq: 41,
      code: "near_duplicate",
      status: "needs_reversal",
      note: "duplicate entry",
      created_at: "2026-12-19T09:00:00Z",
      updated_at: "2026-12-19T09:00:00Z",
    },
  },
  {
    seq: 39,
    occurred_at: "2026-12-17T10:00:00Z",
    event_type: "BUY",
    asset: "SOL",
    layer: "ecod",
    code: "ecod_outlier",
    observed_value: "14.2",
    threshold_value: "8.5",
    top_feature: "notional_usd",
    top_feature_percentile: "0.0005",
    peer_seq: null,
    confirmation: {
      seq: 39,
      code: "ecod_outlier",
      status: "confirmed_valid",
      note: "large rebalance",
      created_at: "2026-12-18T09:00:00Z",
      updated_at: "2026-12-18T09:00:00Z",
    },
  },
];

const sampleMarketItems: MarketAnomalyDto[] = [
  {
    asset: "BTC",
    day: "2026-12-19",
    signal: "abs_return",
    method: "dspot",
    observed_value: "0.125",
    threshold_zq: "0.08",
    target_q: "0.01",
    excess_ratio: "1.56",
    direction: "down",
  },
  {
    asset: "ETH",
    day: "2026-12-19",
    signal: "variance_surprise",
    method: "spot",
    observed_value: "8.4",
    threshold_zq: "4.2",
    target_q: "0.01",
    excess_ratio: "2.0",
    direction: null,
  },
];

beforeEach(async () => {
  vi.resetAllMocks();
  Object.defineProperty(HTMLElement.prototype, "hidePopover", {
    configurable: true,
    value: vi.fn(),
  });
  await i18next.changeLanguage("en");
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("anomalies pure helpers", () => {
  it("sorts statuses, computes filter counts, formats gaps/percentiles, and builds 30-day strip", () => {
    expect(rowStatus(sampleTxItems[0])).toBe("unconfirmed");
    expect(rowStatus(sampleTxItems[1])).toBe("needs_correction");
    expect(rowStatus(sampleTxItems[2])).toBe("confirmed_valid");
    expect(defaultFilter(sampleTxItems)).toBe("unconfirmed");
    expect(defaultFilter([sampleTxItems[2]])).toBe("all");
    expect(filterCounts(sampleTxItems)).toEqual({
      unconfirmed: 2,
      confirmed: 1,
      all: 3,
    });

    const unconfirmed = filterTransactionAnomalies(
      sampleTxItems,
      "unconfirmed",
    );
    expect(unconfirmed.map((item) => item.seq)).toEqual([42, 41]);
    const confirmed = filterTransactionAnomalies(sampleTxItems, "confirmed");
    expect(confirmed.map((item) => item.seq)).toEqual([39]);

    expect(gapParts("45")).toEqual({ kind: "seconds", count: 45 });
    expect(gapParts("120")).toEqual({ kind: "minutes", count: 2 });
    expect(gapParts("125")).toEqual({
      kind: "minutes_seconds",
      minutes: 2,
      seconds: 5,
    });
    expect(tailPercentile("0.0004")).toEqual({ kind: "sub_tenth" });
    expect(tailPercentile("0.025")).toEqual({ kind: "value", value: "0.025" });
    expect(excessBarPercent("1.0")).toBe(25);
    expect(excessBarPercent("3.0")).toBe(100);
    expect(ecodGroupStatus(["trade_buy"]).filter((g) => g.active)).toHaveLength(
      1,
    );

    const strip = buildMarketAnomalyStrip(sampleMarketItems, "2026-12-20");
    expect(strip).toHaveLength(30);
    const hitSlot = strip.find((slot) => slot.day === "2026-12-19");
    expect(hitSlot?.kind).toBe("mixed");
    expect(hitSlot?.maxExcessRatio).toBe(2);
  });
});

describe("AnomalyPanel UI", () => {
  it("shows loading skeleton and query error with retry", async () => {
    const user = userEvent.setup();
    commands.getAnomalyReport.mockReturnValueOnce(new Promise(() => undefined));
    const { container } = renderAnomalyPanel();
    await waitFor(() => {
      expect(container.querySelector("[aria-busy='true']")).not.toBeNull();
    });

    commands.getAnomalyReport.mockRejectedValueOnce(
      Object.assign(new Error("store failed"), { kind: "store" }),
    );
    commands.getAnomalyReport.mockResolvedValueOnce({
      generated_at: "2026-12-20T10:00:00Z",
      market_anomalies: [],
      transaction_anomalies: [],
      ecod_active_groups: [],
      open_transaction_anomaly_count: 0,
      needs_reversal_count: 0,
      confirmed_valid_count: 0,
    });
    renderAnomalyPanel();
    const alert = await screen.findByRole("alert");
    expect(alert).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Reload" }));
    expect(
      await screen.findByText(/No transaction anomalies detected/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Statistical pattern detection is not active yet/i),
    ).toBeInTheDocument();
  });

  it("renders tx and market anomalies without surface jargon and handles confirmation, error retry, and popover change", async () => {
    const user = userEvent.setup();
    const report: AnomalyReportDto = {
      generated_at: "2026-12-20T10:00:00Z",
      market_anomalies: sampleMarketItems,
      transaction_anomalies: sampleTxItems,
      ecod_active_groups: ["trade_buy"],
      open_transaction_anomaly_count: 1,
      needs_reversal_count: 1,
      confirmed_valid_count: 1,
    };
    commands.getAnomalyReport.mockResolvedValue(report);

    const { container } = renderAnomalyPanel();

    expect(
      await screen.findByText(/1 transaction needs review/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/2 market anomalies \(30d\)/i)).toBeInTheDocument();
    expect(
      screen.getByText(/Statistical detection active for: Buy/i),
    ).toBeInTheDocument();

    const clone = container.cloneNode(true) as HTMLElement;
    clone.querySelectorAll("details").forEach((node) => {
      node.remove();
    });
    const surfaceText = clone.textContent;
    expect(surfaceText).not.toMatch(/\b(DSPOT|SPOT|ECOD|MAD|IQR)\b/);

    expect(
      screen.getByRole("link", { name: /Open event #42/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Open matching event #40/i }),
    ).toBeInTheDocument();
    expect(screen.getByText("2 min 5 s")).toBeInTheDocument();
    expect(screen.getByText("−12.5%")).toBeInTheDocument();
    expect(screen.getByText("8.40×")).toBeInTheDocument();

    commands.confirmTransactionAnomaly.mockRejectedValueOnce(
      Object.assign(new Error("store failed"), { kind: "store" }),
    );
    commands.confirmTransactionAnomaly.mockResolvedValueOnce({
      seq: 42,
      code: "price_deviation",
      status: "confirmed_valid",
      note: null,
      created_at: "2026-12-20T10:01:00Z",
      updated_at: "2026-12-20T10:01:00Z",
    });

    await user.click(
      screen.getByRole("button", {
        name: /Mark event #42 as valid, not an error/i,
      }),
    );
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => {
      expect(commands.confirmTransactionAnomaly).toHaveBeenLastCalledWith({
        seq: 42,
        code: "price_deviation",
        status: "confirmed_valid",
        note: null,
      });
    });

    await user.click(screen.getByRole("button", { name: /Confirmed \(1\)/i }));
    expect(screen.getByText("Unusual pattern")).toBeInTheDocument();
    expect(screen.getByText(/< 0\.1% tail/i)).toBeInTheDocument();

    commands.unconfirmTransactionAnomaly.mockResolvedValueOnce(true);
    await user.click(
      screen.getByRole("button", {
        name: "Reset to unreviewed",
        hidden: true,
      }),
    );
    await waitFor(() => {
      expect(commands.unconfirmTransactionAnomaly).toHaveBeenCalledWith({
        seq: 39,
        code: "ecod_outlier",
      });
    });
  });
});
