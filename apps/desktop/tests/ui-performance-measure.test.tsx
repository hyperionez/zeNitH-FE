import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PerformanceSection } from "@/features/summary/PerformanceSection";
import type { PerformanceOverviewDto } from "@/features/summary/types";

vi.mock("recharts", () => ({
  Area: () => null,
  Bar: () => null,
  CartesianGrid: () => null,
  ComposedChart: ({
    data,
    onMouseDown,
    onMouseMove,
    children,
  }: {
    data: { day: string }[];
    onMouseDown?: (state: { activeLabel?: string }) => void;
    onMouseMove?: (state: { activeLabel?: string }) => void;
    children?: ReactNode;
  }) => (
    <div data-testid="mock-composed-chart">
      {data.map((point) => (
        <button
          key={point.day}
          type="button"
          onMouseDown={() => {
            onMouseDown?.({ activeLabel: point.day });
          }}
          onMouseMove={() => {
            onMouseMove?.({ activeLabel: point.day });
          }}
        >
          {point.day}
        </button>
      ))}
      {children}
    </div>
  ),
  ReferenceArea: ({ x1, x2 }: { x1?: string; x2?: string }) => (
    <div data-testid="reference-area" data-from={x1} data-to={x2} />
  ),
  ReferenceLine: () => null,
  Tooltip: () => null,
  XAxis: () => null,
  YAxis: () => null,
}));

const overview: PerformanceOverviewDto = {
  as_of: "2026-11-26T03:00:00Z",
  benchmark_asset: "BTC",
  value_now: "110000",
  held_at_cost: [],
  periods: [
    {
      period: "month",
      start: "2026-11-01T00:00:00Z",
      starts_at_inception: false,
      start_value: "104000",
      time_weighted_return: "0.06",
      benchmark_return: "0.04",
      excess_return: "0.02",
      change_usd: "6000",
      change_ratio: "0.06",
      net_flow_usd: "0",
      partial: false,
      held_at_cost: [],
      carried_prices: [],
    },
    {
      period: "week",
      start: "2026-11-20T00:00:00Z",
      starts_at_inception: false,
      start_value: "107000",
      time_weighted_return: "0.03",
      benchmark_return: "0.01",
      excess_return: "0.02",
      change_usd: "3000",
      change_ratio: "0.03",
      net_flow_usd: "0",
      partial: false,
      held_at_cost: [],
      carried_prices: [],
    },
  ],
  daily: [
    { day: "2026-11-21", value: "100000", daily_return: "0.1", partial: false },
    {
      day: "2026-11-22",
      value: "110000",
      daily_return: "-0.05",
      partial: false,
    },
    { day: "2026-11-23", value: "104500", daily_return: "0.02", partial: true },
  ],
};

beforeEach(async () => {
  localStorage.clear();
  await i18next.changeLanguage("en");
});

afterEach(() => {
  localStorage.clear();
});

describe("PerformanceSection range measure", () => {
  it("measures a single day, reversed range, clears with Clear and Escape, and resets on period change", async () => {
    const user = userEvent.setup();
    render(<PerformanceSection overview={overview} />);

    const day21 = screen.getByRole("button", { name: "2026-11-21" });
    const day23 = screen.getByRole("button", { name: "2026-11-23" });

    fireEvent.mouseDown(day21);
    fireEvent.pointerUp(window);
    expect(document.querySelector(".measure-pill")).toHaveTextContent("1 day");
    expect(document.querySelector(".measure-pill")).toHaveTextContent("+10.0%");

    fireEvent.mouseDown(day23);
    fireEvent.pointerUp(window);
    expect(document.querySelector(".measure-pill")).toHaveTextContent("3 days");
    expect(screen.getByTestId("reference-area")).toHaveAttribute(
      "data-from",
      "2026-11-21",
    );
    expect(screen.getByTestId("reference-area")).toHaveAttribute(
      "data-to",
      "2026-11-23",
    );

    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(document.querySelector(".measure-pill")).toBeNull();

    fireEvent.mouseDown(day23);
    fireEvent.mouseMove(day21);
    fireEvent.pointerUp(window);
    expect(document.querySelector(".measure-pill")).toHaveTextContent("3 days");
    expect(screen.getByTestId("reference-area")).toHaveAttribute(
      "data-from",
      "2026-11-21",
    );
    expect(screen.getByTestId("reference-area")).toHaveAttribute(
      "data-to",
      "2026-11-23",
    );

    fireEvent.keyDown(document, { key: "Escape" });
    expect(document.querySelector(".measure-pill")).toBeNull();

    fireEvent.mouseDown(day21);
    fireEvent.pointerUp(window);
    expect(document.querySelector(".measure-pill")).not.toBeNull();

    await user.click(screen.getByRole("radio", { name: "7D" }));
    expect(document.querySelector(".measure-pill")).toBeNull();
  });
});
