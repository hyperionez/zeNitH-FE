import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AnomalyReportDto,
  ForecastRiskAttributionDto,
  ForecastRiskDto,
  MarketRegimeDto,
} from "@/features/risk/api";
import { clearAll } from "@/app/notifications";
import { setAmountsHidden } from "@/app/privacy";
import { buildRegimeWindow } from "@/features/risk/regime";
import { commands as baseCommands } from "./commands";
import "./dialog";
import { renderAppAt } from "./render";

const phase7cMocks = vi.hoisted(() => ({
  getForecastRiskAttribution: vi.fn(),
  getMarketRegime: vi.fn(),
  getAnomalyReport: vi.fn(),
  confirmTransactionAnomaly: vi.fn(),
  unconfirmTransactionAnomaly: vi.fn(),
  listTransactionAnomalyConfirmations: vi.fn(),
}));

vi.mock("@/bindings", async () => {
  const mod = await import("./commands");
  return {
    commands: {
      ...mod.commands,
      ...phase7cMocks,
    },
  };
});

vi.mock("@tauri-apps/api/core", () => ({
  Channel: class {
    onmessage: ((message: unknown) => void) | null = null;
  },
}));

const slow = { timeout: 15_000 };

function baseForecast(): ForecastRiskDto {
  return {
    generated_at: "2026-12-19T02:00:00Z",
    forecast_count: 6,
    assets: [
      {
        asset: "BTC",
        model: "ewma",
        valid_from: "2026-12-19T00:00:00Z",
        valid_to: "2026-12-20T00:00:00Z",
        volatility_1d: "0.025",
        volatility_7d: "0.066",
        levels: [
          { level: 95, value_at_risk: "0.041", expected_shortfall: "0.055" },
          { level: 99, value_at_risk: "0.068", expected_shortfall: "0.082" },
        ],
        weight: "0.60",
        anchor: { state: "before_end", block_time: "2026-12-19T01:00:00Z" },
      },
    ],
    missing_assets: [],
    portfolio: {
      volatility_1d: "0.021",
      levels: [
        { level: 95, value_at_risk: "0.036", expected_shortfall: "0.048" },
        { level: 99, value_at_risk: "0.061", expected_shortfall: "0.075" },
      ],
      covered_weight: "0.80",
      uncovered_assets: [],
    },
    portfolio_unavailable: null,
    track_record: [
      {
        asset: "BTC",
        verified_days: 5,
        days: [
          {
            day: "2026-12-18",
            forecast_volatility: "0.024",
            realized_volatility: "0.022",
            realized_return: "-0.010",
            value_at_risk: [{ level: 95, value: "0.040" }],
            breaches: [{ level: 95, breached: false }],
            anchor: {
              state: "before_end",
              block_time: "2026-12-18T01:00:00Z",
            },
          },
        ],
        coverage: [
          {
            level: 95,
            observations: 10,
            violations: 1,
            kupiec_p_value: "0.42",
            christoffersen_p_value: "0.65",
            mean_fz0: null,
            fz0_observations: 0,
          },
        ],
      },
    ],
  };
}

function baseAttribution(
  overrides: Partial<ForecastRiskAttributionDto> = {},
): ForecastRiskAttributionDto {
  return {
    generated_at: "2026-12-19T02:00:00Z",
    portfolio: {
      correlation_source: "dynamic_snapshot",
      correlation_model: "lw_cc",
      correlation_as_of_date: "2026-12-19",
      correlation_fallback_reason: null,
      fhs_mode: "direct",
      volatility_covered_weight: "0.80",
      volatility_core_weight: "0.70",
      tail_covered_weight: "0.70",
      uncovered_volatility_assets: [],
      vol_only_short_history_assets: [],
      tail_counts: [
        { level: 95, tail_count: 25, sample_count: 500 },
        { level: 99, tail_count: 5, sample_count: 500 },
      ],
      asset_attributions: [
        {
          asset: "BTC",
          tier: "core",
          weight: "0.60",
          mctr: "0.025",
          component_vol: "0.015",
          vol_share: "0.75",
          component_es_95: "0.036",
          es_95_share: "0.75",
          component_es_99: "0.056",
          es_99_share: "0.75",
          btc_beta: "1.0",
        },
      ],
      effective_bets: {
        effective_bets: "1.80",
        risky_asset_count: 2,
        efficiency_ratio: "0.90",
        factor_shares: ["0.70", "0.30"],
      },
      btc_factor: {
        portfolio_beta: "0.95",
        systematic_volatility: "0.019",
        idiosyncratic_volatility: "0.008",
        r_squared: "0.82",
      },
    },
    portfolio_unavailable: null,
    ...overrides,
  };
}

