import { fireEvent, screen, waitFor } from "@testing-library/react";
import i18next from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearAll } from "@/app/notifications";
import { setAmountsHidden } from "@/app/privacy";
import {
  readStoredTab,
  readStoredWindow,
  storeTab,
  storeWindow,
} from "@/features/risk/prefs";
import { commands } from "./commands";
import { renderAppAt } from "./render";

vi.mock("@/bindings", () => import("./commands"));

const slow = { timeout: 10_000 };

const metrics = {
  days: 90,
  total_return: "0.12",
  annualized_return: null,
  annualized_volatility: "0.61",
  max_drawdown: "-0.2",
  sharpe_ratio: "1.1",
  sortino_ratio: null,
  calmar_ratio: null,
  value_at_risk: "0.05",
  conditional_value_at_risk: "0.07",
  best_day: null,
  worst_day: null,
  positive_day_ratio: null,
};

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
  commands.getRiskReport.mockResolvedValue({
    through_day: "2026-11-25",
    risk_free_rate: "0",
    benchmark_asset: "BTC",
    forward: {
      first_day: "2026-08-27",
      excluded_assets: [],
      assets: [{ asset: "AAA", weight: "1", risk_contribution: "1" }],
      metrics,
      benchmark: null,
      diversification_ratio: null,
      herfindahl_index: "1",
      effective_position_count: "1",
      largest_weight: "1",
    },
    forward_undefined: null,
    historical_days: 90,
    historical_partial_days: 0,
    historical: metrics,
    historical_benchmark: null,
  });
  commands.getStressTest.mockResolvedValue({
    through_day: "2026-11-25",
    benchmark_asset: "BTC",
    priced_value: "1234.5",
    unpriced_assets: [],
    scenarios: [
      {
        scenario: { kind: "benchmark_shock", benchmark_shock: "-0.2" },
        impact_usd: "-321.09",
        impact_ratio: "-0.26",
        assets: [],
      },
    ],
    historical_replay: null,
  });
  commands.getAssetCorrelations.mockResolvedValue({
    effective_days: 90,
    through_day: "2026-11-25",
    assets: ["AAA", "BTC"],
    values: [
      ["1", "0.8"],
      ["0.8", "1"],
    ],
    observations: [
      [90, 90],
      [90, 90],
    ],
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  setAmountsHidden(false);
});

describe("risk page", () => {
  it("hides the stress test loss in USD with Ctrl+H while the percent stays", async () => {
    renderAppAt("/risk");
    const table = await screen.findByRole(
      "region",
      { name: "Stress test results" },
      slow,
    );
    await waitFor(() => {
      expect(table).toHaveTextContent("−$321.09");
    });
    expect(table).toHaveTextContent("−26.0%");

    fireEvent.keyDown(document, { key: "h", ctrlKey: true });

    await waitFor(() => {
      expect(table).not.toHaveTextContent("$");
    });
    expect(table).toHaveTextContent("−26.0%");
  });

  it("reads and writes the stored tab and window without crashing when storage throws", () => {
    const broken = () => {
      throw new Error("storage blocked");
    };
    vi.stubGlobal("localStorage", {
      getItem: broken,
      setItem: broken,
      removeItem: broken,
    });
    expect(readStoredTab()).toBe("forward");
    expect(readStoredWindow()).toBe("days90");
    expect(() => {
      storeTab("history");
      storeWindow("days365");
    }).not.toThrow();
  });
});
