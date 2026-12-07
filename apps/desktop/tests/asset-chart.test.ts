import { describe, expect, it } from "vitest";
import type { AssetChartDto } from "@/features/assets/api";
import { chartRows, tradeMarkers } from "@/features/assets/chart";

function trade(
  seq: number,
  occurredAt: string,
  eventType: string,
  price: string | null,
  averageCost: string | null,
) {
  return {
    seq,
    occurred_at: occurredAt,
    event_type: eventType,
    quantity: "1",
    price_usd: price,
    held_quantity: averageCost === null ? "0" : "1",
    average_cost: averageCost,
    swap_role: null,
    counter_asset: null,
  };
}

const chart: AssetChartDto = {
  asset: "SOL",
  start: "2026-06-01T00:00:00.000000Z",
  end: "2026-06-04T00:00:00.000000Z",
  points: [
    { at: "2026-06-01T00:00:00.000000Z", close: "100.5" },
    { at: "2026-06-02T00:00:00.000000Z", close: "120" },
    { at: "2026-06-03T00:00:00.000000Z", close: "90" },
  ],
  trades: [
    trade(1, "2026-05-20T12:00:00.000000Z", "BUY", "80", "80"),
    trade(4, "2026-06-02T12:00:00.000000Z", "BUY", "110", "95"),
    trade(3, "2026-06-02T08:00:00.000000Z", "SELL", "115", "80"),
    trade(6, "2026-06-03T09:00:00.000000Z", "COIN_LOSS", null, null),
  ],
};

describe("asset chart rows", () => {
  it("carries the average cost of the latest trade by sequence before each bucket ends", () => {
    const rows = chartRows(chart);

    expect(rows.map((row) => row.averageCostText)).toEqual(["80", "95", null]);
    expect(rows[0]).toMatchObject({
      time: Date.parse("2026-06-01T00:00:00Z"),
      close: 100.5,
      closeText: "100.5",
      averageCost: 80,
    });
  });

  it("marks priced trades inside the range by direction", () => {
    const markers = tradeMarkers(chart);

    expect(
      markers.map((marker) => [
        marker.trade.seq,
        marker.direction,
        marker.price,
        marker.swap,
      ]),
    ).toEqual([
      [4, "increase", 110, false],
      [3, "decrease", 115, false],
    ]);
  });

  it("maps SWAP markers using swap_role for direction and flags them as swap", () => {
    const swapChart: AssetChartDto = {
      ...chart,
      trades: [
        {
          ...trade(10, "2026-06-02T06:00:00.000000Z", "SWAP", "118", "95"),
          swap_role: "incoming",
          counter_asset: "ETH",
        },
        {
          ...trade(11, "2026-06-02T14:00:00.000000Z", "SWAP", "122", "95"),
          swap_role: "outgoing",
          counter_asset: "BTC",
        },
      ],
    };

    const markers = tradeMarkers(swapChart);
    expect(
      markers.map((marker) => [
        marker.trade.seq,
        marker.direction,
        marker.swap,
        marker.price,
      ]),
    ).toEqual([
      [10, "increase", true, 118],
      [11, "decrease", true, 122],
    ]);
  });
});
