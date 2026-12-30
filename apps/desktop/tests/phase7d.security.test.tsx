import { Component, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import i18next from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setAmountsHidden } from "@/app/privacy";
import { ForecastRisk } from "@/features/risk/ForecastRisk";
import type { ForecastAnchorDto, ForecastRiskDto } from "@/features/risk/api";
import forecastRiskSource from "@/features/risk/ForecastRisk.tsx?raw";
import enLocale from "@/locales/en/common.json";
import idLocale from "@/locales/id/common.json";
import { commands } from "./commands";

vi.mock("@/bindings", () => import("./commands"));

interface ErrorBoundaryState {
  caughtError: Error | null;
}

class TestErrorBoundary extends Component<
  {
    onError: (error: Error) => void;
    children: ReactNode;
  },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { caughtError: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { caughtError: error };
  }

  componentDidCatch(error: Error) {
    this.props.onError(error);
  }

  render() {
    if (this.state.caughtError !== null) {
      return (
        <div data-testid="render-crash">{this.state.caughtError.message}</div>
      );
    }
    return this.props.children;
  }
}

function makeForecastReport(
  overrides: Partial<ForecastRiskDto> = {},
): ForecastRiskDto {
  return {
    generated_at: "2026-12-21T02:00:00Z",
    forecast_count: 6,
    assets: [
      {
        asset: "AAA",
        model: "chronos3_tiny_zs",
        valid_from: "2026-12-21T00:00:00Z",
        valid_to: "2026-12-22T00:00:00Z",
        volatility_1d: "0.025",
        volatility_7d: "0.066",
        levels: [
          { level: 95, value_at_risk: "0.041", expected_shortfall: "0.055" },
          { level: 99, value_at_risk: "0.068", expected_shortfall: "0.082" },
        ],
        weight: "0.60",
        anchor: { state: "before_end", block_time: "2026-12-21T01:00:00Z" },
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
        asset: "AAA",
        verified_days: 5,
        days: [
          {
            day: "2026-12-20",
            forecast_volatility: "0.024",
            realized_volatility: "0.022",
            realized_return: "-0.010",
            value_at_risk: [{ level: 95, value: "0.040" }],
            breaches: [{ level: 95, breached: false }],
            anchor: {
              state: "before_end",
              block_time: "2026-12-20T01:00:00Z",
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
            mean_fz0: "-2.15",
            fz0_observations: 10,
          },
        ],
      },
    ],
    ...overrides,
  };
}

function renderForecastRisk(onError?: (error: Error) => void) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const content = (
    <QueryClientProvider client={client}>
      <ForecastRisk />
    </QueryClientProvider>
  );
  if (onError === undefined) {
    return render(content);
  }
  return render(
    <TestErrorBoundary onError={onError}>{content}</TestErrorBoundary>,
  );
}

const pluralSuffixPattern = /_(zero|one|two|few|many|other)$/;
const placeholderPattern = /\{\{([^}]+)\}\}/g;

function flattenDictionary(
  dictionary: object,
  prefix = "",
): Map<string, string> {
  const result = new Map<string, string>();
  for (const [key, value] of Object.entries(dictionary)) {
    const path = `${prefix}${key}`;
    if (typeof value === "object" && value !== null) {
      for (const [nestedKey, nestedValue] of flattenDictionary(
        value as object,
        `${path}.`,
      )) {
        result.set(nestedKey, nestedValue);
      }
    } else if (typeof value === "string") {
      result.set(path, value);
    }
  }
  return result;
}

function normalizedKeys(entries: Map<string, string>): Set<string> {
  return new Set(
    [...entries.keys()].map((key) => key.replace(pluralSuffixPattern, "")),
  );
}

function extractPlaceholders(template: string): string[] {
  return [...template.matchAll(placeholderPattern)]
    .map((match) => match[1].trim())
    .sort();
}

