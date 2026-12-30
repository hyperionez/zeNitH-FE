import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearAll } from "@/app/notifications";
import { setAmountsHidden } from "@/app/privacy";
import {
  DataQualityCard,
  type FixRequest,
} from "@/features/summary/DataQualityCard";
import {
  CauseList,
  PartialAssetSummary,
} from "@/features/summary/PartialAssets";
import { PerformanceSection } from "@/features/summary/PerformanceSection";
import { causesOf, summarizeByAsset } from "@/features/summary/partialCauses";
import type {
  AssetCoverageDto,
  PerformanceOverviewDto,
} from "@/features/summary/types";
import bindingsSource from "../src/bindings.ts?raw";
import coinIdDialogSource from "../src/features/summary/CoinIdDialog.tsx?raw";
import dataQualityCardSource from "../src/features/summary/DataQualityCard.tsx?raw";
import partialAssetsSource from "../src/features/summary/PartialAssets.tsx?raw";
import partialCausesSource from "../src/features/summary/partialCauses.ts?raw";
import performanceSectionSource from "../src/features/summary/PerformanceSection.tsx?raw";
import summaryPageSource from "../src/features/summary/SummaryPage.tsx?raw";
import enCommon from "../src/locales/en/common.json";
import idCommon from "../src/locales/id/common.json";
import { commands, notConfigured } from "./commands";
import "./dialog";
import {
  backtest,
  emptyRefresh,
  marketSettings,
  marketSummary,
  marketValuation,
} from "./market-fixtures";
import { renderAppAt } from "./render";

vi.mock("@/bindings", () => import("./commands"));

type DailyPerformance = PerformanceOverviewDto["daily"][number];

function makeDaily(
  overrides: Omit<Partial<DailyPerformance>, "partial_causes"> & {
    partial_causes?: unknown;
  } = {},
): DailyPerformance {
  return {
    day: "2026-11-25",
    value: "84321.09",
    daily_return: "0.0125",
    partial: true,
    ...overrides,
  } as DailyPerformance;
}

function makeOverview(
  daily: DailyPerformance[],
  asOf = "2026-11-26T03:00:00Z",
): PerformanceOverviewDto {
  return {
    as_of: asOf,
    benchmark_asset: "BTC",
    value_now: "88421.73",
    held_at_cost: ["CCC"],
    periods: [
      {
        period: "month",
        start: "2026-10-27T00:00:00Z",
        starts_at_inception: false,
        start_value: "77319.44",
        change_usd: "11102.29",
        change_ratio: "0.1436",
        net_flow_usd: "4567.89",
        time_weighted_return: "0.0912",
        benchmark_return: "0.0420",
        excess_return: "0.0492",
        partial: true,
        held_at_cost: ["CCC"],
        carried_prices: [
          {
            asset: "AAA",
            close_day: "2026-11-24",
            age_days: 2,
          },
        ],
      },
    ],
    daily,
  };
}

function makeCoverage(
  overrides: Partial<AssetCoverageDto> & { asset: string },
): AssetCoverageDto {
  return {
    held: true,
    targeted: false,
    is_benchmark: false,
    source: "coingecko",
    coin_id: null,
    stored_close: null,
    stored_close_hour: null,
    first_close_day: null,
    last_close_day: null,
    missing_days: 0,
    status: "no_prices",
    ...overrides,
  };
}

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        gcTime: 0,
      },
    },
  });
}

function stubMatchMedia() {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: query.includes("prefers-reduced-motion: reduce"),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}

function assertNoForbiddenStrings(
  root: HTMLElement,
  forbidden: readonly string[],
) {
  const html = root.innerHTML;
  const text = root.textContent;
  for (const needle of forbidden) {
    expect(html, `HTML leaked forbidden token ${needle}`).not.toContain(needle);
    expect(text, `Text leaked forbidden token ${needle}`).not.toContain(needle);
  }
  for (const element of root.querySelectorAll("*")) {
    for (const attribute of element.attributes) {
      for (const needle of forbidden) {
        expect(
          attribute.value,
          `Attribute ${attribute.name} leaked forbidden token ${needle}`,
        ).not.toContain(needle);
      }
    }
  }
}

