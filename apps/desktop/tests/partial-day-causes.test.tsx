import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { createContext, useContext, useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { causesOf, summarizeByAsset } from "@/features/summary/partialCauses";
import { PerformanceSection } from "@/features/summary/PerformanceSection";
import type { PerformanceOverviewDto } from "@/features/summary/types";

type DailyRow = PerformanceOverviewDto["daily"][number];
interface TooltipPoint {
  day: string;
  row: DailyRow;
}

const ActivePointContext = createContext<TooltipPoint | undefined>(undefined);

vi.mock("recharts", () => ({
  Area: () => null,
  Bar: () => null,
  CartesianGrid: () => null,
  ComposedChart: ({
    data,
    children,
  }: {
    data: TooltipPoint[];
    children?: ReactNode;
  }) => {
    const [activeDay, setActiveDay] = useState<string | null>(null);
    const activePoint = data.find((point) => point.day === activeDay);
    return (
      <ActivePointContext.Provider value={activePoint}>
        <div data-testid="mock-chart">
          {data.map((point) => (
            <button
              key={point.day}
              type="button"
              onClick={() => {
                setActiveDay(point.day);
              }}
            >
              hover {point.day}
            </button>
          ))}
          {children}
        </div>
      </ActivePointContext.Provider>
    );
  },
  ReferenceArea: () => null,
  ReferenceLine: () => null,
  Tooltip: ({
    content,
  }: {
    content?: (props: {
      active: boolean;
      payload: { payload: TooltipPoint }[];
    }) => ReactNode;
  }) => {
    const activePoint = useContext(ActivePointContext);
    if (activePoint === undefined || content === undefined) {
      return null;
    }
    return (
      <div data-testid="mock-tooltip">
        {content({ active: true, payload: [{ payload: activePoint }] })}
      </div>
    );
  },
  XAxis: () => null,
  YAxis: () => null,
}));

function makePeriod(
  period: PerformanceOverviewDto["periods"][number]["period"],
  start: string,
): PerformanceOverviewDto["periods"][number] {
  return {
    period,
    start,
    starts_at_inception: false,
    start_value: "10000",
    change_usd: "500",
    change_ratio: "0.05",
    net_flow_usd: "0",
    time_weighted_return: "0.05",
    benchmark_return: "0.03",
    excess_return: "0.02",
    partial: true,
    held_at_cost: [],
    carried_prices: [],
  };
}

function heldCause(asset: string) {
  return {
    asset,
    reason: "held_at_cost" as const,
    close_day: null,
    age_days: null,
  };
}

function carriedCause(asset: string, closeDay: string, ageDays: number) {
  return {
    asset,
    reason: "carried_price" as const,
    close_day: closeDay,
    age_days: ageDays,
  };
}

function makeDaily(
  day: string,
  dailyReturn: string | null,
  causes: NonNullable<DailyRow["partial_causes"]> = [],
): DailyRow {
  return {
    day,
    value: "10000",
    daily_return: dailyReturn,
    partial: causes.length > 0,
    partial_causes: causes,
  };
}

function buildOverview(daily: DailyRow[]): PerformanceOverviewDto {
  return {
    as_of: "2026-11-26T04:00:00Z",
    benchmark_asset: "BTC",
    value_now: "10500",
    held_at_cost: [],
    periods: [
      makePeriod("month", "2026-11-01T00:00:00Z"),
      makePeriod("week", "2026-11-20T00:00:00Z"),
      makePeriod("day", "2026-11-26T00:00:00Z"),
    ],
    daily,
  };
}

beforeEach(async () => {
  localStorage.clear();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  await i18next.changeLanguage("en");
});

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("partialCauses helpers", () => {
  it("extracts both reasons and omits empty causes", () => {
    const complete = makeDaily("2026-11-24", "0.01", []);
    expect(causesOf(complete)).toEqual([]);

    const partial = makeDaily("2026-11-25", "0.02", [
      heldCause("AAA"),
      carriedCause("BBB", "2026-11-23", 2),
    ]);
    expect(causesOf(partial)).toEqual([
      { asset: "AAA", reason: "held_at_cost", closeDay: null, ageDays: null },
      {
        asset: "BBB",
        reason: "carried_price",
        closeDay: "2026-11-23",
        ageDays: 2,
      },
    ]);
  });

  it("orders by partial day count with alphabetical tie-break and prefers held_at_cost on exact reason tie", () => {
    const rows = [
      makeDaily("2026-11-23", "0.01", [
        heldCause("TIE"),
        carriedCause("CARRIED", "2026-11-21", 2),
        heldCause("BETA"),
      ]),
      makeDaily("2026-11-24", "0.01", [
        carriedCause("TIE", "2026-11-23", 1),
        carriedCause("CARRIED", "2026-11-21", 3),
        heldCause("ALPHA"),
      ]),
      makeDaily("2026-11-25", "0.01", [
        carriedCause("CARRIED", "2026-11-24", 1),
      ]),
    ];

    expect(summarizeByAsset(rows, "2026-11-26")).toEqual([
      {
        asset: "CARRIED",
        days: 3,
        dominant: "carried_price",
        awaitingTodayClose: false,
      },
      {
        asset: "TIE",
        days: 2,
        dominant: "held_at_cost",
        awaitingTodayClose: false,
      },
      {
        asset: "ALPHA",
        days: 1,
        dominant: "held_at_cost",
        awaitingTodayClose: false,
      },
      {
        asset: "BETA",
        days: 1,
        dominant: "held_at_cost",
        awaitingTodayClose: false,
      },
    ]);
  });

  it("sets awaitingTodayClose only for 1-day carried price on today UTC", () => {
    const rows = [
      makeDaily("2026-11-25", "0.01", [
        carriedCause("YESTERDAY1", "2026-11-24", 1),
      ]),
      makeDaily("2026-11-26", "0.02", [
        carriedCause("TODAY1", "2026-11-25", 1),
        carriedCause("TODAY2", "2026-11-24", 2),
        heldCause("TODAYHELD"),
      ]),
    ];

    const summary = summarizeByAsset(rows, "2026-11-26");
    const byAsset = new Map(summary.map((entry) => [entry.asset, entry]));
    expect(byAsset.get("TODAY1")?.awaitingTodayClose).toBe(true);
    expect(byAsset.get("TODAY2")?.awaitingTodayClose).toBe(false);
    expect(byAsset.get("TODAYHELD")?.awaitingTodayClose).toBe(false);
    expect(byAsset.get("YESTERDAY1")?.awaitingTodayClose).toBe(false);
  });

  it("returns an empty summary when no day is partial", () => {
    const rows = [
      makeDaily("2026-11-25", "0.01", []),
      makeDaily("2026-11-26", "0.02", []),
    ];
    expect(summarizeByAsset(rows, "2026-11-26")).toEqual([]);
  });
});

describe("PerformanceSection tooltip and daily table", () => {
  const mixedOverview = buildOverview([
    makeDaily("2026-11-22", "0.01", []),
    makeDaily("2026-11-23", "-0.02", [
      heldCause("AAA"),
      carriedCause("BBB", "2026-11-22", 1),
      carriedCause("CCC", "2026-11-21", 2),
    ]),
    makeDaily("2026-11-24", "0.03", [
      heldCause("AAA"),
      carriedCause("BBB", "2026-11-23", 1),
      carriedCause("CCC", "2026-11-21", 3),
      heldCause("DDD"),
    ]),
    makeDaily("2026-11-25", "0.04", [
      heldCause("AAA"),
      carriedCause("BBB", "2026-11-24", 1),
      {
        asset: "CCC",
        reason: "carried_price",
        close_day: null,
        age_days: null,
      },
      heldCause("DDD"),
      carriedCause("EEE", "2026-11-23", 2),
    ]),
  ]);

  it("renders both reasons, English singular/plural forms, tooltip 3-asset cap, and full daily table", async () => {
    const user = userEvent.setup();
    render(<PerformanceSection overview={mixedOverview} />);

    await user.click(screen.getByRole("button", { name: "hover 2026-11-23" }));
    const tooltipThree = screen.getByTestId("mock-tooltip");
    expect(tooltipThree).toHaveTextContent("AAA: no price, valued at cost");
    expect(tooltipThree).toHaveTextContent(
      "BBB: price carried from Nov 22, 2026 (1 day)",
    );
    expect(tooltipThree).toHaveTextContent(
      "CCC: price carried from Nov 21, 2026 (2 days)",
    );
    expect(tooltipThree).not.toHaveTextContent("more asset");

    await user.click(screen.getByRole("button", { name: "hover 2026-11-24" }));
    const tooltipFour = screen.getByTestId("mock-tooltip");
    expect(tooltipFour).toHaveTextContent("1 more asset");
    expect(tooltipFour).not.toHaveTextContent("DDD");

    await user.click(screen.getByRole("button", { name: "hover 2026-11-25" }));
    const tooltipFive = screen.getByTestId("mock-tooltip");
    expect(tooltipFive).toHaveTextContent(
      "CCC: price carried from an earlier day",
    );
    expect(tooltipFive).toHaveTextContent("2 more assets");
    expect(tooltipFive).not.toHaveTextContent("DDD");
    expect(tooltipFive).not.toHaveTextContent("EEE");

    await user.click(screen.getByText("Show data table"));
    const table = screen.getByRole("region", {
      name: "Daily portfolio return (data)",
    });
    const bodyRows = within(table).getAllByRole("row").slice(1);
    expect(bodyRows[0]).toHaveTextContent("Full day");
    expect(within(bodyRows[0]).queryByRole("list")).toBeNull();

    expect(bodyRows[3]).toHaveTextContent("AAA: no price, valued at cost");
    expect(bodyRows[3]).toHaveTextContent(
      "BBB: price carried from Nov 24, 2026 (1 day)",
    );
    expect(bodyRows[3]).toHaveTextContent(
      "CCC: price carried from an earlier day",
    );
    expect(bodyRows[3]).toHaveTextContent("DDD: no price, valued at cost");
    expect(bodyRows[3]).toHaveTextContent(
      "EEE: price carried from Nov 23, 2026 (2 days)",
    );
    expect(bodyRows[3]).not.toHaveTextContent("more asset");
  });

  it("renders Indonesian tooltip cap and daily table labels", async () => {
    await i18next.changeLanguage("id");
    const user = userEvent.setup();
    render(<PerformanceSection overview={mixedOverview} />);

    await user.click(screen.getByRole("button", { name: "hover 2026-11-24" }));
    const tooltipFour = screen.getByTestId("mock-tooltip");
    expect(tooltipFour).toHaveTextContent(
      "AAA: tidak ada harga, dinilai harga beli",
    );
    expect(tooltipFour).toHaveTextContent(
      /BBB: harga terbawa dari .+ \(1 hari\)/,
    );
    expect(tooltipFour).toHaveTextContent(
      /CCC: harga terbawa dari .+ \(3 hari\)/,
    );
    expect(tooltipFour).toHaveTextContent("1 aset lain");

    await user.click(screen.getByRole("button", { name: "hover 2026-11-25" }));
    const tooltipFive = screen.getByTestId("mock-tooltip");
    expect(tooltipFive).toHaveTextContent(
      "CCC: harga terbawa dari hari sebelumnya",
    );
    expect(tooltipFive).toHaveTextContent("2 aset lain");

    await user.click(screen.getByText("Tampilkan tabel data"));
    const table = screen.getByRole("region", {
      name: "Imbal hasil harian portofolio (tabel data)",
    });
    const bodyRows = within(table).getAllByRole("row").slice(1);
    expect(bodyRows[3]).toHaveTextContent(
      "DDD: tidak ada harga, dinilai harga beli",
    );
    expect(bodyRows[3]).toHaveTextContent(
      /EEE: harga terbawa dari .+ \(2 hari\)/,
    );
  });
});

describe("PerformanceSection per-asset summary", () => {
  it("follows the selected period, shows dominant reason, order, today note, and hides when no partial days exist", async () => {
    const overview = buildOverview([
      makeDaily("2026-11-10", "0.01", [heldCause("OLDONLY")]),
      makeDaily("2026-11-11", "0.01", [heldCause("OLDONLY")]),
      makeDaily("2026-11-12", "0.01", [heldCause("OLDONLY")]),
      makeDaily("2026-11-24", "0.01", [
        heldCause("TIECOIN"),
        carriedCause("LATECOIN", "2026-11-22", 2),
      ]),
      makeDaily("2026-11-25", "0.01", [
        carriedCause("TIECOIN", "2026-11-24", 1),
        carriedCause("LATECOIN", "2026-11-23", 2),
      ]),
      makeDaily("2026-11-26", "0.02", [
        carriedCause("TODAYCOIN", "2026-11-25", 1),
        carriedCause("LATECOIN", "2026-11-24", 2),
      ]),
    ]);
    const user = userEvent.setup();
    render(<PerformanceSection overview={overview} onFix={vi.fn()} />);

    const summaryList = () =>
      screen.getByRole("list", { name: "Assets behind partial days" });
    const items = () => within(summaryList()).getAllByRole("listitem");

    expect(items().map((item) => item.textContent)).toEqual([
      expect.stringContaining(
        "LATECOIN3 partial days · mostly a price carried",
      ),
      expect.stringContaining(
        "OLDONLY3 partial days · mostly no price, valued at cost",
      ),
      expect.stringContaining(
        "TIECOIN2 partial days · mostly no price, valued at cost",
      ),
      expect.stringContaining(
        "TODAYCOIN1 partial day · mostly a price carried",
      ),
    ]);

    expect(items()[3]).toHaveTextContent(
      "Today's close is not in yet and arrives after the UTC day changes.",
    );
    expect(items()[0]).not.toHaveTextContent("Today's close is not in yet");
    expect(items()[2]).not.toHaveTextContent("Today's close is not in yet");

    await user.click(screen.getByRole("radio", { name: "7D" }));
    expect(items().map((item) => item.textContent)).toEqual([
      expect.stringContaining("LATECOIN3 partial days"),
      expect.stringContaining("TIECOIN2 partial days"),
      expect.stringContaining("TODAYCOIN1 partial day"),
    ]);
    expect(summaryList()).not.toHaveTextContent("OLDONLY");

    await user.click(screen.getByRole("radio", { name: "24H" }));
    expect(items().map((item) => item.textContent)).toEqual([
      expect.stringContaining("LATECOIN1 partial day"),
      expect.stringContaining("TODAYCOIN1 partial day"),
    ]);
  });

  it("hides the summary when the selected period has no partial days", async () => {
    const overview = buildOverview([
      makeDaily("2026-11-10", "0.01", [heldCause("OLDONLY")]),
      makeDaily("2026-11-25", "0.02", []),
      makeDaily("2026-11-26", "0.03", []),
    ]);
    const user = userEvent.setup();
    render(<PerformanceSection overview={overview} onFix={vi.fn()} />);

    expect(
      screen.getByRole("heading", { name: "Assets behind partial days" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: "7D" }));
    expect(
      screen.queryByRole("heading", { name: "Assets behind partial days" }),
    ).toBeNull();
  });

  it("renders Indonesian summary labels and today note", async () => {
    await i18next.changeLanguage("id");
    const overview = buildOverview([
      makeDaily("2026-11-26", "0.01", [
        carriedCause("TODAYCOIN", "2026-11-25", 1),
      ]),
    ]);
    render(<PerformanceSection overview={overview} onFix={vi.fn()} />);

    const list = screen.getByRole("list", {
      name: "Aset penyebab hari sebagian",
    });
    expect(list).toHaveTextContent(
      "1 hari sebagian · paling sering harga terbawa dari hari sebelumnya",
    );
    expect(list).toHaveTextContent("Close hari ini belum ada");
    expect(
      within(list).getByRole("button", { name: "Perbaiki TODAYCOIN" }),
    ).toHaveTextContent("Perbaiki");
  });
});
