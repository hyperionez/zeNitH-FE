import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import i18next from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ForecastRisk } from "@/features/risk/ForecastRisk";
import { commands } from "./commands";
import { renderAppAt } from "./render";

vi.mock("@/bindings", () => import("./commands"));

function renderForecastRisk() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ForecastRisk />
    </QueryClientProvider>,
  );
}

beforeEach(async () => {
  vi.resetAllMocks();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  await i18next.changeLanguage("en");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ForecastRisk", () => {
  it("shows a skeleton while loading", () => {
    commands.getForecastRisk.mockReturnValue(new Promise(() => undefined));
    const { container } = renderForecastRisk();
    expect(container.querySelector("[aria-hidden='true']")).not.toBeNull();
  });

  it("shows an error notice when getForecastRisk rejects", async () => {
    commands.getForecastRisk.mockRejectedValue(
      Object.assign(new Error("tampered"), { kind: "tampered" }),
    );
    renderForecastRisk();
    await waitFor(() => {
      expect(
        screen.getByText(/Ledger verification failed/i),
      ).toBeInTheDocument();
    });
  });

  it("shows empty state when forecast_count is zero", async () => {
    commands.getForecastRisk.mockResolvedValue({
      generated_at: "2026-12-16T10:00:00Z",
      forecast_count: 0,
      assets: [],
      missing_assets: [],
      portfolio: null,
      portfolio_unavailable: "empty_portfolio",
      track_record: [],
    });
    renderForecastRisk();
    expect(await screen.findByText(/No forecasts yet/i)).toBeInTheDocument();
  });

  it("shows no forecast today, missing assets, unavailable portfolio, and empty track record", async () => {
    commands.getForecastRisk.mockResolvedValue({
      generated_at: "2026-12-16T10:00:00Z",
      forecast_count: 6,
      assets: [],
      missing_assets: ["SOL", "AVAX"],
      portfolio: null,
      portfolio_unavailable: "not_computable",
      track_record: [],
    });
    renderForecastRisk();
    await waitFor(() => {
      expect(
        screen.getByText(/No forecast covers today yet/i),
      ).toBeInTheDocument();
    });
    expect(
      screen.getByText(/Portfolio VaR cannot be computed yet/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/No forecast for today: SOL and AVAX/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/The track record starts once the first forecast day/i),
    ).toBeInTheDocument();
  });

  it("shows portfolioEmpty copy when portfolio_unavailable is empty_portfolio", async () => {
    commands.getForecastRisk.mockResolvedValue({
      generated_at: "2026-12-16T10:00:00Z",
      forecast_count: 6,
      assets: [],
      missing_assets: [],
      portfolio: null,
      portfolio_unavailable: "empty_portfolio",
      track_record: [],
    });
    renderForecastRisk();
    await waitFor(() => {
      expect(
        screen.getByText(/No held coin has a forecast for today/i),
      ).toBeInTheDocument();
    });
  });

  it("renders portfolio figures, per-coin forecasts with anchor states, and track record", async () => {
    commands.getForecastRisk.mockResolvedValue({
      generated_at: "2026-12-16T10:00:00Z",
      forecast_count: 18,
      assets: [
        {
          asset: "BTC",
          model: "har_rv",
          valid_from: "2026-12-16T00:00:00Z",
          valid_to: "2026-12-17T00:00:00Z",
          volatility_1d: "0.031",
          volatility_7d: "0.082",
          levels: [
            {
              level: 95,
              value_at_risk: "0.045",
              expected_shortfall: "0.056",
            },
            {
              level: 99,
              value_at_risk: "0.072",
              expected_shortfall: "0.091",
            },
          ],
          weight: "0.5",
          anchor: {
            state: "before_end",
            block_time: "2026-12-16T03:15:00Z",
          },
        },
        {
          asset: "ETH",
          model: "garch11_t",
          valid_from: "2026-12-16T00:00:00Z",
          valid_to: "2026-12-17T00:00:00Z",
          volatility_1d: "0.044",
          volatility_7d: null,
          levels: [],
          weight: "0.3",
          anchor: {
            state: "after_end",
            block_time: "2026-12-17T01:00:00Z",
          },
        },
        {
          asset: "DOGE",
          model: "custom_experimental",
          valid_from: "2026-12-16T00:00:00Z",
          valid_to: "2026-12-17T00:00:00Z",
          volatility_1d: "0.065",
          volatility_7d: "0.15",
          levels: [],
          weight: null,
          anchor: { state: "pending" },
        },
      ],
      missing_assets: [],
      portfolio: {
        volatility_1d: "0.029",
        levels: [
          {
            level: 95,
            value_at_risk: "0.041",
            expected_shortfall: "0.053",
          },
          {
            level: 99,
            value_at_risk: "0.068",
            expected_shortfall: "0.084",
          },
        ],
        covered_weight: "0.8",
        uncovered_assets: ["SOL"],
      },
      portfolio_unavailable: null,
      track_record: [
        {
          asset: "BTC",
          verified_days: 4,
          days: [
            {
              day: "2026-12-15",
              forecast_volatility: "0.03",
              realized_volatility: "0.027",
              realized_return: "-0.015",
              value_at_risk: [{ level: 95, value: "0.045" }],
              breaches: [{ level: 95, breached: false }],
              anchor: {
                state: "before_end",
                block_time: "2026-12-15T05:00:00Z",
              },
            },
          ],
          coverage: [
            {
              level: 95,
              observations: 4,
              violations: 1,
              kupiec_p_value: "0.38",
              christoffersen_p_value: "0.61",
              mean_fz0: "-2.85",
              fz0_observations: 4,
            },
          ],
        },
      ],
    });

    renderForecastRisk();

    const assetTable = await screen.findByRole("region", {
      name: "Forecast per coin",
    });
    expect(assetTable).toHaveTextContent("BTC");
    expect(assetTable).toHaveTextContent("HAR-RV");
    expect(assetTable).toHaveTextContent("3.1%");
    expect(assetTable).toHaveTextContent("8.2%");
    expect(assetTable).toHaveTextContent("4.5%");
    expect(assetTable).toHaveTextContent("7.2%");
    expect(assetTable).toHaveTextContent("9.1%");
    expect(assetTable).toHaveTextContent("GARCH(1,1)");
    expect(assetTable).toHaveTextContent("Other model");
    expect(assetTable).toHaveTextContent("Not anchored yet");
    expect(assetTable).toHaveTextContent(/Anchored late/i);

    expect(
      screen.getByText(/Not covered by a forecast: SOL/i),
    ).toBeInTheDocument();
    expect(screen.getByText("80.0%")).toBeInTheDocument();

    const trackTable = screen.getByRole("region", {
      name: "Track record (last 90 days)",
    });
    expect(trackTable).toHaveTextContent("4 of 1");
    expect(trackTable).toHaveTextContent("1 of 4");
    expect(trackTable).toHaveTextContent("0.38");
    expect(trackTable).toHaveTextContent("0.61");
    expect(trackTable).toHaveTextContent("−2.85 (4 days)");
    expect(
      screen.getByText(/does not prove it was made before the day started/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/The FZ0 score rates VaR and ES together/i),
    ).toBeInTheDocument();
  });

  it("renders Chronos-3 Tiny label and VaR figures for chronos3_tiny_zs in English", async () => {
    commands.getForecastRisk.mockResolvedValue({
      generated_at: "2026-12-21T01:00:00Z",
      forecast_count: 12,
      assets: [
        {
          asset: "AAA",
          model: "chronos3_tiny_zs",
          valid_from: "2026-12-21T00:00:00Z",
          valid_to: "2026-12-22T00:00:00Z",
          volatility_1d: "0.028",
          volatility_7d: "0.074",
          levels: [
            {
              level: 95,
              value_at_risk: "0.043",
              expected_shortfall: "0.055",
            },
            {
              level: 99,
              value_at_risk: "0.069",
              expected_shortfall: "0.088",
            },
          ],
          weight: "0.6",
          anchor: {
            state: "before_end",
            block_time: "2026-12-21T02:30:00Z",
          },
        },
        {
          asset: "ETH",
          model: "fhs_aci_chronos3_tiny_zs",
          valid_from: "2026-12-21T00:00:00Z",
          valid_to: "2026-12-22T00:00:00Z",
          volatility_1d: "0.039",
          volatility_7d: "0.095",
          levels: [],
          weight: "0.4",
          anchor: { state: "pending" },
        },
      ],
      missing_assets: [],
      portfolio: {
        volatility_1d: "0.026",
        levels: [
          {
            level: 95,
            value_at_risk: "0.04",
            expected_shortfall: "0.052",
          },
          {
            level: 99,
            value_at_risk: "0.064",
            expected_shortfall: "0.081",
          },
        ],
        covered_weight: "1",
        uncovered_assets: [],
      },
      portfolio_unavailable: null,
      track_record: [],
    });

    renderForecastRisk();

    const assetTable = await screen.findByRole("region", {
      name: "Forecast per coin",
    });
    expect(assetTable).toHaveTextContent("Chronos-3 Tiny");
    expect(assetTable).not.toHaveTextContent("chronos3_tiny_zs");
    expect(assetTable).toHaveTextContent("2.8%");
    expect(assetTable).toHaveTextContent("7.4%");
    expect(assetTable).toHaveTextContent("4.3%");
    expect(assetTable).toHaveTextContent("6.9%");
    expect(assetTable).toHaveTextContent("8.8%");
    expect(assetTable).toHaveTextContent("Other model");
    expect(assetTable).not.toHaveTextContent("fhs_aci_chronos3_tiny_zs");
  });

  it("renders Chronos-3 Tiny label for chronos3_tiny_zs in Indonesian", async () => {
    await i18next.changeLanguage("id");
    commands.getForecastRisk.mockResolvedValue({
      generated_at: "2026-12-21T01:00:00Z",
      forecast_count: 12,
      assets: [
        {
          asset: "BBB",
          model: "chronos3_tiny_zs",
          valid_from: "2026-12-21T00:00:00Z",
          valid_to: "2026-12-22T00:00:00Z",
          volatility_1d: "0.051",
          volatility_7d: "0.125",
          levels: [
            {
              level: 95,
              value_at_risk: "0.078",
              expected_shortfall: "0.096",
            },
            {
              level: 99,
              value_at_risk: "0.114",
              expected_shortfall: "0.139",
            },
          ],
          weight: "0.5",
          anchor: {
            state: "before_end",
            block_time: "2026-12-21T02:30:00Z",
          },
        },
        {
          asset: "CCC",
          model: "fhs_aci_chronos3_tiny_zs",
          valid_from: "2026-12-21T00:00:00Z",
          valid_to: "2026-12-22T00:00:00Z",
          volatility_1d: "0.062",
          volatility_7d: null,
          levels: [],
          weight: "0.5",
          anchor: { state: "pending" },
        },
      ],
      missing_assets: [],
      portfolio: null,
      portfolio_unavailable: "not_computable",
      track_record: [],
    });

    renderForecastRisk();

    const assetTable = await screen.findByRole("region", {
      name: "Ramalan per koin",
    });
    expect(assetTable).toHaveTextContent("Chronos-3 Tiny");
    expect(assetTable).not.toHaveTextContent("chronos3_tiny_zs");
    expect(assetTable).toHaveTextContent("5,1%");
    expect(assetTable).toHaveTextContent("12,5%");
    expect(assetTable).toHaveTextContent("7,8%");
    expect(assetTable).toHaveTextContent("11,4%");
    expect(assetTable).toHaveTextContent("13,9%");
    expect(assetTable).toHaveTextContent("Model lain");
    expect(assetTable).not.toHaveTextContent("fhs_aci_chronos3_tiny_zs");
  });

  it("renders a dash without day count when mean_fz0 is non-finite", async () => {
    commands.getForecastRisk.mockResolvedValue({
      generated_at: "2026-12-21T01:00:00Z",
      forecast_count: 12,
      assets: [],
      missing_assets: [],
      portfolio: null,
      portfolio_unavailable: "empty_portfolio",
      track_record: [
        {
          asset: "BTC",
          verified_days: 4,
          days: [],
          coverage: [
            {
              level: 95,
              observations: 4,
              violations: 0,
              kupiec_p_value: "0.52",
              christoffersen_p_value: "0.74",
              mean_fz0: "NaN",
              fz0_observations: 4,
            },
          ],
        },
        {
          asset: "ETH",
          verified_days: 3,
          days: [],
          coverage: [
            {
              level: 95,
              observations: 3,
              violations: 0,
              kupiec_p_value: "0.61",
              christoffersen_p_value: "0.80",
              mean_fz0: "",
              fz0_observations: 3,
            },
          ],
        },
        {
          asset: "SOL",
          verified_days: 2,
          days: [],
          coverage: [
            {
              level: 95,
              observations: 2,
              violations: 0,
              kupiec_p_value: "0.70",
              christoffersen_p_value: "0.85",
              mean_fz0: "0",
              fz0_observations: 2,
            },
          ],
        },
      ],
    });

    renderForecastRisk();

    const trackTable = await screen.findByRole("region", {
      name: "Track record (last 90 days)",
    });
    const rows = within(trackTable).getAllByRole("row");
    const btcCells = within(rows[1]).getAllByRole("cell");
    const ethCells = within(rows[2]).getAllByRole("cell");
    const solCells = within(rows[3]).getAllByRole("cell");

    expect(btcCells[5]).toHaveTextContent("—");
    expect(btcCells[5]).not.toHaveTextContent("— (4 days)");
    expect(ethCells[5]).toHaveTextContent("—");
    expect(ethCells[5]).not.toHaveTextContent("— (3 days)");
    expect(solCells[5]).toHaveTextContent("0.00 (2 days)");
  });

  it("mounts as the first section on the /risk ForwardRisk tab", async () => {
    commands.getForecastRisk.mockResolvedValue({
      generated_at: "2026-12-16T10:00:00Z",
      forecast_count: 0,
      assets: [],
      missing_assets: [],
      portfolio: null,
      portfolio_unavailable: "empty_portfolio",
      track_record: [],
    });
    commands.getRiskReport.mockResolvedValue({
      through_day: "2026-12-15",
      risk_free_rate: "0",
      benchmark_asset: "BTC",
      forward: null,
      forward_undefined: "empty_portfolio",
      historical_days: 0,
      historical_partial_days: 0,
      historical: null,
      historical_benchmark: null,
    });
    commands.getStressTest.mockResolvedValue({
      through_day: "2026-12-15",
      benchmark_asset: "BTC",
      priced_value: "0",
      unpriced_assets: [],
      scenarios: [],
      historical_replay: null,
    });
    commands.getAssetCorrelations.mockResolvedValue({
      effective_days: 0,
      through_day: "2026-12-15",
      assets: [],
      values: [],
      observations: [],
    });
    commands.getMarketRegime.mockResolvedValue(null);
    commands.getAnomalyReport.mockResolvedValue({
      generated_at: "2026-12-16T10:00:00Z",
      market_anomalies: [],
      transaction_anomalies: [],
      ecod_active_groups: [],
      open_transaction_anomaly_count: 0,
      needs_reversal_count: 0,
      confirmed_valid_count: 0,
    });

    renderAppAt("/risk");
    await waitFor(
      () => {
        expect(
          screen.getByRole("heading", { name: "Model forecast for today" }),
        ).toBeInTheDocument();
      },
      { timeout: 10_000 },
    );
    expect(
      await screen.findByRole("heading", {
        name: "Anomalies & transaction verification",
      }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(/No forecasts yet/i, {}, { timeout: 10_000 }),
    ).toBeInTheDocument();
  });
});
