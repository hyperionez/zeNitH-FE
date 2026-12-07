import type { AssetChartDto, CostBasisPointDto } from "./api";

export interface ChartRow {
  time: number;
  at: string;
  close: number;
  closeText: string;
  averageCost: number | null;
  averageCostText: string | null;
}

export interface TradeMarker {
  time: number;
  price: number;
  direction: "increase" | "decrease";
  swap: boolean;
  trade: CostBasisPointDto;
}

const increasingTypes = new Set(["BUY", "FIAT_BUY", "AIRDROP"]);

function increases(trade: CostBasisPointDto) {
  return trade.event_type === "SWAP"
    ? trade.swap_role === "incoming"
    : increasingTypes.has(trade.event_type);
}

export function averageCostAt(trades: CostBasisPointDto[], time: number) {
  let latest: CostBasisPointDto | undefined;
  for (const trade of trades) {
    if (
      Date.parse(trade.occurred_at) <= time &&
      (latest === undefined || trade.seq > latest.seq)
    ) {
      latest = trade;
    }
  }
  return latest?.average_cost ?? null;
}

export function chartRows(chart: AssetChartDto): ChartRow[] {
  const end = Date.parse(chart.end);
  return chart.points.map((point, index) => {
    const bucketEnd =
      index + 1 < chart.points.length
        ? Date.parse(chart.points[index + 1].at)
        : end;
    const average = averageCostAt(chart.trades, bucketEnd - 1);
    return {
      time: Date.parse(point.at),
      at: point.at,
      close: Number(point.close),
      closeText: point.close,
      averageCost: average === null ? null : Number(average),
      averageCostText: average,
    };
  });
}

export function tradeMarkers(chart: AssetChartDto): TradeMarker[] {
  const start = Date.parse(chart.start);
  const end = Date.parse(chart.end);
  return chart.trades.flatMap((trade) => {
    const time = Date.parse(trade.occurred_at);
    if (trade.price_usd === null || time < start || time >= end) {
      return [];
    }
    return [
      {
        time,
        price: Number(trade.price_usd),
        direction: increases(trade) ? "increase" : "decrease",
        swap: trade.event_type === "SWAP",
        trade,
      },
    ];
  });
}