function baseRegime(): MarketRegimeDto {
  return {
    generated_at: "2026-12-19T02:00:00Z",
    current: {
      as_of_date: "2026-12-19",
      asset: "BTC",
      method: "jump_model_k2",
      state_count: 2,
      state_label: "stress",
      stress_prob: "0.92",
      jump_penalty: "10.0",
    },
    history: [
      {
        as_of_date: "2026-12-19",
        asset: "BTC",
        method: "jump_model_k2",
        state_count: 2,
        state_label: "stress",
        stress_prob: "0.92",
        jump_penalty: "10.0",
      },
    ],
  };
}

function baseAnomalies(
  overrides: Partial<AnomalyReportDto> = {},
): AnomalyReportDto {
  return {
    generated_at: "2026-12-19T12:00:00Z",
    market_anomalies: [
      {
        asset: "BTC",
        day: "2026-12-18",
        signal: "abs_return",
        method: "dspot",
        observed_value: "0.114",
        threshold_zq: "0.072",
        target_q: "0.01",
        excess_ratio: "1.58",
        direction: "down",
      },
    ],
    transaction_anomalies: [
      {
        seq: 42,
        occurred_at: "2026-12-18T10:30:00Z",
        event_type: "BUY",
        asset: "BTC",
        layer: "rule",
        code: "excessive_fee",
        observed_value: "0.045",
        threshold_value: "0.02",
        top_feature: null,
        top_feature_percentile: null,
        peer_seq: null,
        confirmation: null,
      },
      {
        seq: 41,
        occurred_at: "2026-12-17T09:00:00Z",
        event_type: "BUY",
        asset: "ETH",
        layer: "ecod",
        code: "ecod_outlier",
        observed_value: "11.4",
        threshold_value: "9.8",
        top_feature: "notional_usd",
        top_feature_percentile: "0.0005",
        peer_seq: null,
        confirmation: null,
      },
    ],
    ecod_active_groups: ["trade_buy"],
    open_transaction_anomaly_count: 2,
    needs_reversal_count: 0,
    confirmed_valid_count: 0,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  clearAll();
  setAmountsHidden(false);
  localStorage.clear();
  sessionStorage.clear();
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.scrollTo = vi.fn();
  baseCommands.healthCheck.mockResolvedValue({
    status: "connected",
    detail: null,
  });
  baseCommands.ensureScheduledAnchor.mockResolvedValue({
    settings: null,
    signer: { env_file: null, state: "missing", address: null },
    demo: false,
    running: false,
    ledger_head_seq: 0,
    anchored_to_seq: 0,
    unanchored_events: 0,
    oldest_unanchored_at: null,
    next_due_at: null,
    due: null,
    last_batch: null,
    last_run: null,
    alarm: null,
  });
  baseCommands.getRiskReport.mockResolvedValue({
    through_day: "2026-12-19",
    risk_free_rate: "0",
    benchmark_asset: "BTC",
    forward: null,
    forward_undefined: null,
    historical_days: 0,
    historical_partial_days: 0,
    historical: null,
    historical_benchmark: null,
  });
  baseCommands.getStressTest.mockResolvedValue({
    through_day: "2026-12-19",
    benchmark_asset: "BTC",
    priced_value: "0",
    scenarios: [],
    historical_replay: null,
    unpriced_assets: [],
  });
  baseCommands.getAssetCorrelations.mockResolvedValue({
    effective_days: 0,
    through_day: "2026-12-19",
    assets: [],
    values: [],
    observations: [],
  });
  baseCommands.getForecastRisk.mockResolvedValue(baseForecast());
  phase7cMocks.getForecastRiskAttribution.mockResolvedValue(baseAttribution());
  phase7cMocks.getMarketRegime.mockResolvedValue(baseRegime());
  phase7cMocks.getAnomalyReport.mockResolvedValue(baseAnomalies());
  phase7cMocks.confirmTransactionAnomaly.mockResolvedValue({
    seq: 42,
    code: "excessive_fee",
    status: "confirmed_valid",
    note: null,
    created_at: "2026-12-19T12:05:00Z",
    updated_at: "2026-12-19T12:05:00Z",
  });
  phase7cMocks.unconfirmTransactionAnomaly.mockResolvedValue(true);
  phase7cMocks.listTransactionAnomalyConfirmations.mockResolvedValue([]);
});

