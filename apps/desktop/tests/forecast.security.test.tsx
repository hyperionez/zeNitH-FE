import { screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ForecastRiskDto } from "@/features/risk/api";
import { clearAll } from "@/app/notifications";
import { commands } from "./commands";
import "./dialog";
import { renderAppAt } from "./render";

vi.mock("@/bindings", () => import("./commands"));
vi.mock("@tauri-apps/api/core", () => ({
  Channel: class {
    onmessage: ((message: unknown) => void) | null = null;
  },
}));

const slow = { timeout: 15_000 };

function makeForecastReport(
  overrides: Partial<ForecastRiskDto> = {},
): ForecastRiskDto {
  return {
    generated_at: "2026-12-16T02:00:00Z",
    forecast_count: 6,
    assets: [
      {
        asset: "AAA",
        model: "ewma",
        valid_from: "2026-12-16T00:00:00Z",
        valid_to: "2026-12-17T00:00:00Z",
        volatility_1d: "0.025",
        volatility_7d: "0.066",
        levels: [
          { level: 95, value_at_risk: "0.041", expected_shortfall: "0.055" },
          { level: 99, value_at_risk: "0.068", expected_shortfall: "0.082" },
        ],
        weight: "0.60",
        anchor: { state: "before_end", block_time: "2026-12-16T01:00:00Z" },
      },
    ],
    missing_assets: [],
    portfolio: {
      volatility_1d: "0.021",
      levels: [
        { level: 95, value_at_risk: "0.036", expected_shortfall: "0.048" },
        { level: 99, value_at_risk: "0.061", expected_shortfall: "0.075" },
      ],
      covered_weight: "0.60",
      uncovered_assets: [],
    },
    portfolio_unavailable: null,
    track_record: [
      {
        asset: "AAA",
        verified_days: 1,
        days: [
          {
            day: "2026-12-15",
            forecast_volatility: "0.024",
            realized_volatility: "0.022",
            realized_return: "-0.010",
            value_at_risk: [{ level: 95, value: "0.040" }],
            breaches: [{ level: 95, breached: false }],
            anchor: {
              state: "before_end",
              block_time: "2026-12-15T01:00:00Z",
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
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  clearAll();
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
  commands.healthCheck.mockResolvedValue({ status: "connected", detail: null });
  commands.ensureScheduledAnchor.mockResolvedValue({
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
  commands.getRiskReport.mockResolvedValue({
    through_day: "2026-12-16",
    risk_free_rate: "0",
    benchmark_asset: "BTC",
    forward: null,
    forward_undefined: null,
    historical_days: 0,
    historical_partial_days: 0,
    historical: null,
    historical_benchmark: null,
  });
  commands.getStressTest.mockResolvedValue({
    through_day: "2026-12-16",
    benchmark_asset: "BTC",
    priced_value: "0",
    scenarios: [],
    historical_replay: null,
    unpriced_assets: [],
  });
  commands.getAssetCorrelations.mockResolvedValue({
    effective_days: 0,
    through_day: "2026-12-16",
    assets: [],
    values: [],
    observations: [],
  });
  commands.getForecastRisk.mockResolvedValue(makeForecastReport());
});

afterEach(() => {
  clearAll();
});

describe("forecast risk UI security", () => {
  it(
    "neutralizes XSS payloads and prototype-pollution model names without executing HTML",
    async () => {
      const xssAsset = "<img src=x onerror=alert(1)>";
      const xssModel = "<script>window.__xss=1</script>";
      commands.getForecastRisk.mockResolvedValueOnce(
        makeForecastReport({
          assets: [
            {
              asset: xssAsset,
              model: xssModel,
              valid_from: "2026-12-16T00:00:00Z",
              valid_to: "2026-12-17T00:00:00Z",
              volatility_1d: "0.025",
              volatility_7d: null,
              levels: [],
              weight: "0.50",
              anchor: { state: "pending" },
            },
            {
              asset: "BBB",
              model: "__proto__",
              valid_from: "2026-12-16T00:00:00Z",
              valid_to: "2026-12-17T00:00:00Z",
              volatility_1d: "0.030",
              volatility_7d: null,
              levels: [],
              weight: "0.50",
              anchor: {
                state: "after_end",
                block_time: "2026-12-17T02:00:00Z",
              },
            },
            {
              asset: "CCC",
              model: "constructor",
              valid_from: "2026-12-16T00:00:00Z",
              valid_to: "2026-12-17T00:00:00Z",
              volatility_1d: "0.040",
              volatility_7d: null,
              levels: [],
              weight: null,
              anchor: { state: "pending" },
            },
          ],
          missing_assets: ["<svg onload=alert(2)>"],
          portfolio: {
            volatility_1d: "0.020",
            levels: [],
            covered_weight: "1.0",
            uncovered_assets: ["<iframe src=javascript:alert(3)>"],
          },
          track_record: [
            {
              asset: xssAsset,
              verified_days: 0,
              days: [],
              coverage: [],
            },
          ],
        }),
      );

      renderAppAt("/risk");

      await waitFor(() => {
        expect(screen.getAllByText(xssAsset).length).toBeGreaterThan(0);
      }, slow);

      expect(document.querySelectorAll("script")).toHaveLength(0);
      expect(document.querySelectorAll("img")).toHaveLength(0);
      expect(document.querySelectorAll("iframe")).toHaveLength(0);
      expect(document.body.textContent).not.toContain("window.__xss");
      expect(document.body.textContent).not.toContain("[object Object]");
      expect(screen.getAllByText("Other model")).toHaveLength(3);
      expect(screen.getByText(/anchored late/i)).toBeInTheDocument();
      expect(
        screen.getByText(/does not prove it was made before the day started/i),
      ).toBeInTheDocument();
      expect(localStorage.length).toBe(0);
      expect(sessionStorage.length).toBe(0);
    },
    slow.timeout,
  );

  it(
    "never renders raw database or query error details returned by getForecastRisk",
    async () => {
      commands.getForecastRisk.mockRejectedValue({
        kind: "invalid_query",
        message:
          "password=hunter2_db_secret SELECT amount_usd FROM events WHERE id = 42",
        reason: null,
        seq: null,
        new_seq: null,
        retry_after_seconds: null,
        exchange_reason: null,
      });

      renderAppAt("/risk");

      await waitFor(() => {
        expect(
          screen.getByText(/the filter is not valid/i),
        ).toBeInTheDocument();
      }, slow);

      expect(document.body.textContent).not.toContain("hunter2_db_secret");
      expect(document.body.textContent).not.toContain("amount_usd");
      expect(document.body.textContent).not.toContain("SELECT");
    },
    slow.timeout,
  );

  it(
    "shows tampered error without leaking raw backend details",
    async () => {
      commands.getForecastRisk.mockRejectedValue({
        kind: "tampered",
        message: "forecast #7 salt=deadbeef SECRET_COLUMN_LEAK",
        reason: null,
        seq: 7,
        new_seq: null,
        retry_after_seconds: null,
        exchange_reason: null,
      });

      renderAppAt("/risk");

      await waitFor(() => {
        expect(
          screen.getByText(/ledger verification failed/i),
        ).toBeInTheDocument();
      }, slow);

      expect(document.body.textContent).not.toContain("deadbeef");
      expect(document.body.textContent).not.toContain("SECRET_COLUMN_LEAK");
    },
    slow.timeout,
  );
});
