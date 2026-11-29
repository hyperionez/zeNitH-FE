import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { valuationQueryOptions } from "@/features/summary/api";
import { commands } from "./commands";

vi.mock("@/bindings", () => import("./commands"));

describe("valuationQueryOptions", () => {
  it("polls every 10 seconds only while the window is visible", () => {
    expect(valuationQueryOptions.refetchInterval).toBe(10_000);
    expect(valuationQueryOptions.refetchIntervalInBackground).toBe(false);
  });

  it("reads the valuation command", async () => {
    commands.getValuation.mockResolvedValueOnce({
      cash: "10",
      cash_weight: "1",
      holdings: [],
      priced_value: "10",
      total_value: "10",
      unpriced_assets: [],
      is_partial: false,
      dust_count: 0,
      dust_value: "0",
      realized_pnl: "0",
      unrealized_pnl: "0",
      unrealized_pnl_ratio: null,
      priced_cost: "0",
      unpriced_cost: "0",
      drift: [],
    });
    const valuation = await new QueryClient().query(valuationQueryOptions);
    expect(valuation.total_value).toBe("10");
    expect(commands.getValuation).toHaveBeenCalledOnce();
  });
});