afterEach(() => {
  setAmountsHidden(false);
  clearAll();
});

describe("Phase 7c UI security, privacy, and corrupt-DTO resilience", () => {
  it(
    "exposes zero USD amounts in risk attribution and anomaly panels including under Ctrl+H",
    async () => {
      renderAppAt("/risk");

      await waitFor(() => {
        expect(screen.getByText("#42")).toBeInTheDocument();
      }, slow);

      const anomalyScope = document.querySelector(".anomaly-panel-scope");
      const forecastScope = document.querySelector(".forecast-risk-scope");
      expect(anomalyScope).not.toBeNull();
      expect(forecastScope).not.toBeNull();

      for (const scope of [anomalyScope, forecastScope]) {
        if (scope === null) {
          throw new Error("expected risk panel container");
        }
        const clone = scope.cloneNode(true) as HTMLElement;
        for (const details of clone.querySelectorAll("details")) {
          details.remove();
        }
        const surfaceText = clone.textContent;
        expect(surfaceText).not.toMatch(/\$[\d,]+/);
        expect(surfaceText).not.toContain("USD");
      }

      setAmountsHidden(true);
      await waitFor(() => {
        expect(screen.getByText("#42")).toBeInTheDocument();
      }, slow);
      const afterHideRoot = document.querySelector(".anomaly-panel-scope");
      if (afterHideRoot === null) {
        throw new Error("expected anomaly panel container");
      }
      const afterHideClone = afterHideRoot.cloneNode(true) as HTMLElement;
      for (const details of afterHideClone.querySelectorAll("details")) {
        details.remove();
      }
      const afterHideText = afterHideClone.textContent;
      expect(afterHideText).not.toMatch(/\$[\d,]+/);
      expect(afterHideText).not.toContain("USD");
      expect(afterHideText).toContain("#42");
      expect(afterHideText).toContain("#41");
    },
    slow.timeout,
  );

  it(
    "neutralizes XSS and long non-ASCII symbols in attribution, regime, and anomaly panels",
    async () => {
      const xssAsset = "<img src=x onerror=alert(1)>";
      const longSymbol = `${"牛来".repeat(30)}_TOKEN_LONG_SYMBOL`;
      const xssNote = "<script>window.__pwn=1</script>verified";

      const defaultPortfolio = baseAttribution().portfolio;
      if (defaultPortfolio === null) {
        throw new Error("expected default portfolio attribution");
      }
      phase7cMocks.getForecastRiskAttribution.mockResolvedValue(
        baseAttribution({
          portfolio: {
            ...defaultPortfolio,
            uncovered_volatility_assets: [xssAsset, longSymbol],
            asset_attributions: [
              {
                asset: xssAsset,
                tier: "core",
                weight: "0.50",
                mctr: "0.02",
                component_vol: "0.01",
                vol_share: "0.50",
                component_es_95: "0.02",
                es_95_share: "0.50",
                component_es_99: null,
                es_99_share: null,
                btc_beta: "1.1",
              },
              {
                asset: longSymbol,
                tier: "short_history",
                weight: "0.50",
                mctr: "0.02",
                component_vol: "0.01",
                vol_share: "0.50",
                component_es_95: null,
                es_95_share: null,
                component_es_99: null,
                es_99_share: null,
                btc_beta: null,
              },
            ],
          },
        }),
      );
      phase7cMocks.getAnomalyReport.mockResolvedValue(
        baseAnomalies({
          transaction_anomalies: [
            {
              seq: 77,
              occurred_at: "2026-12-18T10:30:00Z",
              event_type: "BUY",
              asset: xssAsset,
              layer: "rule",
              code: "excessive_fee",
              observed_value: "0.05",
              threshold_value: "0.02",
              top_feature: null,
              top_feature_percentile: null,
              peer_seq: null,
              confirmation: {
                seq: 77,
                code: "excessive_fee",
                status: "needs_reversal",
                note: xssNote,
                created_at: "2026-12-18T11:00:00Z",
                updated_at: "2026-12-18T11:00:00Z",
              },
            },
          ],
          open_transaction_anomaly_count: 0,
          needs_reversal_count: 1,
          confirmed_valid_count: 0,
        }),
      );

      renderAppAt("/risk");

      await waitFor(() => {
        expect(screen.getAllByText(xssNote).length).toBeGreaterThan(0);
      }, slow);

      expect(document.querySelectorAll("script")).toHaveLength(0);
      expect(document.querySelectorAll("img")).toHaveLength(0);
      expect(screen.getAllByText(xssAsset).length).toBeGreaterThan(0);
      expect(screen.getAllByText(longSymbol).length).toBeGreaterThan(0);
    },
    slow.timeout,
  );

  it(
    "never leaks raw database secrets on failed confirmation mutation and keeps row unconfirmed",
    async () => {
      phase7cMocks.confirmTransactionAnomaly.mockRejectedValueOnce({
        kind: "db_unavailable",
        message: "FATAL password=hunter2_confirm_secret SELECT * FROM events",
        reason: null,
        seq: null,
        new_seq: null,
        retry_after_seconds: null,
        exchange_reason: null,
      });

      renderAppAt("/risk");

      await waitFor(() => {
        expect(screen.getByText("#42")).toBeInTheDocument();
      }, slow);

      const markValidBtn = screen.getByRole("button", {
        name: /#42.*valid|#42.*benar/i,
      });
      fireEvent.click(markValidBtn);

      await waitFor(() => {
        expect(screen.getByRole("alert")).toBeInTheDocument();
      }, slow);

      expect(document.body.textContent).not.toContain("hunter2_confirm_secret");
      expect(document.body.textContent).not.toContain("SELECT * FROM events");
      expect(
        screen.getByRole("button", { name: /#42.*valid|#42.*benar/i }),
      ).toBeInTheDocument();
    },
    slow.timeout,
  );

  it(
    "survives corrupt non-finite DTO fields in attribution without misinterpreting null efficiency as concentrated",
    async () => {
      const defaultPortfolio = baseAttribution().portfolio;
      if (defaultPortfolio === null) {
        throw new Error("expected default portfolio attribution");
      }
      phase7cMocks.getForecastRiskAttribution.mockResolvedValue(
        baseAttribution({
          portfolio: {
            ...defaultPortfolio,
            volatility_covered_weight: "NaN",
            volatility_core_weight: "Infinity",
            tail_covered_weight: "bad-number",
            effective_bets: {
              effective_bets: null,
              risky_asset_count: 3,
              efficiency_ratio: null,
              factor_shares: ["NaN", "-0.5", "Infinity"],
            },
            btc_factor: {
              portfolio_beta: "NaN",
              systematic_volatility: "Infinity",
              idiosyncratic_volatility: "bad",
              r_squared: "-0.8",
            },
          },
        }),
      );

      renderAppAt("/risk");

      await waitFor(() => {
        expect(screen.getByText("#42")).toBeInTheDocument();
      }, slow);

      const scope = document.querySelector(".forecast-risk-scope");
      expect(scope).not.toBeNull();
      const text = scope?.textContent ?? "";
      expect(text).not.toContain("NaN");
      expect(text).not.toContain("Infinity");
      expect(text).not.toMatch(/concentrated|terkonsentrasi/i);
    },
    slow.timeout,
  );

  it(
    "survives corrupt regime dates, out-of-range stress_prob, and unknown state_label without crashing",
    async () => {
      const corruptRegime = {
        generated_at: "2026-12-19T02:00:00Z",
        current: {
          as_of_date: "not-a-date",
          asset: "BTC",
          method: "jump_model_k2",
          state_count: 2,
          state_label: "unknown_panic",
          stress_prob: "NaN",
          jump_penalty: "Infinity",
        },
        history: [],
      } as unknown as MarketRegimeDto;

      expect(() =>
        buildRegimeWindow(corruptRegime, "2026-12-19"),
      ).not.toThrow();

      phase7cMocks.getMarketRegime.mockResolvedValueOnce(corruptRegime);
      renderAppAt("/risk");

      await waitFor(() => {
        expect(screen.getByText("#42")).toBeInTheDocument();
      }, slow);

      const scope = document.querySelector(".forecast-risk-scope");
      expect(scope).not.toBeNull();
      expect(scope?.textContent ?? "").not.toContain("NaN");
    },
    slow.timeout,
  );
});
