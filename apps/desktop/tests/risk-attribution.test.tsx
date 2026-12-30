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
import { beforeEach, describe, expect, it } from "vitest";
import type {
  PortfolioForecastDto,
  PortfolioRiskAttributionDto,
} from "@/features/risk/api";
import { fraction, tailCount } from "@/features/risk/attribution";
import { RiskAttributionPanel } from "@/features/risk/RiskAttributionPanel";

function renderWithRouter(
  forecast: PortfolioForecastDto,
  attribution: PortfolioRiskAttributionDto,
) {
  const root = createRootRoute({
    component: () => (
      <div>
        <RiskAttributionPanel forecast={forecast} attribution={attribution} />
        <Outlet />
      </div>
    ),
  });
  const index = createRoute({
    getParentRoute: () => root,
    path: "/",
    component: () => null,
  });
  const asset = createRoute({
    getParentRoute: () => root,
    path: "/assets/$symbol",
    component: () => null,
  });
  const router = createRouter({
    routeTree: root.addChildren([index, asset]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  return render(<RouterProvider router={router} />);
}

const fullForecast: PortfolioForecastDto = {
  volatility_1d: "0.032",
  levels: [
    { level: 95, value_at_risk: "0.048", expected_shortfall: "0.062" },
    { level: 99, value_at_risk: "0.078", expected_shortfall: "0.095" },
  ],
  covered_weight: "0.95",
  uncovered_assets: ["TINY"],
};

const fullAttribution: PortfolioRiskAttributionDto = {
  correlation_source: "dynamic_snapshot",
  correlation_model: "lw_cc",
  correlation_as_of_date: "2026-12-20",
  correlation_fallback_reason: "dcc_degenerate_a",
  fhs_mode: "direct",
  volatility_covered_weight: "0.95",
  volatility_core_weight: "0.80",
  tail_covered_weight: "0.80",
  uncovered_volatility_assets: ["TINY"],
  vol_only_short_history_assets: ["NEW"],
  tail_counts: [
    { level: 95, tail_count: 25, sample_count: 500 },
    { level: 99, tail_count: 5, sample_count: 500 },
  ],
  asset_attributions: [
    {
      asset: "BTC",
      tier: "core",
      weight: "0.50",
      mctr: "0.042",
      component_vol: "0.021",
      vol_share: "0.656",
      component_es_95: "0.050",
      es_95_share: "0.806",
      component_es_99: "0.080",
      es_99_share: "0.842",
      btc_beta: "1.0",
    },
    {
      asset: "HEDGE",
      tier: "core",
      weight: "0.20",
      mctr: "0.010",
      component_vol: "0.002",
      vol_share: "0.063",
      component_es_95: "-0.003",
      es_95_share: "-0.048",
      component_es_99: "-0.005",
      es_99_share: "-0.053",
      btc_beta: "-0.45",
    },
    {
      asset: "NEW",
      tier: "short_history",
      weight: "0.15",
      mctr: "0.060",
      component_vol: "0.009",
      vol_share: "0.281",
      component_es_95: null,
      es_95_share: null,
      component_es_99: null,
      es_99_share: null,
      btc_beta: "1.2",
    },
    {
      asset: "DUST",
      tier: "core",
      weight: "0.0002",
      mctr: "0.01",
      component_vol: "0.000002",
      vol_share: "0.0001",
      component_es_95: "0.00001",
      es_95_share: "0.0001",
      component_es_99: "0.00002",
      es_99_share: "0.0002",
      btc_beta: "0.5",
    },
  ],
  effective_bets: {
    effective_bets: "1.85",
    risky_asset_count: 4,
    efficiency_ratio: "0.4625",
    factor_shares: ["0.65", "0.20", "0.10", "0.05"],
  },
  btc_factor: {
    portfolio_beta: "0.88",
    systematic_volatility: "0.028",
    idiosyncratic_volatility: "0.015",
    r_squared: "0.78",
  },
};

beforeEach(async () => {
  await i18next.changeLanguage("en");
});

describe("RiskAttributionPanel", () => {
  it("computes attribution helpers cleanly", () => {
    expect(fraction("0.42")).toBeCloseTo(0.42);
    expect(fraction("-1.5")).toBe(1);
    expect(fraction(null)).toBe(0);
    expect(fraction("NaN")).toBe(0);
    expect(tailCount(fullAttribution.tail_counts, 99)?.tail_count).toBe(5);
    expect(tailCount(fullAttribution.tail_counts, 90)).toBeUndefined();
  });

  it("renders two scopes, small-tail warning, hedge, outside-tail, small positions, disclosure, and ES 95/99 toggle", async () => {
    const user = userEvent.setup();
    renderWithRouter(fullForecast, fullAttribution);

    await waitFor(() => {
      expect(
        screen.getByText(/Covariance: Ledoit-Wolf CC/i),
      ).toBeInTheDocument();
    });
    expect(
      screen.getByText(/automatically Ledoit-Wolf CC/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/95\.0% covered · ≥ 60d/)).toBeInTheDocument();
    expect(screen.getByText(/80\.0% covered · ≥ 281d/)).toBeInTheDocument();
    expect(
      screen.getByText(/99% tail sample: 5 of 500 days \(< 10\)/),
    ).toBeInTheDocument();

    expect(screen.getByText(/Moderate diversification/i)).toBeInTheDocument();
    expect(screen.getAllByText("0.88").length).toBeGreaterThanOrEqual(2);

    const table = screen.getByRole("region", {
      name: "Risk attribution by asset",
    });
    expect(table).toHaveTextContent("BTC");
    expect(table).toHaveTextContent("HEDGE");
    expect(table).toHaveTextContent("Hedge");
    expect(table).toHaveTextContent("Outside ≥ 281d");
    expect(table).toHaveTextContent("Short history");
    expect(table).not.toHaveTextContent("DUST");
    expect(table).toHaveTextContent(/1 smaller positions \(< 0\.05%\) hidden/i);

    const es95Button = screen.getByRole("button", { name: /ES 95%/i });
    const es99Button = screen.getByRole("button", { name: /ES 99%/i });
    expect(es95Button).toHaveAttribute("aria-pressed", "true");
    expect(es99Button).toHaveAttribute("aria-pressed", "false");
    await user.click(es99Button);
    expect(es99Button).toHaveAttribute("aria-pressed", "true");
    expect(table).toHaveTextContent("Component ES 99%");

    expect(
      screen.getByText(/2 assets outside full coverage/i),
    ).toBeInTheDocument();
    expect(screen.getAllByText("NEW").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("TINY")).toBeInTheDocument();
  });

  it("renders fallback notice, partial tail unavailable, disabled ES 99 toggle, and null ENB/BTC", async () => {
    const partialForecast: PortfolioForecastDto = {
      volatility_1d: "0.05",
      levels: [],
      covered_weight: "0.60",
      uncovered_assets: [],
    };
    const partialAttribution: PortfolioRiskAttributionDto = {
      correlation_source: "sample_fallback_90d",
      correlation_model: null,
      correlation_as_of_date: null,
      correlation_fallback_reason: null,
      fhs_mode: "direct",
      volatility_covered_weight: "0.60",
      volatility_core_weight: "0.00",
      tail_covered_weight: "0.00",
      uncovered_volatility_assets: [],
      vol_only_short_history_assets: ["NEW"],
      tail_counts: [],
      asset_attributions: [
        {
          asset: "NEW",
          tier: "short_history",
          weight: "0.60",
          mctr: "0.083",
          component_vol: "0.05",
          vol_share: "1.0",
          component_es_95: null,
          es_95_share: null,
          component_es_99: null,
          es_99_share: null,
          btc_beta: null,
        },
      ],
      effective_bets: null,
      btc_factor: null,
    };

    renderWithRouter(partialForecast, partialAttribution);

    await waitFor(() => {
      expect(
        screen.getByText(/temporarily using 90-day sample correlation/i),
      ).toBeInTheDocument();
    });
    expect(
      screen.getByText(/No coins with ≥ 281 days of history yet/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Unavailable — portfolio is all cash/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/BTC exposure cannot be computed yet/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /ES 99%/i })).toBeDisabled();
  });
});