function resetMocks() {
  vi.resetAllMocks();
  commands.appVersion.mockResolvedValue("9.9.9-test");
  commands.getConnectionSettings.mockResolvedValue({
    host: "127.0.0.1",
    port: 5432,
    database: "ledger",
    user: "postgres",
    allow_remote: false,
    has_password: false,
  });
  commands.healthCheck.mockResolvedValue({
    status: "connected",
    detail: null,
  });
  commands.getSummary.mockRejectedValue(notConfigured);
  commands.listEvents.mockRejectedValue(notConfigured);
  commands.getEvent.mockRejectedValue(notConfigured);
  commands.verifyLedger.mockRejectedValue(notConfigured);
  commands.getValuation.mockRejectedValue(notConfigured);
  commands.refreshMarket.mockResolvedValue(emptyRefresh);
  commands.setCoinId.mockResolvedValue(marketSettings);
  commands.getMarketSettings.mockResolvedValue(marketSettings);
  commands.allocationBacktest.mockResolvedValue(backtest("104.2"));
  commands.getPerformanceOverview.mockRejectedValue(notConfigured);
  commands.getAssetMarketStats.mockResolvedValue([]);
  commands.getRebalancePlan.mockRejectedValue(notConfigured);
  commands.getPriceCoverage.mockResolvedValue([]);
  commands.getNews.mockResolvedValue({ articles: [], failed_sources: [] });
  commands.ensureScheduledBackup.mockRejectedValue(notConfigured);
  commands.getDemoStatus.mockResolvedValue({
    enabled: false,
    has_password: false,
  });
  commands.getAiSettings.mockResolvedValue({
    provider: "gemini",
    model: "test-model",
    fast_model: "test-fast-model",
    default_model: "test-default-model",
    default_fast_model: "test-default-fast-model",
    billing_tier: "free",
    has_api_key: false,
    rpm_saver: false,
    database_class: "demo",
    allowed_on_active_db: true,
    privacy_block_reason: null,
  });
  commands.getMcpLaunchInfo.mockResolvedValue({ executable_path: null });
  commands.countPendingProposalBatches.mockResolvedValue(0);
  commands.countOpenReconciliationFindings.mockResolvedValue(0);
  commands.getMarketRegime.mockResolvedValue(null);
  commands.listTransactionAnomalyConfirmations.mockResolvedValue([]);
}

beforeEach(async () => {
  resetMocks();
  stubMatchMedia();
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.scrollTo = vi.fn();
  setAmountsHidden(false);
  clearAll();
  localStorage.clear();
  sessionStorage.clear();
  await i18next.changeLanguage("en");
});

