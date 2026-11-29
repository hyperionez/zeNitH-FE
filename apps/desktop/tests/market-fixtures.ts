import type {
  BacktestDto,
  HoldingDto,
  MarketRefreshDto,
  MarketSettingsDto,
  SummaryDto,
  ValuationDto,
} from "@/features/summary/types";

export const marketSummary: SummaryDto = {
  cash: "48213.77",
  capital: "91357.13",
  realized_pnl: "-2468.35",
  positions: [
    { asset: "AAA", quantity: "1.5", cost: "7777.31", average_cost: "5184.87" },
    { asset: "BBB", quantity: "2", cost: "3141.59", average_cost: "1570.79" },
    { asset: "CCC", quantity: "10", cost: "40", average_cost: "4" },
    { asset: "OLD", quantity: "0", cost: "0", average_cost: null },
  ],
  event_count: 9,
  head_seq: 9,
  head_chain_hash: "ab".repeat(32),
};

export function holding(overrides: Partial<HoldingDto> & { asset: string }) {
  return {
    quantity: "1",
    cost: "1",
    price: null,
    priced_at: null,
    value: null,
    unrealized_pnl: null,
    weight: null,
    stale: false,
    live: false,
    category: null,
    ...overrides,
  } satisfies HoldingDto;
}

export const marketValuation: ValuationDto = {
  cash: "48213.77",
  cash_weight: "0.1",
  holdings: [
    holding({
      asset: "BBB",
      quantity: "2",
      cost: "3141.59",
      price: "31415.92",
      priced_at: "2026-11-26T03:00:00Z",
      value: "62831.84",
      unrealized_pnl: "59690.25",
      weight: "0.6",
      live: true,
      category: "layer1",
    }),
    holding({
      asset: "AAA",
      quantity: "1.5",
      cost: "7777.31",
      price: "0.00012345",
      priced_at: "2026-11-20T03:00:00Z",
      value: "6543.21",
      unrealized_pnl: "-1234.10",
      weight: "0.3",
      stale: true,
      category: "meme",
    }),
    holding({ asset: "CCC", quantity: "10", cost: "40" }),
  ],
  priced_value: "117588.82",
  total_value: null,
  unpriced_assets: ["CCC"],
  is_partial: true,
  dust_count: 2,
  dust_value: "1.37",
  realized_pnl: "-2468.35",
  unrealized_pnl: "58456.15",
  unrealized_pnl_ratio: "5.3651",
  priced_cost: "10918.9",
  unpriced_cost: "40",
  drift: [
    {
      asset: "AAA",
      current_weight: "0.3",
      target_weight: "0.25",
      drift: "0.05",
    },
    {
      asset: "BBB",
      current_weight: "0.6",
      target_weight: "0.65",
      drift: "-0.05",
    },
    {
      asset: "USDT",
      current_weight: "0.1",
      target_weight: null,
      drift: null,
    },
  ],
};

export const marketSettings: MarketSettingsDto = {
  benchmark_asset: "BTC",
  target_allocation: { AAA: "0.250", BBB: "0.65" },
  coin_ids: {},
  risk_free_rate_percent: "0",
};

export const emptyRefresh: MarketRefreshDto = {
  complete_through: "2026-11-26T03:00:00Z",
  prices: [],
  categories: [],
};

export function backtest(target: string): BacktestDto {
  return {
    points: [
      { day: "2026-11-24", actual_index: "100", target_index: "100" },
      { day: "2026-11-25", actual_index: "103.5", target_index: target },
    ],
    partial_days: 1,
  };
}