beforeEach(async () => {
  vi.resetAllMocks();
  setAmountsHidden(false);
  localStorage.clear();
  sessionStorage.clear();
  commands.getMarketRegime.mockResolvedValue(null);
  commands.getForecastRiskAttribution.mockResolvedValue({
    generated_at: "2026-12-21T02:00:00Z",
    portfolio: null,
    portfolio_unavailable: "not_computable",
  });
  await i18next.changeLanguage("en");
  localStorage.clear();
});

afterEach(async () => {
  setAmountsHidden(false);
  await i18next.changeLanguage("en");
  localStorage.clear();
  sessionStorage.clear();
});

describe("Phase 7d ForecastRisk UI security and business-logic invariants", () => {
  it("renders Chronos-3 Tiny in en and id locales only for exact chronos3_tiny_zs and preserves fallback model honesty", async () => {
    const mixedReport = makeForecastReport({
      assets: [
        {
          asset: "AAA",
          model: "chronos3_tiny_zs",
          valid_from: "2026-12-21T00:00:00Z",
          valid_to: "2026-12-22T00:00:00Z",
          volatility_1d: "0.025",
          volatility_7d: "0.066",
          levels: [],
          weight: "0.35",
          anchor: { state: "pending" },
        },
        {
          asset: "BBB",
          model: "ewma",
          valid_from: "2026-12-21T00:00:00Z",
          valid_to: "2026-12-22T00:00:00Z",
          volatility_1d: "0.040",
          volatility_7d: "0.105",
          levels: [],
          weight: "0.15",
          anchor: { state: "pending" },
        },
        {
          asset: "ETH",
          model: "garch11_t",
          valid_from: "2026-12-21T00:00:00Z",
          valid_to: "2026-12-22T00:00:00Z",
          volatility_1d: "0.030",
          volatility_7d: "0.080",
          levels: [],
          weight: "0.20",
          anchor: { state: "pending" },
        },
        {
          asset: "SOL",
          model: "har_rv",
          valid_from: "2026-12-21T00:00:00Z",
          valid_to: "2026-12-22T00:00:00Z",
          volatility_1d: "0.035",
          volatility_7d: "0.090",
          levels: [],
          weight: "0.15",
          anchor: { state: "pending" },
        },
        {
          asset: "ARB",
          model: "lightgbm_har",
          valid_from: "2026-12-21T00:00:00Z",
          valid_to: "2026-12-22T00:00:00Z",
          volatility_1d: "0.045",
          volatility_7d: "0.115",
          levels: [],
          weight: "0.10",
          anchor: { state: "pending" },
        },
        {
          asset: "NEWCOIN",
          model: "ewma_short_history",
          valid_from: "2026-12-21T00:00:00Z",
          valid_to: "2026-12-22T00:00:00Z",
          volatility_1d: "0.050",
          volatility_7d: null,
          levels: [],
          weight: "0.05",
          anchor: { state: "pending" },
        },
      ],
    });

    const cases: {
      language: "en" | "id";
      caption: string;
      shortHistoryLabel: string;
    }[] = [
      {
        language: "en",
        caption: "Forecast per coin",
        shortHistoryLabel: "EWMA (short history)",
      },
      {
        language: "id",
        caption: "Ramalan per koin",
        shortHistoryLabel: "EWMA (riwayat pendek)",
      },
    ];

    for (const localeCase of cases) {
      await i18next.changeLanguage(localeCase.language);
      commands.getForecastRisk.mockResolvedValueOnce(mixedReport);
      const view = renderForecastRisk();

      const assetTable = await screen.findByRole("region", {
        name: localeCase.caption,
      });
      const rows = within(assetTable).getAllByRole("row").slice(1);
      expect(rows).toHaveLength(6);

      expect(rows[0]).toHaveTextContent("AAA");
      expect(rows[0]).toHaveTextContent("Chronos-3 Tiny");
      expect(rows[1]).toHaveTextContent("BBB");
      expect(rows[1]).toHaveTextContent("EWMA");
      expect(rows[1]).not.toHaveTextContent("Chronos-3 Tiny");
      expect(rows[2]).toHaveTextContent("ETH");
      expect(rows[2]).toHaveTextContent("GARCH(1,1)");
      expect(rows[3]).toHaveTextContent("SOL");
      expect(rows[3]).toHaveTextContent("HAR-RV");
      expect(rows[4]).toHaveTextContent("ARB");
      expect(rows[4]).toHaveTextContent("LightGBM");
      expect(rows[5]).toHaveTextContent("NEWCOIN");
      expect(rows[5]).toHaveTextContent(localeCase.shortHistoryLabel);

      view.unmount();
    }
  });

  it("maps spoofed, excluded, case-variant, whitespace, nullish, XSS, and prototype-pollution model identifiers to the generic other label", async () => {
    const untrustedModels: string[] = [
      "chronos3_mini_cov_zs",
      "chronos3_mini_zs",
      "fhs_aci_chronos3_tiny_zs",
      "CHRONOS3_TINY_ZS",
      "chronos3_tiny_zs ",
      " chronos3_tiny_zs",
      "chronos3_tiny_zs\u0000",
      "chronos3_tiny",
      "__proto__",
      "constructor",
      "toString",
      "valueOf",
      "hasOwnProperty",
      "prototype",
      "",
      null as unknown as string,
      undefined as unknown as string,
      "<script>window.__pwn=1</script>",
      "<img src=x onerror=alert(1)>",
      "javascript:alert(1)",
      "{{chronos3_tiny_zs}}",
      "$t(risk.forecast.models.chronos3_tiny_zs)",
    ];

    const report = makeForecastReport({
      assets: untrustedModels.map((modelName, index) => ({
        asset: `COIN${String(index)}`,
        model: modelName,
        valid_from: "2026-12-21T00:00:00Z",
        valid_to: "2026-12-22T00:00:00Z",
        volatility_1d: "0.025",
        volatility_7d: "0.060",
        levels: [],
        weight: "0.01",
        anchor: { state: "pending" },
      })),
    });

    for (const check of [
      { language: "en" as const, expectedLabel: "Other model" },
      { language: "id" as const, expectedLabel: "Model lain" },
    ]) {
      await i18next.changeLanguage(check.language);
      commands.getForecastRisk.mockResolvedValueOnce(report);
      const view = renderForecastRisk();

      await waitFor(() => {
        expect(screen.getAllByText(check.expectedLabel)).toHaveLength(
          untrustedModels.length,
        );
      });

      expect(document.querySelectorAll("script")).toHaveLength(0);
      expect(document.querySelectorAll("img")).toHaveLength(0);
      expect(document.body.textContent).not.toContain("Chronos-3 Tiny");
      expect(document.body.textContent).not.toContain("window.__pwn");
      expect(document.body.textContent).not.toContain("javascript:alert");
      expect(document.body.textContent).not.toContain("[object Object]");
      expect(document.body.textContent).not.toContain("function toString");

      view.unmount();
    }
  });

  it("neutralizes XSS, HTML entities, javascript URLs, and i18n template injection across all rendered forecast text fields", async () => {
    const scriptPayload = "<script>window.__xss=1</script>";
    const imgPayload = "<img src=x onerror=alert(1)>";
    const entityPayload = "&lt;svg/onload=alert(2)&gt;";
    const jsUrlPayload = "javascript:alert(3)";
    const i18nTamperPayload = "$t(errors.kind.tampered)";
    const i18nModelPayload = "$t(risk.forecast.models.chronos3_tiny_zs)";
    const mustachePayload = "{{assets}}";

    commands.getForecastRisk.mockResolvedValueOnce(
      makeForecastReport({
        assets: [
          {
            asset: scriptPayload,
            model: "ewma",
            valid_from: "2026-12-21T00:00:00Z",
            valid_to: "2026-12-22T00:00:00Z",
            volatility_1d: "0.025",
            volatility_7d: null,
            levels: [],
            weight: "0.25",
            anchor: { state: "pending" },
          },
          {
            asset: imgPayload,
            model: "ewma",
            valid_from: "2026-12-21T00:00:00Z",
            valid_to: "2026-12-22T00:00:00Z",
            volatility_1d: "0.030",
            volatility_7d: null,
            levels: [],
            weight: "0.25",
            anchor: { state: "pending" },
          },
          {
            asset: jsUrlPayload,
            model: "ewma",
            valid_from: "2026-12-21T00:00:00Z",
            valid_to: "2026-12-22T00:00:00Z",
            volatility_1d: "0.035",
            volatility_7d: null,
            levels: [],
            weight: "0.25",
            anchor: { state: "pending" },
          },
          {
            asset: entityPayload,
            model: "ewma",
            valid_from: "2026-12-21T00:00:00Z",
            valid_to: "2026-12-22T00:00:00Z",
            volatility_1d: "0.040",
            volatility_7d: null,
            levels: [],
            weight: "0.25",
            anchor: { state: "pending" },
          },
        ],
        missing_assets: [mustachePayload, i18nTamperPayload],
        portfolio: {
          volatility_1d: "0.020",
          levels: [],
          covered_weight: "0.75",
          uncovered_assets: [i18nModelPayload, jsUrlPayload],
        },
        track_record: [
          {
            asset: "<iframe src='javascript:alert(4)'></iframe>",
            verified_days: 0,
            days: [],
            coverage: [],
          },
        ],
      }),
    );

    renderForecastRisk();

    await waitFor(() => {
      expect(screen.getByText(scriptPayload)).toBeInTheDocument();
    });

    expect(document.querySelectorAll("script")).toHaveLength(0);
    expect(document.querySelectorAll("img")).toHaveLength(0);
    expect(document.querySelectorAll("svg")).toHaveLength(0);
    expect(document.querySelectorAll("iframe")).toHaveLength(0);
    expect(document.querySelectorAll("a")).toHaveLength(0);

    expect(screen.getByText(imgPayload)).toBeInTheDocument();
    expect(screen.getByText(entityPayload)).toBeInTheDocument();
    expect(document.body.textContent).toContain(mustachePayload);
    expect(document.body.textContent).toContain(i18nTamperPayload);
    expect(document.body.textContent).toContain(i18nModelPayload);
    expect(document.body.textContent).not.toContain(
      "Ledger verification failed",
    );
    expect(document.body.textContent).not.toContain("Chronos-3 Tiny");
  });

  it("keeps en and id risk.forecast keys, interpolation placeholders, and model claims consistent without misleading copy", () => {
    const enForecast = flattenDictionary(enLocale.risk.forecast);
    const idForecast = flattenDictionary(idLocale.risk.forecast);

    expect(normalizedKeys(enForecast)).toEqual(normalizedKeys(idForecast));

    for (const [key, enText] of enForecast) {
      const normalized = key.replace(pluralSuffixPattern, "");
      const idText =
        idForecast.get(key) ?? idForecast.get(`${normalized}_other`);
      expect(idText).toBeDefined();
      expect(extractPlaceholders(enText)).toEqual(
        extractPlaceholders(idText ?? ""),
      );
    }

    const expectedModelKeys = [
      "chronos3_tiny_zs",
      "ewma",
      "ewma_short_history",
      "garch11_t",
      "har_rv",
      "lightgbm_har",
      "other",
    ].sort();

    expect(Object.keys(enLocale.risk.forecast.models).sort()).toEqual(
      expectedModelKeys,
    );
    expect(Object.keys(idLocale.risk.forecast.models).sort()).toEqual(
      expectedModelKeys,
    );

    expect(enLocale.risk.forecast.models.chronos3_tiny_zs).toBe(
      "Chronos-3 Tiny",
    );
    expect(idLocale.risk.forecast.models.chronos3_tiny_zs).toBe(
      "Chronos-3 Tiny",
    );

    for (const dictionary of [
      enLocale.risk.forecast.models,
      idLocale.risk.forecast.models,
    ]) {
      for (const [modelKey, label] of Object.entries(dictionary)) {
        expect(label.trim().length).toBeGreaterThan(0);
        expect(label).not.toMatch(/<[^>]+>/);
        expect(label).not.toMatch(/javascript:/i);
        expect(label).not.toMatch(/\{\{|\}\}/);
        if (modelKey !== "chronos3_tiny_zs") {
          expect(label).not.toMatch(/chronos|zero-shot|foundation/i);
        }
      }
    }

    for (const generalCopy of [
      enLocale.risk.forecast.title,
      enLocale.risk.forecast.description,
      idLocale.risk.forecast.title,
      idLocale.risk.forecast.description,
    ]) {
      expect(generalCopy).not.toMatch(/chronos|zero-shot|foundation/i);
    }
  });

  it("handles non-finite, empty, missing, and extreme high volatility values without crashing or leaking NaN or Infinity", async () => {
    commands.getForecastRisk.mockResolvedValueOnce(
      makeForecastReport({
        generated_at: "not-a-timestamp",
        assets: [
          {
            asset: "AAA",
            model: "chronos3_tiny_zs",
            valid_from: "2020-01-01T00:00:00Z",
            valid_to: "2020-01-02T00:00:00Z",
            volatility_1d: "NaN",
            volatility_7d: "Infinity",
            levels: [
              {
                level: 95,
                value_at_risk: "-Infinity",
                expected_shortfall: "bad",
              },
              {
                level: 99,
                value_at_risk: "",
                expected_shortfall: "   ",
              },
            ],
            weight: "NaN",
            anchor: { state: "pending" },
          },
          {
            asset: "VOLATILE",
            model: "ewma",
            valid_from: "2026-12-21T00:00:00Z",
            valid_to: "2026-12-22T00:00:00Z",
            volatility_1d: "1.25",
            volatility_7d: "2.50",
            levels: [],
            weight: null,
            anchor: { state: "pending" },
          },
        ],
        portfolio: {
          volatility_1d: "NaN",
          levels: [
            { level: 95, value_at_risk: "Infinity", expected_shortfall: "" },
          ],
          covered_weight: "-Infinity",
          uncovered_assets: [],
        },
        track_record: [
          {
            asset: "AAA",
            verified_days: 0,
            days: [
              {
                day: "2026-12-20",
                forecast_volatility: "NaN",
                realized_volatility: "Infinity",
                realized_return: "NaN",
                value_at_risk: [],
                breaches: [],
                anchor: { state: "pending" },
              },
            ],
            coverage: [
              {
                level: 95,
                observations: 10,
                violations: 0,
                kupiec_p_value: "NaN",
                christoffersen_p_value: "-Infinity",
                mean_fz0: null,
                fz0_observations: 0,
              },
            ],
          },
        ],
      }),
    );

    renderForecastRisk();

    const assetTable = await screen.findByRole("region", {
      name: "Forecast per coin",
    });
    expect(assetTable).toHaveTextContent("Chronos-3 Tiny");
    expect(assetTable).toHaveTextContent("125.0%");
    expect(assetTable).toHaveTextContent("250.0%");
    expect(document.body.textContent).not.toContain("NaN");
    expect(document.body.textContent).not.toContain("Infinity");
    expect(document.body.textContent).not.toContain("∞");
  });

  it("rejects negative volatility and out-of-range covered_weight instead of rendering impossible percentages", async () => {
    commands.getForecastRisk.mockResolvedValueOnce(
      makeForecastReport({
        assets: [
          {
            asset: "AAA",
            model: "chronos3_tiny_zs",
            valid_from: "2026-12-21T00:00:00Z",
            valid_to: "2026-12-22T00:00:00Z",
            volatility_1d: "-0.05",
            volatility_7d: "-0.12",
            levels: [
              {
                level: 95,
                value_at_risk: "-0.04",
                expected_shortfall: "-0.06",
              },
            ],
            weight: "0.50",
            anchor: { state: "pending" },
          },
        ],
        portfolio: {
          volatility_1d: "-0.03",
          levels: [],
          covered_weight: "1.50",
          uncovered_assets: [],
        },
        track_record: [],
      }),
    );

    renderForecastRisk();

    await screen.findByRole("region", { name: "Forecast per coin" });

    expect(document.body.textContent).not.toContain("−5.0%");
    expect(document.body.textContent).not.toContain("−12.0%");
    expect(document.body.textContent).not.toContain("−3.0%");
    expect(document.body.textContent).not.toContain("150.0%");
  });

  it("rejects negative-zero and subnormal negative strings in volatility, VaR, ES, and covered_weight without rendering minus zero", async () => {
    commands.getForecastRisk.mockResolvedValueOnce(
      makeForecastReport({
        assets: [
          {
            asset: "AAA",
            model: "chronos3_tiny_zs",
            valid_from: "2026-12-21T00:00:00Z",
            valid_to: "2026-12-22T00:00:00Z",
            volatility_1d: "-0",
            volatility_7d: "-0.0",
            levels: [
              {
                level: 95,
                value_at_risk: "-0.00",
                expected_shortfall: "-1e-500",
              },
              {
                level: 99,
                value_at_risk: "-0",
                expected_shortfall: "-1e-500",
              },
            ],
            weight: "0.50",
            anchor: { state: "pending" },
          },
        ],
        portfolio: {
          volatility_1d: "-1e-500",
          levels: [
            {
              level: 95,
              value_at_risk: "-0",
              expected_shortfall: "-0.0",
            },
          ],
          covered_weight: "-0",
          uncovered_assets: [],
        },
        track_record: [],
      }),
    );

    renderForecastRisk();

    await screen.findByRole("region", { name: "Forecast per coin" });

    expect(document.body.textContent).not.toContain("−0.0%");
    expect(document.body.textContent).not.toContain("-0.0%");
  });

  it("accepts valid coverage boundaries and negative FZ0 scores while rejecting octal, underscore, negative coverage, and forged anchor states", async () => {
    commands.getForecastRisk.mockResolvedValueOnce(
      makeForecastReport({
        assets: [
          {
            asset: "AAA",
            model: "chronos3_tiny_zs",
            valid_from: "2026-12-21T00:00:00Z",
            valid_to: "2026-12-22T00:00:00Z",
            volatility_1d: "0o10",
            volatility_7d: "1_000",
            levels: [
              {
                level: 95,
                value_at_risk: "   ",
                expected_shortfall: "0",
              },
            ],
            weight: "1",
            anchor: {
              state: "forged_state",
              block_time: "2026-12-21T01:00:00Z",
            } as unknown as ForecastAnchorDto,
          },
        ],
        portfolio: {
          volatility_1d: "0",
          levels: [],
          covered_weight: "1",
          uncovered_assets: [],
        },
      }),
    );

    const firstView = renderForecastRisk();
    const assetTable = await screen.findByRole("region", {
      name: "Forecast per coin",
    });
    const trackTable = screen.getByRole("region", {
      name: "Track record (last 90 days)",
    });

    expect(document.body.textContent).toContain("0.0%");
    expect(document.body.textContent).toContain("100.0%");
    expect(assetTable).not.toHaveTextContent("800.0%");
    expect(assetTable).not.toHaveTextContent("100,000.0%");
    expect(assetTable).toHaveTextContent("Not anchored yet");
    expect(assetTable).not.toHaveTextContent(/Anchored late/i);
    expect(trackTable).toHaveTextContent("−2.15 (10 days)");
    firstView.unmount();

    commands.getForecastRisk.mockResolvedValueOnce(
      makeForecastReport({
        portfolio: {
          volatility_1d: "0.021",
          levels: [],
          covered_weight: "-0.01",
          uncovered_assets: [],
        },
      }),
    );

    renderForecastRisk();
    await screen.findByRole("region", { name: "Forecast per coin" });
    expect(document.body.textContent).not.toContain("−1.0%");
  });

  it("survives malformed anchor timestamps, unknown anchor states, and invalid track-record dates without crashing", async () => {
    let caughtError: Error | null = null;
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    commands.getForecastRisk.mockResolvedValueOnce(
      makeForecastReport({
        assets: [
          {
            asset: "AAA",
            model: "chronos3_tiny_zs",
            valid_from: "2026-12-21T00:00:00Z",
            valid_to: "2026-12-22T00:00:00Z",
            volatility_1d: "0.025",
            volatility_7d: "0.066",
            levels: [],
            weight: "0.50",
            anchor: {
              state: "before_end",
              block_time: "not-a-valid-timestamp",
            },
          },
          {
            asset: "ETH",
            model: "ewma",
            valid_from: "2026-12-21T00:00:00Z",
            valid_to: "2026-12-22T00:00:00Z",
            volatility_1d: "0.030",
            volatility_7d: "0.070",
            levels: [],
            weight: "0.50",
            anchor: { state: "forged_state" } as unknown as ForecastAnchorDto,
          },
        ],
        track_record: [
          {
            asset: "AAA",
            verified_days: 1,
            days: [
              {
                day: "not-a-valid-day",
                forecast_volatility: "0.024",
                realized_volatility: "0.022",
                realized_return: "-0.010",
                value_at_risk: [],
                breaches: [],
                anchor: { state: "pending" },
              },
            ],
            coverage: [],
          },
        ],
      }),
    );

    renderForecastRisk((error) => {
      caughtError = error;
    });

    await waitFor(() => {
      const crashed = screen.queryByTestId("render-crash");
      const rendered = screen.queryByRole("region", {
        name: "Forecast per coin",
      });
      expect(crashed !== null || rendered !== null).toBe(true);
    });

    consoleErrorSpy.mockRestore();

    expect(caughtError).toBeNull();
    expect(
      screen.getByRole("region", { name: "Forecast per coin" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "Track record (last 90 days)" }),
    ).toBeInTheDocument();
  });

  it("rejects non-decimal numeric literals like hex and binary strings instead of formatting them as percentages", async () => {
    commands.getForecastRisk.mockResolvedValueOnce(
      makeForecastReport({
        assets: [
          {
            asset: "AAA",
            model: "chronos3_tiny_zs",
            valid_from: "2026-12-21T00:00:00Z",
            valid_to: "2026-12-22T00:00:00Z",
            volatility_1d: "0x10",
            volatility_7d: "0b101",
            levels: [],
            weight: "0.50",
            anchor: { state: "pending" },
          },
        ],
        track_record: [],
      }),
    );

    renderForecastRisk();

    const assetTable = await screen.findByRole("region", {
      name: "Forecast per coin",
    });

    expect(assetTable).not.toHaveTextContent("1,600.0%");
    expect(assetTable).not.toHaveTextContent("500.0%");
  });

  it("omits observation count when mean_fz0 is non-finite instead of rendering dash with days", async () => {
    commands.getForecastRisk.mockResolvedValueOnce(
      makeForecastReport({
        track_record: [
          {
            asset: "AAA",
            verified_days: 4,
            days: [],
            coverage: [
              {
                level: 95,
                observations: 4,
                violations: 0,
                kupiec_p_value: "0.50",
                christoffersen_p_value: "0.50",
                mean_fz0: "NaN",
                fz0_observations: 4,
              },
            ],
          },
        ],
      }),
    );

    renderForecastRisk();

    const trackTable = await screen.findByRole("region", {
      name: "Track record (last 90 days)",
    });

    expect(trackTable).not.toHaveTextContent("— (4 days)");
  });

  it("suppresses internal error messages, credentials, file paths, stack traces, and prototype-pollution error kinds", async () => {
    const errorPayloads: {
      error: unknown;
      expectedText: RegExp;
      forbiddenSnippets: string[];
    }[] = [
      {
        error: new Error(
          "postgres://ledger_ml:super_secret_pw@127.0.0.1:5432/ledger at C:\\Users\\admin\\ml_worker\\foundation.py:42\nTraceback (most recent call last)",
        ),
        expectedText: /an unknown error occurred/i,
        forbiddenSnippets: [
          "super_secret_pw",
          "foundation.py",
          "Traceback",
          "127.0.0.1",
        ],
      },
      {
        error: {
          kind: "internal",
          message:
            "Chronos3TinyPredictor failed loading /models/hf_secret_token_999",
          reason: null,
          seq: null,
          new_seq: null,
          retry_after_seconds: null,
          exchange_reason: null,
        },
        expectedText: /an internal error occurred/i,
        forbiddenSnippets: [
          "Chronos3TinyPredictor",
          "hf_secret_token_999",
          "/models/",
        ],
      },
      {
        error: {
          kind: "__proto__",
          message: "PROTO_INTERNAL_LEAK",
        },
        expectedText: /an unknown error occurred/i,
        forbiddenSnippets: ["PROTO_INTERNAL_LEAK"],
      },
      {
        error: {
          kind: "constructor",
          message: "CONSTRUCTOR_INTERNAL_LEAK",
        },
        expectedText: /an unknown error occurred/i,
        forbiddenSnippets: ["CONSTRUCTOR_INTERNAL_LEAK"],
      },
    ];

    for (const payload of errorPayloads) {
      commands.getForecastRisk.mockRejectedValueOnce(payload.error);
      const view = renderForecastRisk();

      await waitFor(() => {
        expect(screen.getByText(payload.expectedText)).toBeInTheDocument();
      });

      for (const snippet of payload.forbiddenSnippets) {
        expect(document.body.textContent).not.toContain(snippet);
      }

      view.unmount();
    }
  });

  it("never exposes USD amounts under normal or hidden-amounts mode and writes no forecast data to browser storage", async () => {
    commands.getForecastRisk.mockResolvedValue(makeForecastReport());
    renderForecastRisk();

    const assetTable = await screen.findByRole("region", {
      name: "Forecast per coin",
    });
    expect(assetTable).toHaveTextContent("Chronos-3 Tiny");
    expect(document.body.textContent).not.toMatch(/\$[\d,]+/);
    expect(document.body.textContent).not.toContain("USD");
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);

    setAmountsHidden(true);
    await waitFor(() => {
      expect(assetTable).toHaveTextContent("Chronos-3 Tiny");
    });

    expect(document.body.textContent).not.toMatch(/\$[\d,]+/);
    expect(document.body.textContent).not.toContain("USD");
    expect(sessionStorage.length).toBe(0);
    for (let index = 0; index < localStorage.length; index += 1) {
      const storageKey = localStorage.key(index);
      const storedValue =
        storageKey === null ? "" : (localStorage.getItem(storageKey) ?? "");
      expect(storedValue).not.toContain("chronos3_tiny_zs");
      expect(storedValue).not.toContain("AAA");
    }
  });

  it("contains no unsafe HTML sinks, dynamic code execution, open redirects, or plain-object model lookups in ForecastRisk", () => {
    expect(forecastRiskSource).not.toMatch(/dangerouslySetInnerHTML/);
    expect(forecastRiskSource).not.toMatch(/\binnerHTML\b|\bouterHTML\b/);
    expect(forecastRiskSource).not.toMatch(/\beval\s*\(|new\s+Function\s*\(/);
    expect(forecastRiskSource).not.toMatch(
      /window\.open|location\.href|javascript:/,
    );
    expect(forecastRiskSource).not.toMatch(/localStorage|sessionStorage/);
    expect(forecastRiskSource).toMatch(/new Map<string,\s*ModelKey>/);
  });
});