afterEach(() => {
  setAmountsHidden(false);
  clearAll();
  localStorage.clear();
  sessionStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("partial-day security: broken and malformed partial_causes payloads", () => {
  it("drops empty, whitespace-only, and non-string asset entries in partial_causes", () => {
    const daily = makeDaily({
      partial_causes: [
        { asset: "", reason: "held_at_cost", close_day: null, age_days: null },
        {
          asset: "   ",
          reason: "held_at_cost",
          close_day: null,
          age_days: null,
        },
        {
          asset: "\t\n  ",
          reason: "carried_price",
          close_day: "2026-11-24",
          age_days: 1,
        },
        {
          asset: null,
          reason: "held_at_cost",
          close_day: null,
          age_days: null,
        },
        {
          asset: undefined,
          reason: "held_at_cost",
          close_day: null,
          age_days: null,
        },
        {
          asset: 123,
          reason: "held_at_cost",
          close_day: null,
          age_days: null,
        },
        {
          asset: { symbol: "AAA" },
          reason: "held_at_cost",
          close_day: null,
          age_days: null,
        },
        {
          asset: ["AAA"],
          reason: "held_at_cost",
          close_day: null,
          age_days: null,
        },
        {
          asset: true,
          reason: "held_at_cost",
          close_day: null,
          age_days: null,
        },
        {
          asset: "  AAA  ",
          reason: "held_at_cost",
          close_day: null,
          age_days: null,
        },
      ],
    });

    expect(causesOf(daily)).toEqual([
      {
        asset: "AAA",
        reason: "held_at_cost",
        closeDay: null,
        ageDays: null,
      },
    ]);
  });

  it("rejects unknown, spoofed, non-string, and prototype-pollution reason values without polluting prototypes", () => {
    const hostileReasons: unknown[] = [
      "unknown_reason",
      "HeldAtCost",
      "CARRIED_PRICE",
      "",
      null,
      undefined,
      42,
      {},
      "__proto__",
      "constructor",
      "toString",
      "hasOwnProperty",
      "valueOf",
    ];

    const daily = makeDaily({
      partial_causes: hostileReasons.map((reason, index) => ({
        asset: `TOK${String(index)}`,
        reason,
        close_day: "2026-11-24",
        age_days: 2,
      })),
    });

    expect(causesOf(daily)).toEqual([]);

    const prototypeAssetDaily = makeDaily({
      day: "2026-11-26",
      partial_causes: [
        {
          asset: "__proto__",
          reason: "held_at_cost",
          close_day: null,
          age_days: null,
        },
        {
          asset: "constructor",
          reason: "carried_price",
          close_day: "2026-11-25",
          age_days: 1,
        },
        {
          asset: "toString",
          reason: "held_at_cost",
          close_day: null,
          age_days: null,
        },
        {
          asset: "hasOwnProperty",
          reason: "carried_price",
          close_day: "2026-11-25",
          age_days: 1,
        },
      ],
    });

    const summary = summarizeByAsset([prototypeAssetDaily], "2026-11-26");
    expect(summary).toHaveLength(4);
    expect(Object.prototype).not.toHaveProperty("held");
    expect(Object.prototype).not.toHaveProperty("carried");
  });

  it("rejects malformed and impossible calendar close_day values without rendering dashes or rolled-over dates", () => {
    const invalidDates: unknown[] = [
      "not-a-date",
      "9999-99-99",
      "2026-02-31",
      "2026-02-29",
      "2025-02-29",
      "2026-04-31",
      "2026-13-01",
      "2026-00-10",
      "0000-00-00",
      "",
      null,
      undefined,
      20261124,
      {},
    ];

    const daily = makeDaily({
      partial_causes: [
        ...invalidDates.map((closeDay, index) => ({
          asset: `DATE${String(index)}`,
          reason: "carried_price",
          close_day: closeDay,
          age_days: 2,
        })),
        {
          asset: "LEAP",
          reason: "carried_price",
          close_day: "2024-02-29",
          age_days: 2,
        },
      ],
    });

    const parsed = causesOf(daily);
    const invalidParsed = parsed.filter((cause) => cause.asset !== "LEAP");
    expect(invalidParsed).toHaveLength(invalidDates.length);
    for (const cause of invalidParsed) {
      expect(
        cause.closeDay,
        `expected invalid close_day for ${cause.asset} to sanitize to null`,
      ).toBeNull();
    }
    const leapEntry = parsed.find((cause) => cause.asset === "LEAP");
    expect(leapEntry).toEqual({
      asset: "LEAP",
      reason: "carried_price",
      closeDay: "2024-02-29",
      ageDays: 2,
    });

    const { container } = render(<CauseList causes={invalidParsed} />);
    expect(container.textContent).not.toContain("—");
    expect(container.textContent).not.toContain("Mar 3, 2026");
    expect(container.textContent).not.toContain("Mar 1, 2026");
    expect(container.textContent).not.toContain("May 1, 2026");
    expect(
      screen.getAllByText(/price carried from an earlier day/),
    ).toHaveLength(invalidDates.length);
  });

  it("sanitizes negative, zero, non-finite, fractional, extreme, and non-number age_days values", () => {
    const invalidAges: unknown[] = [
      -1,
      -999,
      0,
      -0,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      1.5,
      0.25,
      "5",
      null,
      undefined,
      1e308,
      {},
    ];

    const daily = makeDaily({
      partial_causes: [
        ...invalidAges.map((ageDays, index) => ({
          asset: `AGE${String(index)}`,
          reason: "carried_price",
          close_day: "2026-11-24",
          age_days: ageDays,
        })),
        {
          asset: "VALID",
          reason: "carried_price",
          close_day: "2026-11-24",
          age_days: 2,
        },
      ],
    });

    const parsed = causesOf(daily);
    const invalidParsed = parsed.filter((cause) => cause.asset !== "VALID");
    expect(invalidParsed).toHaveLength(invalidAges.length);
    for (const cause of invalidParsed) {
      expect(cause.ageDays).toBeNull();
    }
    const validEntry = parsed.find((cause) => cause.asset === "VALID");
    expect(validEntry).toEqual({
      asset: "VALID",
      reason: "carried_price",
      closeDay: "2026-11-24",
      ageDays: 2,
    });

    render(<CauseList causes={invalidParsed} />);
    expect(
      screen.getAllByText(/price carried from an earlier day/),
    ).toHaveLength(invalidAges.length);
  });

  it("handles missing, null, non-array, and null-containing partial_causes without throwing", () => {
    const omittedDaily: DailyPerformance = {
      day: "2026-11-20",
      value: "81000.00",
      daily_return: "0.01",
      partial: true,
    };
    const nullFieldDaily = makeDaily({
      day: "2026-11-21",
      partial_causes: null,
    });
    const objectFieldDaily = makeDaily({
      day: "2026-11-22",
      partial_causes: { asset: "AAA", reason: "held_at_cost" },
    });
    const stringFieldDaily = makeDaily({
      day: "2026-11-23",
      partial_causes: "BTC",
    });
    const numberFieldDaily = makeDaily({
      day: "2026-11-24",
      partial_causes: 99,
    });
    const mixedEntriesDaily = makeDaily({
      day: "2026-11-25",
      partial_causes: [
        null,
        undefined,
        42,
        "AAA",
        {
          asset: "SAFE",
          reason: "held_at_cost",
          close_day: null,
          age_days: null,
        },
      ],
    });
    const sparseEntries: unknown[] = new Array(3);
    sparseEntries[2] = {
      asset: "SPARSE",
      reason: "held_at_cost",
      close_day: null,
      age_days: null,
    };
    const nullPrototypeEntry = Object.assign(
      Object.create(null) as Record<string, unknown>,
      {
        asset: "NULLPROTO",
        reason: "held_at_cost",
        close_day: null,
        age_days: null,
      },
    );
    const nonPlainEntriesDaily = makeDaily({
      day: "2026-11-26",
      partial_causes: [
        ...sparseEntries,
        new Date("2026-11-25T00:00:00Z"),
        /BTC/,
        new Map([["asset", "MAP"]]),
        ["AAA", "held_at_cost"],
        nullPrototypeEntry,
      ],
    });

    expect(() => causesOf(omittedDaily)).not.toThrow();
    expect(causesOf(omittedDaily)).toEqual([]);

    expect(() => causesOf(nullFieldDaily)).not.toThrow();
    expect(causesOf(nullFieldDaily)).toEqual([]);

    expect(() => causesOf(objectFieldDaily)).not.toThrow();
    expect(causesOf(objectFieldDaily)).toEqual([]);

    expect(() => causesOf(stringFieldDaily)).not.toThrow();
    expect(causesOf(stringFieldDaily)).toEqual([]);

    expect(() => causesOf(numberFieldDaily)).not.toThrow();
    expect(causesOf(numberFieldDaily)).toEqual([]);

    expect(() => causesOf(mixedEntriesDaily)).not.toThrow();
    expect(causesOf(mixedEntriesDaily)).toEqual([
      {
        asset: "SAFE",
        reason: "held_at_cost",
        closeDay: null,
        ageDays: null,
      },
    ]);

    expect(() => causesOf(nonPlainEntriesDaily)).not.toThrow();
    expect(causesOf(nonPlainEntriesDaily)).toEqual([
      {
        asset: "SPARSE",
        reason: "held_at_cost",
        closeDay: null,
        ageDays: null,
      },
      {
        asset: "NULLPROTO",
        reason: "held_at_cost",
        closeDay: null,
        ageDays: null,
      },
    ]);

    const overview = makeOverview([
      omittedDaily,
      nullFieldDaily,
      objectFieldDaily,
      stringFieldDaily,
      numberFieldDaily,
      mixedEntriesDaily,
      nonPlainEntriesDaily,
    ]);
    expect(() => {
      render(<PerformanceSection overview={overview} />);
    }).not.toThrow();
    expect(screen.getByText("SAFE")).toBeInTheDocument();
    expect(screen.getByText("SPARSE")).toBeInTheDocument();
    expect(screen.getByText("NULLPROTO")).toBeInTheDocument();
  });
});

describe("partial-day security: abusive asset names, XSS, i18n injection, CSS selector safety, and duplicates", () => {
  it("handles 1,500-character asset names without crashing across partial summary and Fix flow", async () => {
    const longAsset = "A".repeat(1500);
    const overview = makeOverview([
      makeDaily({
        day: "2026-11-25",
        partial_causes: [
          {
            asset: longAsset,
            reason: "held_at_cost",
            close_day: null,
            age_days: null,
          },
        ],
      }),
    ]);

    const onFix = vi.fn();
    render(<PerformanceSection overview={overview} onFix={onFix} />);

    const fixButton = screen.getByRole("button", {
      name: `Fix ${longAsset}`,
    });
    await userEvent.setup().click(fixButton);
    expect(onFix).toHaveBeenCalledWith(longAsset);

    commands.getPriceCoverage.mockResolvedValue([
      makeCoverage({ asset: "ETH", status: "ok" }),
    ]);
    const queryClient = createTestQueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <DataQualityCard
          onFixed={vi.fn()}
          fixRequest={{ asset: longAsset, sequence: 1 }}
        />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole("dialog", {
          name: `Choose the coin for ${longAsset}`,
        }),
      ).toBeInTheDocument();
    });
  });

  it("renders XSS markup, javascript URLs, and i18n interpolation payloads strictly as literal text", async () => {
    const payloads = [
      "<script>alert(1)</script>",
      "<img src=x onerror=alert(1)>",
      "javascript:alert(1)",
      "{{asset}}",
      "$t(summary.kpi.cash)",
      "$t(events.record.save)",
      "$t(common.save)",
    ];

    const daily = makeDaily({
      day: "2026-11-25",
      partial_causes: payloads.map((payload) => ({
        asset: payload,
        reason: "held_at_cost",
        close_day: null,
        age_days: null,
      })),
    });

    const user = userEvent.setup();
    render(
      <PerformanceSection overview={makeOverview([daily])} onFix={vi.fn()} />,
    );

    expect(document.querySelectorAll("script, img, iframe")).toHaveLength(0);
    for (const anchor of document.querySelectorAll("a[href]")) {
      expect(anchor.getAttribute("href")).not.toMatch(/^javascript:/i);
    }

    for (const payload of payloads) {
      expect(screen.getByText(payload)).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: `Fix ${payload}` }),
      ).toBeInTheDocument();
    }

    await user.click(screen.getByText("Show data table"));
    for (const payload of payloads) {
      expect(
        screen.getByText(`${payload}: no price, valued at cost`),
      ).toBeInTheDocument();
    }

    const summaryList = screen.getByRole("list", {
      name: "Assets behind partial days",
    });
    expect(summaryList.textContent).not.toContain("Cash");
    expect(summaryList.textContent).not.toContain("Save");

    const tooltipView = render(
      <CauseList causes={causesOf(daily)} limit={3} />,
    );
    expect(tooltipView.container.querySelectorAll("script, img")).toHaveLength(
      0,
    );
    expect(
      within(tooltipView.container).getByText(
        "<script>alert(1)</script>: no price, valued at cost",
      ),
    ).toBeInTheDocument();
    expect(
      within(tooltipView.container).getByText("4 more assets"),
    ).toBeInTheDocument();

    commands.getPriceCoverage.mockResolvedValue([
      makeCoverage({ asset: "ETH", status: "ok" }),
    ]);
    const queryClient = createTestQueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <DataQualityCard
          onFixed={vi.fn()}
          fixRequest={{ asset: "$t(summary.kpi.cash)", sequence: 1 }}
        />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole("dialog", {
          name: "Choose the coin for $t(summary.kpi.cash)",
        }),
      ).toBeInTheDocument();
    });
    expect(document.querySelectorAll("script, img, iframe")).toHaveLength(0);
  });

  it("keeps Fix button row lookup immune to CSS selector characters and selector injection", async () => {
    const selectorPayloads = [
      'BTC"]',
      'BTC", [data-asset="ETH',
      '\\"',
      ", li:first-child",
      "A'B\"C\\D]E[F=G:H#I.J K>L+M~N,O(P)\nQ\0R",
    ];

    const coverage: AssetCoverageDto[] = [
      makeCoverage({ asset: "ETH", status: "no_prices" }),
      ...selectorPayloads.slice(0, 3).map((payload) =>
        makeCoverage({
          asset: payload,
          status: "no_prices",
        }),
      ),
    ];
    commands.getPriceCoverage.mockResolvedValue(coverage);

    const queryClient = createTestQueryClient();
    const scrollSpy = vi.spyOn(Element.prototype, "scrollIntoView");

    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <DataQualityCard onFixed={vi.fn()} />
      </QueryClientProvider>,
    );

    await screen.findByText("ETH");

    for (let index = 0; index < selectorPayloads.length; index += 1) {
      const payload = selectorPayloads[index];
      const nextRequest: FixRequest = { asset: payload, sequence: index + 1 };
      scrollSpy.mockClear();

      expect(() => {
        rerender(
          <QueryClientProvider client={queryClient}>
            <DataQualityCard onFixed={vi.fn()} fixRequest={nextRequest} />
          </QueryClientProvider>,
        );
      }).not.toThrow();

      await waitFor(() => {
        const openDialogs = Array.from(
          document.querySelectorAll<HTMLDialogElement>("dialog[open]"),
        );
        expect(openDialogs).toHaveLength(1);
        expect(openDialogs[0]).toHaveAccessibleName(
          `Choose the coin for ${payload}`,
        );
      });

      expect(
        screen.queryByRole("dialog", { name: "Choose the coin for ETH" }),
      ).not.toBeInTheDocument();

      const scrolledElements = scrollSpy.mock.contexts as HTMLElement[];
      expect(scrolledElements).toHaveLength(1);
      expect(scrolledElements[0].dataset.asset).toBe(payload);

      const activeDialog =
        document.querySelector<HTMLDialogElement>("dialog[open]");
      activeDialog?.close();
    }
  });

  it("opens Fix cleanly for an untracked partial-day asset when coverage has zero held or targeted assets", async () => {
    commands.getPriceCoverage.mockResolvedValue([
      makeCoverage({
        asset: "BTC",
        held: false,
        targeted: false,
        is_benchmark: true,
        status: "ok",
      }),
    ]);
    const queryClient = createTestQueryClient();

    expect(() => {
      render(
        <QueryClientProvider client={queryClient}>
          <DataQualityCard
            onFixed={vi.fn()}
            fixRequest={{ asset: "HISTORICAL", sequence: 1 }}
          />
        </QueryClientProvider>,
      );
    }).not.toThrow();

    await waitFor(() => {
      expect(
        screen.getByRole("dialog", {
          name: "Choose the coin for HISTORICAL",
        }),
      ).toBeInTheDocument();
    });
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain("NaN");
  });

  it("scrolls the card on coverage error, does not retroactively open after recovery, and opens on a fresh Fix click", async () => {
    commands.getPriceCoverage.mockRejectedValueOnce(notConfigured);
    const queryClient = createTestQueryClient();
    const scrollSpy = vi.spyOn(Element.prototype, "scrollIntoView");

    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <DataQualityCard
          onFixed={vi.fn()}
          fixRequest={{ asset: 'BTC", [data-asset="ETH', sequence: 1 }}
        />
      </QueryClientProvider>,
    );

    await screen.findByText("The database connection is not configured.");
    expect(document.querySelectorAll("dialog[open]")).toHaveLength(0);
    const scrolledDuringError = scrollSpy.mock.contexts as HTMLElement[];
    expect(scrolledDuringError).toHaveLength(1);
    expect(scrolledDuringError[0].tagName).toBe("ARTICLE");

    commands.getPriceCoverage.mockResolvedValue([
      makeCoverage({ asset: "ETH", status: "no_prices" }),
      makeCoverage({ asset: 'BTC", [data-asset="ETH', status: "no_prices" }),
    ]);
    await queryClient.invalidateQueries();
    await screen.findByText("ETH");
    expect(document.querySelectorAll("dialog[open]")).toHaveLength(0);

    scrollSpy.mockClear();
    rerender(
      <QueryClientProvider client={queryClient}>
        <DataQualityCard
          onFixed={vi.fn()}
          fixRequest={{ asset: 'BTC", [data-asset="ETH', sequence: 2 }}
        />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole("dialog", {
          name: 'Choose the coin for BTC", [data-asset="ETH',
        }),
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByRole("dialog", { name: "Choose the coin for ETH" }),
    ).not.toBeInTheDocument();
  });

  it("deduplicates identical and whitespace-variant duplicate assets within one day without React key warnings", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {
      return undefined;
    });

    const daily = makeDaily({
      day: "2026-11-25",
      partial_causes: [
        {
          asset: "AAA",
          reason: "held_at_cost",
          close_day: null,
          age_days: null,
        },
        {
          asset: "AAA",
          reason: "carried_price",
          close_day: "2026-11-23",
          age_days: 2,
        },
        {
          asset: "  AAA  ",
          reason: "carried_price",
          close_day: "2026-11-24",
          age_days: 1,
        },
        {
          asset: "aaa",
          reason: "held_at_cost",
          close_day: null,
          age_days: null,
        },
      ],
    });

    const parsed = causesOf(daily);
    expect(parsed.filter((cause) => cause.asset === "AAA")).toHaveLength(1);
    expect(parsed.filter((cause) => cause.asset === "aaa")).toHaveLength(1);

    const summary = summarizeByAsset([daily], "2026-11-26");
    const upperSummary = summary.find((entry) => entry.asset === "AAA");
    expect(upperSummary?.days).toBe(1);

    const onFix = vi.fn();
    render(
      <>
        <CauseList causes={parsed} />
        <PartialAssetSummary assets={summary} onFix={onFix} />
      </>,
    );

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Fix AAA" }));
    await user.click(screen.getByRole("button", { name: "Fix aaa" }));
    expect(onFix).toHaveBeenNthCalledWith(1, "AAA");
    expect(onFix).toHaveBeenNthCalledWith(2, "aaa");

    const errorOutput = errorSpy.mock.calls
      .map((call) => call.join(" "))
      .join("\n");
    expect(errorOutput).not.toContain("same key");
  });
});

describe("partial-day security: USD privacy, static sink hygiene, and locale parity", () => {
  const performanceUsdSecrets = [
    "$",
    "88421.73",
    "88,421.73",
    "77319.44",
    "77,319.44",
    "11102.29",
    "11,102.29",
    "4567.89",
    "4,567.89",
    "84321.09",
    "84,321.09",
    "81234.56",
    "81,234.56",
  ];

  it("exposes zero USD amounts in partial-day markers, summary, data table, tooltip causes, and attributes in normal mode", async () => {
    const dailyRows = [
      makeDaily({
        day: "2026-11-25",
        value: "81234.56",
        daily_return: "0.014",
        partial: true,
        partial_causes: [
          {
            asset: "CCC",
            reason: "held_at_cost",
            close_day: null,
            age_days: null,
          },
          {
            asset: "AAA",
            reason: "carried_price",
            close_day: "2026-11-23",
            age_days: 2,
          },
        ],
      }),
      makeDaily({
        day: "2026-11-26",
        value: "88421.73",
        daily_return: "-0.008",
        partial: true,
        partial_causes: [
          {
            asset: "AAA",
            reason: "carried_price",
            close_day: "2026-11-25",
            age_days: 1,
          },
        ],
      }),
    ];

    const user = userEvent.setup();
    const { container } = render(
      <>
        <PerformanceSection
          overview={makeOverview(dailyRows)}
          onFix={vi.fn()}
        />
        <CauseList causes={causesOf(dailyRows[0])} limit={3} />
      </>,
    );

    await user.click(screen.getByText("Show data table"));
    expect(
      screen.getByRole("heading", { name: "Assets behind partial days" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Fix AAA" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Fix CCC" })).toBeInTheDocument();

    assertNoForbiddenStrings(container, performanceUsdSecrets);
  });

  it("keeps all personal USD amounts out of the DOM under Ctrl+H while partial-day markers and Fix flow work", async () => {
    const overview = makeOverview([
      makeDaily({
        day: "2026-11-25",
        value: "81234.56",
        daily_return: "0.015",
        partial: true,
        partial_causes: [
          {
            asset: "CCC",
            reason: "held_at_cost",
            close_day: null,
            age_days: null,
          },
          {
            asset: "AAA",
            reason: "carried_price",
            close_day: "2026-11-23",
            age_days: 2,
          },
        ],
      }),
      makeDaily({
        day: "2026-11-26",
        value: "88421.73",
        daily_return: "0.022",
        partial: true,
        partial_causes: [
          {
            asset: "AAA",
            reason: "carried_price",
            close_day: "2026-11-25",
            age_days: 1,
          },
        ],
      }),
    ]);

    commands.getSummary.mockResolvedValue(marketSummary);
    commands.getValuation.mockResolvedValue(marketValuation);
    commands.getPerformanceOverview.mockResolvedValue(overview);
    commands.getPriceCoverage.mockResolvedValue([
      makeCoverage({ asset: "AAA", status: "ok" }),
      makeCoverage({ asset: "CCC", status: "no_prices" }),
    ]);
    commands.listEvents.mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      size: 5,
    });
    commands.verifyLedger.mockResolvedValue({
      status: "ok",
      head_seq: 9,
      head_chain_hash: "ab".repeat(32),
      checked_at: "2026-11-26T03:00:00Z",
      tampered_seq: null,
      reason: null,
    });

    const user = userEvent.setup();
    renderAppAt("/summary");

    await screen.findByRole(
      "heading",
      { name: "Assets behind partial days" },
      { timeout: 10_000 },
    );

    fireEvent.keyDown(document, { key: "h", ctrlKey: true });
    await waitFor(() => {
      expect(localStorage.getItem("hide-amounts")).toBe("true");
    });

    for (const toggle of screen.queryAllByText("Show data table")) {
      await user.click(toggle);
    }

    const performanceSection = document.getElementById("overview-performance");
    expect(performanceSection).not.toBeNull();
    if (performanceSection !== null) {
      assertNoForbiddenStrings(performanceSection, performanceUsdSecrets);
    }

    await user.click(screen.getByRole("button", { name: "Fix CCC" }));
    await waitFor(() => {
      expect(
        screen.getByRole("dialog", { name: "Choose the coin for CCC" }),
      ).toBeInTheDocument();
    });

    const personalLedgerSecrets = [
      "48213.77",
      "48,213.77",
      "91357.13",
      "91,357.13",
      "2468.35",
      "2,468.35",
      "7777.31",
      "7,777.31",
      "62831.84",
      "62,831.84",
      "59690.25",
      "59,690.25",
      "58456.15",
      "58,456.15",
      "117588.82",
      "117,588.82",
      "88421.73",
      "88,421.73",
      "77319.44",
      "77,319.44",
      "11102.29",
      "11,102.29",
      "4567.89",
      "4,567.89",
      "81234.56",
      "81,234.56",
    ];
    assertNoForbiddenStrings(document.body, personalLedgerSecrets);
  });

  it("enforces static sink hygiene, DTO field boundaries, and en/id locale parity", () => {
    const partialDaySources: Record<string, string> = {
      "partialCauses.ts": partialCausesSource,
      "PartialAssets.tsx": partialAssetsSource,
      "PerformanceSection.tsx": performanceSectionSource,
      "DataQualityCard.tsx": dataQualityCardSource,
      "SummaryPage.tsx": summaryPageSource,
      "CoinIdDialog.tsx": coinIdDialogSource,
    };

    for (const [filename, source] of Object.entries(partialDaySources)) {
      expect(source, `${filename} uses raw HTML or eval sink`).not.toMatch(
        /dangerouslySetInnerHTML|\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|\beval\s*\(|new Function\s*\(/,
      );
      expect(source, `${filename} interpolates into querySelector`).not.toMatch(
        /querySelector(?:All)?\s*\(\s*`/,
      );
      expect(source, `${filename} concatenates into querySelector`).not.toMatch(
        /querySelector(?:All)?\s*\([^)]*\+/,
      );
    }

    for (const filename of [
      "partialCauses.ts",
      "PartialAssets.tsx",
      "DataQualityCard.tsx",
      "CoinIdDialog.tsx",
    ]) {
      expect(
        partialDaySources[filename],
        `${filename} must not touch web storage`,
      ).not.toMatch(/localStorage|sessionStorage|writeStorage/);
    }

    const dtoStart = bindingsSource.indexOf(
      "export type PartialCauseDto_Serialize =",
    );
    expect(dtoStart).toBeGreaterThan(-1);
    const dtoEnd = bindingsSource.indexOf("}", dtoStart);
    const dtoBlock = bindingsSource.slice(dtoStart, dtoEnd + 1);
    for (const forbiddenField of [
      "value",
      "cost",
      "amount_usd",
      "price",
      "quantity",
      "balance",
      "pnl",
    ]) {
      expect(dtoBlock).not.toContain(forbiddenField);
    }

    const enPerformance = enCommon.summary.performance as Record<
      string,
      unknown
    >;
    const idPerformance = idCommon.summary.performance as Record<
      string,
      unknown
    >;

    const stripPlural = (key: string) => key.replace(/_(one|other)$/, "");
    const enBases = new Set(Object.keys(enPerformance).map(stripPlural));
    const idBases = new Set(Object.keys(idPerformance).map(stripPlural));
    expect([...enBases].sort()).toEqual([...idBases].sort());

    const newScalarKeys = [
      "causeHeldAtCost",
      "causeCarriedUnknown",
      "causesTitle",
      "dominantHeldAtCost",
      "dominantCarried",
      "todayClose",
      "fixAsset",
      "storedComplete",
      "untracked",
    ];
    const newPluralBases = ["causeCarried", "causeMore", "causeDays"];

    const placeholdersOf = (template: string) =>
      [...template.matchAll(/\{\{([^}]+)\}\}/g)]
        .map((match) => match[1])
        .sort();

    for (const key of newScalarKeys) {
      const enText = enPerformance[key];
      const idText = idPerformance[key];
      expect(typeof enText).toBe("string");
      expect(typeof idText).toBe("string");
      expect(placeholdersOf(enText as string)).toEqual(
        placeholdersOf(idText as string),
      );
      expect(enText as string).not.toMatch(/\$|</);
      expect(idText as string).not.toMatch(/\$|</);
    }

    for (const base of newPluralBases) {
      const enOne = enPerformance[`${base}_one`];
      const enOther = enPerformance[`${base}_other`];
      const idOther = idPerformance[`${base}_other`];
      expect(typeof enOne).toBe("string");
      expect(typeof enOther).toBe("string");
      expect(typeof idOther).toBe("string");
      expect(placeholdersOf(enOne as string)).toEqual(
        placeholdersOf(enOther as string),
      );
      expect(placeholdersOf(enOther as string)).toEqual(
        placeholdersOf(idOther as string),
      );
      expect(enOne as string).not.toMatch(/\$|</);
      expect(enOther as string).not.toMatch(/\$|</);
      expect(idOther as string).not.toMatch(/\$|</);
    }
  });
});
