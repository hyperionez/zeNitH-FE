import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearConversation, settleTurn, startTurn } from "@/app/conversation";
import { clearAll } from "@/app/notifications";
import { setAmountsHidden } from "@/app/privacy";
import {
  readAutoSkipSplash,
  readSplashStyle,
  requestColdBootSplash,
} from "@/app/splash/preferences";
import { HoldingsTable } from "@/components/HoldingsTable";
import { NewsHeadline } from "@/components/NewsHeadline";
import type { EventDto } from "@/features/events/types";
import { CompoundingCalculator } from "@/features/landing/CompoundingCalculator";
import { compoundingSeries } from "@/features/landing/compounding";
import { validateSettingsSearch } from "@/features/settings/search";
import { IntegrityCard } from "@/features/summary/IntegrityCard";
import { MarketIntelCard } from "@/features/summary/MarketIntelCard";
import { PerformanceSection } from "@/features/summary/PerformanceSection";
import { RebalanceCard } from "@/features/summary/RebalanceCard";
import type {
  PerformanceOverviewDto,
  RebalancePlanDto,
} from "@/features/summary/types";
import { compareDecimal } from "@/lib/decimal";
import {
  formatQuantity,
  formatSignedQuantity,
  formatSignedUsd,
  formatUsd,
} from "@/lib/format";
import indexHtmlSource from "../index.html?raw";
import fontsourcePkgSource from "../node_modules/@fontsource-variable/plus-jakarta-sans/package.json?raw";
import packageLockSource from "../package-lock.json?raw";
import packageJsonSource from "../package.json?raw";
import tauriConfigSource from "../src-tauri/tauri.conf.json?raw";
import viteConfigSource from "../vite.config.ts?raw";
import { commands, notConfigured } from "./commands";
import "./dialog";
import {
  backtest,
  emptyRefresh,
  holding,
  marketSettings,
  marketSummary,
  marketValuation,
} from "./market-fixtures";
import { renderAppAt, renderWithRouter } from "./render";

vi.mock("@/bindings", () => import("./commands"));

const distCssFiles = import.meta.glob<string>("../dist/assets/*.css", {
  query: "?raw",
  import: "default",
  eager: true,
});

const uiCssFiles = import.meta.glob<string>(
  [
    "../src/index.css",
    "../src/app/splash/splash.css",
    "../src/features/landing/landing.css",
    "../src/features/summary/summary.css",
    "../src/features/news/news.css",
    "../src/features/assets/rolodex.css",
  ],
  {
    query: "?raw",
    import: "default",
    eager: true,
  },
);

const uiTsxFiles = import.meta.glob<string>(
  [
    "../src/app/splash/EmblemCore.tsx",
    "../src/app/splash/SplashOverlay.tsx",
    "../src/app/splash/SplashContext.tsx",
    "../src/components/CommandPalette.tsx",
    "../src/features/landing/LandingPage.tsx",
    "../src/features/landing/HeroMedallion.tsx",
    "../src/features/landing/LandingBento.tsx",
    "../src/features/landing/CompoundingCalculator.tsx",
    "../src/features/summary/OverviewKpis.tsx",
    "../src/features/summary/Sparkline.tsx",
    "../src/features/summary/IntegrityCard.tsx",
    "../src/features/news/NewsPage.tsx",
    "../src/components/NewsHeadline.tsx",
    "../src/features/assets/AssetRolodex.tsx",
    "../src/features/assets/AssetDetailPage.tsx",
  ],
  {
    query: "?raw",
    import: "default",
    eager: true,
  },
);

function stubMatchMedia(reducedMotion = false) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: query.includes("prefers-reduced-motion: reduce")
        ? reducedMotion
        : query.includes("prefers-reduced-motion: no-preference")
          ? !reducedMotion
          : false,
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

function assertNoneInDom(secrets: readonly string[]) {
  const html = document.body.innerHTML;
  const text = document.body.textContent;
  for (const secret of secrets) {
    expect(html).not.toContain(secret);
    expect(text).not.toContain(secret);
  }
  for (const element of document.body.querySelectorAll("*")) {
    for (const attribute of element.attributes) {
      for (const secret of secrets) {
        expect(attribute.value).not.toContain(secret);
      }
    }
  }
}

function resetDefaultCommandMocks() {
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
    status: "not_configured",
    detail: null,
  });
  commands.getSummary.mockRejectedValue(notConfigured);
  commands.listEvents.mockRejectedValue(notConfigured);
  commands.getEvent.mockRejectedValue(notConfigured);
  commands.verifyLedger.mockRejectedValue(notConfigured);
  commands.tradeAmount.mockResolvedValue(null);
  commands.previewEvent.mockRejectedValue(notConfigured);
  commands.recordEvent.mockRejectedValue(notConfigured);
  commands.previewReversal.mockRejectedValue(notConfigured);
  commands.reverseEvent.mockRejectedValue(notConfigured);
  commands.getValuation.mockRejectedValue(notConfigured);
  commands.refreshMarket.mockRejectedValue(notConfigured);
  commands.setCoinId.mockRejectedValue(notConfigured);
  commands.previewSourceCloses.mockRejectedValue(notConfigured);
  commands.acceptPriceJump.mockRejectedValue(notConfigured);
  commands.getMarketSettings.mockRejectedValue(notConfigured);
  commands.setTargetAllocation.mockRejectedValue(notConfigured);
  commands.allocationBacktest.mockRejectedValue(notConfigured);
  commands.getPerformanceOverview.mockRejectedValue(notConfigured);
  commands.getAssetMarketStats.mockRejectedValue(notConfigured);
  commands.getRebalancePlan.mockRejectedValue(notConfigured);
  commands.getPriceCoverage.mockRejectedValue(notConfigured);
  commands.setRiskFreeRate.mockRejectedValue(notConfigured);
  commands.getRiskReport.mockRejectedValue(notConfigured);
  commands.getForecastRisk.mockRejectedValue(notConfigured);
  commands.getForecastRiskAttribution.mockRejectedValue(notConfigured);
  commands.getMarketRegime.mockResolvedValue(null);
  commands.getAnomalyReport.mockRejectedValue(notConfigured);
  commands.confirmTransactionAnomaly.mockRejectedValue(notConfigured);
  commands.unconfirmTransactionAnomaly.mockRejectedValue(notConfigured);
  commands.listTransactionAnomalyConfirmations.mockResolvedValue([]);
  commands.getStressTest.mockRejectedValue(notConfigured);
  commands.getAssetCorrelations.mockRejectedValue(notConfigured);
  commands.getPerformanceHistory.mockRejectedValue(notConfigured);
  commands.getReturnAttribution.mockRejectedValue(notConfigured);
  commands.getAssetChart.mockRejectedValue(notConfigured);
  commands.getNews.mockResolvedValue({ articles: [], failed_sources: [] });
  commands.openNewsArticle.mockResolvedValue(null);
  commands.ensureScheduledBackup.mockRejectedValue(notConfigured);
  commands.runBackupNow.mockRejectedValue(notConfigured);
  commands.setBackupPassphrase.mockRejectedValue(notConfigured);
  commands.chooseBackupFolder.mockRejectedValue(notConfigured);
  commands.chooseBackupFile.mockResolvedValue(null);
  commands.verifyBackupFile.mockRejectedValue(notConfigured);
  commands.getDemoStatus.mockResolvedValue({
    enabled: false,
    has_password: false,
  });
  commands.setDemoMode.mockRejectedValue(notConfigured);
  commands.resetDemoData.mockRejectedValue(notConfigured);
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
  commands.saveAiSettings.mockRejectedValue(notConfigured);
  commands.deleteAiApiKey.mockRejectedValue(notConfigured);
  commands.askAssistant.mockRejectedValue(notConfigured);
  commands.classifyOtherCategories.mockRejectedValue(notConfigured);
  commands.getLlmTelemetry.mockRejectedValue(notConfigured);
  commands.clearLlmCache.mockRejectedValue(notConfigured);
  commands.getMcpLaunchInfo.mockResolvedValue({ executable_path: null });
  commands.countPendingProposalBatches.mockResolvedValue(0);
  commands.listProposals.mockRejectedValue(notConfigured);
  commands.getProposalBatch.mockRejectedValue(notConfigured);
  commands.previewProposalBatch.mockRejectedValue(notConfigured);
  commands.updateProposalDraft.mockRejectedValue(notConfigured);
  commands.approveProposalBatch.mockRejectedValue(notConfigured);
  commands.rejectProposalBatch.mockRejectedValue(notConfigured);
  commands.chooseImportFile.mockResolvedValue(null);
  commands.importCsvFile.mockRejectedValue(notConfigured);
  commands.importScreenshotFile.mockRejectedValue(notConfigured);
  commands.getExchangeStatus.mockRejectedValue(notConfigured);
  commands.saveBybitCredentials.mockRejectedValue(notConfigured);
  commands.deleteBybitCredentials.mockRejectedValue(notConfigured);
  commands.syncBybit.mockRejectedValue(notConfigured);
  commands.importStatementCsv.mockRejectedValue(notConfigured);
  commands.getReconciliationDiff.mockRejectedValue(notConfigured);
  commands.resolveReconciliationFinding.mockRejectedValue(notConfigured);
  commands.unresolveReconciliationFinding.mockRejectedValue(notConfigured);
  commands.createReconciliationProposals.mockRejectedValue(notConfigured);
  commands.chooseStatementCsv.mockResolvedValue(null);
  commands.countOpenReconciliationFindings.mockResolvedValue(0);
  commands.ensureScheduledAnchor.mockRejectedValue(notConfigured);
  commands.runAnchorNow.mockRejectedValue(notConfigured);
  commands.listAnchorBatches.mockRejectedValue(notConfigured);
  commands.saveAnchorSettings.mockRejectedValue(notConfigured);
  commands.chooseAnchorEnvFile.mockRejectedValue(notConfigured);
  commands.readAnchorDeployment.mockRejectedValue(notConfigured);
  commands.getSignerBalance.mockRejectedValue(notConfigured);
  commands.verifyEventAnchor.mockRejectedValue(notConfigured);
  commands.exportEventProof.mockRejectedValue(notConfigured);
  commands.openAnchorExplorer.mockRejectedValue(notConfigured);
}

beforeEach(async () => {
  resetDefaultCommandMocks();
  stubMatchMedia(true);
  Element.prototype.scrollIntoView = vi.fn();
  setAmountsHidden(false);
  clearConversation();
  clearAll();
  localStorage.clear();
  sessionStorage.clear();
  await i18next.changeLanguage("en");
});

afterEach(() => {
  setAmountsHidden(false);
  clearConversation();
  clearAll();
  localStorage.clear();
  sessionStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const samplePerformance: PerformanceOverviewDto = {
  as_of: "2026-11-26T03:00:00Z",
  benchmark_asset: "BTC",
  value_now: "117588.82",
  held_at_cost: [],
  periods: [
    {
      period: "day",
      start: "2026-11-25T00:00:00Z",
      starts_at_inception: false,
      start_value: "110000.00",
      change_usd: "7588.82",
      change_ratio: "0.069",
      net_flow_usd: "0",
      time_weighted_return: "0.069",
      benchmark_return: "0.025",
      excess_return: "0.044",
      partial: false,
      held_at_cost: [],
      carried_prices: [],
    },
    {
      period: "month",
      start: "2026-10-27T00:00:00Z",
      starts_at_inception: false,
      start_value: "100000.00",
      change_usd: "17588.82",
      change_ratio: "0.1759",
      net_flow_usd: "0",
      time_weighted_return: "0.1759",
      benchmark_return: "0.08",
      excess_return: "0.0959",
      partial: false,
      held_at_cost: [],
      carried_prices: [],
    },
  ],
  daily: [
    {
      day: "2026-11-24",
      value: "108432.19",
      daily_return: "0.012",
      partial: false,
    },
    {
      day: "2026-11-25",
      value: "110111.45",
      daily_return: "0.015",
      partial: false,
    },
    {
      day: "2026-11-26",
      value: "117588.82",
      daily_return: "0.068",
      partial: false,
    },
  ],
};

const sampleRebalancePlan: RebalancePlanDto = {
  priced_value: "117588.82",
  cash_after: "43219.88",
  cash_short: false,
  unpriced_assets: [],
  legs: [
    {
      asset: "BBB",
      price: "31415.92",
      priced_at: "2026-11-26T03:00:00Z",
      stale: false,
      current_value: "62831.84",
      current_weight: "0.60",
      target_weight: "0.62",
      target_value: "161597.27",
      value_delta: "98765.43",
      quantity_delta: "3.1415",
      skipped: null,
      scaled_to_cash: false,
    },
    {
      asset: "AAA",
      price: "0.00012345",
      priced_at: "2026-11-26T03:00:00Z",
      stale: false,
      current_value: "6543.21",
      current_weight: "0.30",
      target_weight: "0.10",
      target_value: "5308.65",
      value_delta: "-1234.56",
      quantity_delta: "-0.25",
      skipped: null,
      scaled_to_cash: false,
    },
  ],
};

const sampleEvents: EventDto[] = [
  {
    seq: 8,
    event_id: "evt-8",
    event_type: "BUY",
    occurred_at: "2026-11-25T10:00:00Z",
    recorded_at: "2026-11-25T10:00:01Z",
    asset: "AAA",
    quantity: "4.5678",
    price_usd: "5184.87",
    amount_usd: "23683.45",
    fee_usd: "19.84",
    source: "manual",
    note: "SECRET_WALLET_MEMO_8821",
    reverses_seq: null,
    reversed_by: null,
    leaf_hash: "11".repeat(32),
    chain_hash: "22".repeat(32),
    to_asset: null,
    to_quantity: null,
    hash_version: 1,
  },
  {
    seq: 9,
    event_id: "evt-9",
    event_type: "SWAP",
    occurred_at: "2026-11-26T11:00:00Z",
    recorded_at: "2026-11-26T11:00:01Z",
    asset: "AAA",
    quantity: "1.2345",
    price_usd: "6123.45",
    amount_usd: "7559.40",
    fee_usd: "12.34",
    source: "manual",
    note: "<img src=x onerror=alert(1)> CONFIDENTIAL_NOTE_9942",
    reverses_seq: null,
    reversed_by: null,
    leaf_hash: "33".repeat(32),
    chain_hash: "44".repeat(32),
    to_asset: "BBB",
    to_quantity: "0.9876",
    hash_version: 1,
  },
];

describe("UI final Tahap 1 security: CSP, fonts, CSS, and dependencies", () => {
  it("enforces strict self-hosted CSP without data:font, CDN fonts, or unsafe directives", () => {
    const tauriConfig = JSON.parse(tauriConfigSource) as {
      app: { security: { csp: Record<string, string> } };
    };
    const csp = tauriConfig.app.security.csp;
    expect(csp["default-src"]).toBe("'self'");
    expect(csp["base-uri"]).toBe("'none'");
    expect(csp["form-action"]).toBe("'none'");
    expect(csp["object-src"]).toBe("'none'");
    const cspValues = Object.values(csp).join(" ");
    expect(cspValues).not.toMatch(
      /unsafe-inline|unsafe-eval|https?:\/\/fonts/i,
    );
    expect(cspValues).not.toContain("data:");

    expect(viteConfigSource).toContain(".woff2");
    expect(viteConfigSource).toContain("assetsInlineLimit");
    expect(indexHtmlSource).not.toMatch(/https?:\/\/|data:font/i);

    for (const cssContent of Object.values(distCssFiles)) {
      expect(cssContent).not.toMatch(/data:font/i);
      expect(cssContent).not.toMatch(/fonts\.googleapis|fonts\.gstatic/i);
      expect(cssContent).not.toMatch(/url\(\s*['"]?https?:/i);
    }
  });

  it("keeps all new CSS and source modules free of external asset URLs and raw HTML sinks", () => {
    expect(Object.keys(uiCssFiles).length).toBe(6);
    for (const css of Object.values(uiCssFiles)) {
      expect(css).not.toMatch(/url\(\s*['"]?(https?:|data:)/i);
      expect(css).not.toMatch(/@import\s+['"]?https?:/i);
    }

    expect(Object.keys(uiTsxFiles).length).toBe(15);
    for (const source of Object.values(uiTsxFiles)) {
      expect(source).not.toMatch(
        /dangerouslySetInnerHTML|\.innerHTML\s*=|window\.open\(/,
      );
      expect(source).not.toMatch(/https?:\/\//i);
    }
  });

  it("pins @fontsource-variable/plus-jakarta-sans with SHA-512 integrity and zero lifecycle scripts", () => {
    const pkg = JSON.parse(packageJsonSource) as {
      dependencies: Record<string, string>;
    };
    expect(pkg.dependencies["@fontsource-variable/plus-jakarta-sans"]).toBe(
      "^5.3.1",
    );
    expect(pkg.dependencies["@fontsource-variable/geist"]).toBeUndefined();

    const lock = JSON.parse(packageLockSource) as {
      packages: Record<
        string,
        { version?: string; integrity?: string; license?: string }
      >;
    };
    const entry =
      lock.packages["node_modules/@fontsource-variable/plus-jakarta-sans"];
    expect(entry).toBeDefined();
    expect(entry.version).toBe("5.3.1");
    expect(entry.integrity).toMatch(/^sha512-[A-Za-z0-9+/=]+$/);
    expect(entry.license).toBe("OFL-1.1");

    const installedPkg = JSON.parse(fontsourcePkgSource) as {
      scripts?: Record<string, string>;
    };
    expect(installedPkg.scripts).toBeUndefined();
  });
});

describe("UI final Tahap 2 security: Landing, Splash, and Command Palette", () => {
  it("keeps /landing and its calculator completely isolated from ledger IPC commands", async () => {
    const user = userEvent.setup();
    renderAppAt("/landing");

    const headline = await screen.findByRole("heading", { level: 1 });
    expect(headline).toBeInTheDocument();

    const sliders = screen.getAllByRole("slider");
    expect(sliders.length).toBeGreaterThanOrEqual(4);
    fireEvent.change(sliders[0], { target: { value: "25000" } });
    fireEvent.change(sliders[3], { target: { value: "20" } });

    const privacyToggle = screen.getByRole("button", { name: "Hide amounts" });
    expect(document.body.textContent).toContain("1,234.56");
    await user.click(privacyToggle);
    expect(document.body.textContent).not.toContain("1,234.56");
    expect(document.body.textContent).toContain("••••");
    expect(localStorage.getItem("hide-amounts")).toBe("true");

    await user.click(screen.getByRole("radio", { name: "Hyper-Glass" }));

    for (const [name, mockFn] of Object.entries(commands)) {
      expect(
        mockFn,
        `Landing must never call IPC command ${name}`,
      ).not.toHaveBeenCalled();
    }
  });

  it("clamps tampered, non-finite, negative, and extreme compounding calculator inputs without NaN or UI DoS", () => {
    const extreme = compoundingSeries({
      initial: Number.NaN,
      monthly: -5000,
      annualRatePercent: Number.POSITIVE_INFINITY,
      years: 100000,
    });
    expect(extreme.length).toBeGreaterThanOrEqual(2);
    expect(extreme.length).toBeLessThanOrEqual(31);
    for (const point of extreme) {
      expect(Number.isFinite(point.balance)).toBe(true);
      expect(Number.isFinite(point.contributed)).toBe(true);
      expect(point.balance).toBeGreaterThanOrEqual(0);
      expect(point.contributed).toBeGreaterThanOrEqual(0);
    }

    const zeroYears = compoundingSeries({
      initial: 1000,
      monthly: 100,
      annualRatePercent: 5,
      years: 0,
    });
    expect(zeroYears.length).toBeGreaterThanOrEqual(2);

    render(<CompoundingCalculator />);
    const sliders = screen.getAllByRole<HTMLInputElement>("slider");
    for (const slider of sliders) {
      slider.removeAttribute("min");
      slider.removeAttribute("max");
    }
    fireEvent.change(sliders[0], { target: { value: "" } });
    fireEvent.change(sliders[3], { target: { value: "0" } });

    expect(document.body.textContent).not.toContain("NaN");
    expect(document.body.textContent).not.toContain("Infinity");
    for (const path of document.querySelectorAll("svg path")) {
      const definition = path.getAttribute("d") ?? "";
      expect(definition).not.toContain("NaN");
      expect(definition).not.toContain("Infinity");
    }
  });

  it("handles hostile localStorage/sessionStorage values and keeps splash overlay strictly zero-text", async () => {
    localStorage.setItem("zenith.splashStyle", "__proto__");
    localStorage.setItem("zenith.autoSkipSplash", "yes");
    sessionStorage.setItem("zenith_app_entered", "<script>alert(1)</script>");
    expect(readSplashStyle()).toBe("toon");
    expect(readAutoSkipSplash()).toBe(false);

    localStorage.setItem("zenith.splashStyle", "<img src=x onerror=alert(1)>");
    expect(readSplashStyle()).toBe("toon");

    stubMatchMedia(false);
    requestColdBootSplash();
    renderAppAt("/summary");

    const overlay = await screen.findByRole("status", {
      name: "Opening the app",
    });
    expect(overlay.textContent).toBe("");
    expect(overlay.querySelectorAll("script, img, iframe")).toHaveLength(0);

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => {
      expect(
        screen.queryByRole("status", { name: "Opening the app" }),
      ).not.toBeInTheDocument();
    });

    const throwingGet = vi
      .spyOn(Storage.prototype, "getItem")
      .mockImplementation(() => {
        throw new Error("storage blocked");
      });
    expect(readSplashStyle()).toBe("toon");
    expect(readAutoSkipSplash()).toBe(false);
    throwingGet.mockRestore();
  });

  it("keeps Command Palette free of amounts, preserves confirmation dialogs, blocks opening during active modal, and escapes XSS asset symbols", async () => {
    const user = userEvent.setup();
    const xssSymbol = "<img src=x onerror=alert(1)>";
    commands.getSummary.mockResolvedValue({
      ...marketSummary,
      positions: [
        ...marketSummary.positions,
        {
          asset: xssSymbol,
          quantity: "99.9999",
          cost: "123456.78",
          average_cost: "1234.56",
        },
      ],
    });
    commands.getValuation.mockResolvedValue(marketValuation);
    setAmountsHidden(true);

    renderAppAt("/summary");
    await screen.findByRole("heading", { level: 1, name: "Overview" });

    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    const paletteDialog = document.querySelector<HTMLDialogElement>(
      "dialog.command-palette",
    );
    expect(paletteDialog?.open).toBe(true);

    const searchInput = screen.getByRole("combobox");
    await user.type(searchInput, "AAA");
    expect(screen.getByRole("option", { name: "AAA" })).toBeInTheDocument();

    await user.clear(searchInput);
    await user.type(searchInput, "<img");
    expect(screen.getByRole("option", { name: xssSymbol })).toBeInTheDocument();
    expect(document.querySelectorAll("img, script")).toHaveLength(0);

    assertNoneInDom([
      "48213.77",
      "48,213.77",
      "91357.13",
      "91,357.13",
      "123456.78",
      "123,456.78",
      "99.9999",
      "5184.87",
    ]);

    await user.clear(searchInput);
    await user.click(screen.getByRole("option", { name: "Record event" }));
    expect(commands.recordEvent).not.toHaveBeenCalled();
    expect(commands.approveProposalBatch).not.toHaveBeenCalled();
    expect(commands.importCsvFile).not.toHaveBeenCalled();
    expect(commands.importScreenshotFile).not.toHaveBeenCalled();

    const openRecordDialog = document.querySelector<HTMLDialogElement>(
      "dialog:not(.command-palette)[open]",
    );
    expect(openRecordDialog).not.toBeNull();
    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    expect(paletteDialog?.open).toBe(false);
  });

  it("ignores prototype property key names in Command Palette keyboard navigation without calling preventDefault or corrupting activeIndex", async () => {
    renderAppAt("/summary");
    await screen.findByRole("heading", { level: 1, name: "Overview" });

    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    const searchInput = screen.getByRole("combobox");
    const initialActive = searchInput.getAttribute("aria-activedescendant");
    expect(initialActive).toBeTruthy();

    const notPrevented = fireEvent.keyDown(searchInput, { key: "toString" });
    expect(notPrevented).toBe(true);

    fireEvent.keyDown(searchInput, { key: "ArrowDown" });
    expect(searchInput.getAttribute("aria-activedescendant")).not.toBe(
      initialActive,
    );
  });

  it("refuses to open Command Palette via Ctrl+K while SplashOverlay holds the app inert", async () => {
    stubMatchMedia(false);
    requestColdBootSplash();
    renderAppAt("/summary");

    await screen.findByRole("status", { name: "Opening the app" });
    const inertWrapper = document.querySelector("[data-splash-flight]");
    expect(inertWrapper).not.toBeNull();

    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    const paletteDialog = document.querySelector<HTMLDialogElement>(
      "dialog.command-palette",
    );
    expect(paletteDialog?.open).toBe(false);
  });
});

describe("UI final Tahap 3 security: Overview privacy, sorting, integrity strip, and decimal comparator", () => {
  it("hides every nominal across KPI, sparkline, movers, rebalance drift, donut, and holdings under Ctrl+H even during count-up", async () => {
    stubMatchMedia(false);
    commands.getSummary.mockResolvedValue(marketSummary);
    commands.getValuation.mockResolvedValue(marketValuation);
    commands.getMarketSettings.mockResolvedValue(marketSettings);
    commands.getPerformanceOverview.mockResolvedValue(samplePerformance);
    commands.getRebalancePlan.mockResolvedValue(sampleRebalancePlan);
    commands.getAssetMarketStats.mockResolvedValue([
      {
        asset: "BBB",
        held: true,
        targeted: true,
        is_benchmark: false,
        last_price: "31415.92",
        priced_at: "2026-11-26T03:00:00Z",
        change_24h: "0.085",
        change_7d: "0.12",
        change_30d: "0.25",
        pnl_24h_usd: "4912.34",
        pnl_24h_bps: "850",
      },
      {
        asset: "AAA",
        held: true,
        targeted: true,
        is_benchmark: false,
        last_price: "0.00012345",
        priced_at: "2026-11-26T03:00:00Z",
        change_24h: "-0.042",
        change_7d: "-0.08",
        change_30d: "-0.10",
        pnl_24h_usd: "-287.65",
        pnl_24h_bps: "-420",
      },
    ]);
    commands.getPriceCoverage.mockResolvedValue([]);
    commands.listEvents.mockResolvedValue({
      items: sampleEvents,
      total: sampleEvents.length,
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
    commands.refreshMarket.mockResolvedValue(emptyRefresh);
    commands.allocationBacktest.mockResolvedValue(backtest("105.0"));

    setAmountsHidden(true);
    renderAppAt("/summary");

    await screen.findByRole("region", { name: "Holdings" });
    await screen.findByText("100%");
    await screen.findByText("Rebalance plan");

    const secrets = [
      "117588.82",
      "117,588.82",
      "110111.45",
      "108432.19",
      "7588.82",
      "7,588.82",
      "62831.84",
      "62,831.84",
      "59690.25",
      "59,690.25",
      "58456.15",
      "58,456.15",
      "6543.21",
      "6,543.21",
      "2468.35",
      "2,468.35",
      "4912.34",
      "4,912.34",
      "287.65",
      "43219.88",
      "43,219.88",
      "98765.43",
      "98,765.43",
      "1234.56",
      "1,234.56",
      "5184.87",
      "5,184.87",
      "1570.79",
      "1,570.79",
      "1.37",
      "SECRET_WALLET_MEMO_8821",
      "CONFIDENTIAL_NOTE_9942",
      "23683.45",
      "7559.40",
    ];
    assertNoneInDom(secrets);

    expect(
      document.querySelectorAll(".overview-sparkline polyline"),
    ).toHaveLength(0);
    expect(
      document.querySelectorAll(".overview-sparkline line").length,
    ).toBeGreaterThan(0);
  });

  it("sorts RebalanceCard drift bars by weight drift rather than USD value_delta", async () => {
    commands.getMarketSettings.mockResolvedValue(marketSettings);
    commands.getRebalancePlan.mockResolvedValue(sampleRebalancePlan);
    setAmountsHidden(true);

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <RebalanceCard />
      </QueryClientProvider>,
    );

    const items = await screen.findAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("AAA");
    expect(items[1]).toHaveTextContent("BBB");
    assertNoneInDom(["98765.43", "98,765.43", "1234.56", "1,234.56"]);
  });

  it("blocks sorting HoldingsTable by Value or Unrealized PnL under Ctrl+H even when disabled attributes are tampered", async () => {
    const user = userEvent.setup();
    renderWithRouter(
      <HoldingsTable
        valuation={marketValuation}
        positions={marketSummary.positions}
      />,
    );

    const table = await screen.findByRole("region", { name: "Holdings" });
    const valueButton = within(table).getByRole("button", { name: "Value" });
    const pnlButton = within(table).getByRole("button", {
      name: "Unrealized PnL",
    });

    await user.click(pnlButton);
    await user.click(pnlButton);
    const assetOrder = () =>
      within(table)
        .getAllByRole("row")
        .slice(1)
        .map((row) => within(row).getByRole("link").textContent);
    expect(assetOrder()[0]).toBe("AAA");

    act(() => {
      setAmountsHidden(true);
    });

    expect(valueButton).toBeDisabled();
    expect(pnlButton).toBeDisabled();
    expect(assetOrder()).toEqual(["BBB", "AAA", "CCC"]);

    valueButton.removeAttribute("disabled");
    pnlButton.removeAttribute("disabled");
    fireEvent.click(valueButton);
    fireEvent.click(pnlButton);

    expect(assetOrder()).toEqual(["BBB", "AAA", "CCC"]);
  });

  it("never renders amount_usd, quantity, price_usd, fee_usd, or note in IntegrityCard chain strip", async () => {
    const user = userEvent.setup();
    renderWithRouter(
      <IntegrityCard
        summary={marketSummary}
        recentEvents={sampleEvents}
        verification={{
          status: "ok",
          head_seq: 9,
          head_chain_hash: "ab".repeat(32),
          checked_at: "2026-11-26T03:00:00Z",
          tampered_seq: null,
          reason: null,
        }}
        verificationError={null}
        verifying={false}
        onVerify={vi.fn()}
      />,
    );

    const strip = await screen.findByRole("list", {
      name: "Latest events in the chain",
    });
    const buttons = within(strip).getAllByRole("button");
    expect(buttons).toHaveLength(2);
    await user.click(buttons[0]);
    await user.click(buttons[1]);

    assertNoneInDom([
      "4.5678",
      "5184.87",
      "5,184.87",
      "23683.45",
      "23,683.45",
      "19.84",
      "1.2345",
      "6123.45",
      "7559.40",
      "7,559.40",
      "12.34",
      "0.9876",
      "SECRET_WALLET_MEMO_8821",
      "CONFIDENTIAL_NOTE_9942",
    ]);
    expect(document.querySelectorAll("img, script")).toHaveLength(0);
  });

  it("falls back to daily mode when overview-performance-mode in localStorage is malformed", () => {
    for (const invalidValue of [
      "__proto__",
      "constructor",
      "<script>alert(1)</script>",
      "invalid-mode",
      "",
    ]) {
      localStorage.setItem("overview-performance-mode", invalidValue);
      const view = render(<PerformanceSection overview={samplePerformance} />);
      const dailyRadio = screen.getByRole("radio", { name: "Daily bars" });
      expect(dailyRadio).toBeChecked();
      expect(document.querySelectorAll("script")).toHaveLength(0);
      view.unmount();
    }
  });

  it("evaluates compareDecimal in linear time on malformed inputs without cubic regex backtracking", () => {
    const longZeros = `${"0".repeat(800)}!`;
    const longFraction = `0.${"0".repeat(3000)}!`;
    const started = performance.now();
    expect(compareDecimal(longZeros, "0")).toBe(0);
    expect(compareDecimal(longFraction, "0")).toBe(0);
    expect(compareDecimal("0010.00", "10")).toBe(0);
    expect(compareDecimal("-0.00", "0")).toBe(0);
    expect(compareDecimal("-1.5", "-1.4")).toBe(-1);
    const elapsed = performance.now() - started;
    expect(elapsed).toBeLessThan(50);
  });

  it("clamps HoldingsTable weight-bar width to 0-100% for negative, NaN, and oversized weights", async () => {
    renderWithRouter(
      <HoldingsTable
        valuation={{
          ...marketValuation,
          holdings: [
            holding({ asset: "NEG", weight: "-0.5" }),
            holding({ asset: "BAD", weight: "NaN" }),
            holding({ asset: "BIG", weight: "2.5" }),
          ],
        }}
        positions={[]}
      />,
    );

    await screen.findByRole("region", { name: "Holdings" });
    const bars = [
      ...document.querySelectorAll<HTMLElement>(".weight-bar > span"),
    ];
    expect(bars).toHaveLength(3);
    expect(bars.map((bar) => bar.style.inlineSize)).toEqual([
      "0%",
      "0%",
      "100%",
    ]);
  });
});

describe("UI final Tahap 4 security: News links and Asset Detail Rolodex", () => {
  it("routes left-click news headlines and MarketIntelCard Open article through open_news_article and neutralizes XSS", async () => {
    const user = userEvent.setup();
    const xssTitle = "<script>window.__newsXss=1</script>Market Update";
    const xssSummary = "<img src=x onerror=alert(1)>Summary text";
    const xssSource = "<iframe src='javascript:alert(2)'></iframe>Feed";

    commands.getNews.mockResolvedValue({
      articles: [
        {
          source: xssSource,
          title: xssTitle,
          link: "https://news.example/story-1",
          published_at: "2026-11-26T08:00:00Z",
          summary: xssSummary,
        },
      ],
      failed_sources: ["<img src=x onerror=alert(3)>BadFeed"],
    });

    renderAppAt("/news");
    const safeLink = await screen.findByRole("link", {
      name: new RegExp(xssTitle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
    });
    expect(document.querySelectorAll("script, img, iframe")).toHaveLength(0);

    await user.click(safeLink);
    expect(commands.openNewsArticle).toHaveBeenCalledWith(
      "https://news.example/story-1",
    );
    cleanup();

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    renderWithRouter(
      <QueryClientProvider client={queryClient}>
        <MarketIntelCard />
      </QueryClientProvider>,
    );

    const openButton = await screen.findByRole("button", {
      name: /Open article/i,
    });
    await user.click(openButton);
    expect(commands.openNewsArticle).toHaveBeenCalledWith(
      "https://news.example/story-1",
    );
  });

  it("blocks dangerous non-HTTP(S) href schemes and middle-click auxclick bypass on NewsHeadline", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    renderWithRouter(
      <QueryClientProvider client={queryClient}>
        <NewsHeadline
          variant="card"
          now={Date.parse("2026-11-26T09:00:00Z")}
          article={{
            source: "Feed",
            title: "Safe Story",
            link: "https://news.example/story-1",
            published_at: "2026-11-26T08:00:00Z",
            summary: "Body",
          }}
        />
        <NewsHeadline
          variant="card"
          now={Date.parse("2026-11-26T09:00:00Z")}
          article={{
            source: "Untrusted",
            title: "JS Link",
            link: "javascript:alert(1)",
            published_at: "2026-11-26T08:00:00Z",
            summary: "Body",
          }}
        />
        <NewsHeadline
          variant="list"
          now={Date.parse("2026-11-26T09:00:00Z")}
          article={{
            source: "Untrusted",
            title: "File Link",
            link: "file:///C:/Windows/win.ini",
            published_at: "2026-11-26T08:00:00Z",
            summary: "Body",
          }}
        />
      </QueryClientProvider>,
    );

    const safeLink = await screen.findByRole("link", { name: /Safe Story/ });
    expect(safeLink).toHaveAttribute("draggable", "false");

    const auxClick = new MouseEvent("auxclick", {
      bubbles: true,
      cancelable: true,
      button: 1,
    });
    safeLink.dispatchEvent(auxClick);
    expect(auxClick.defaultPrevented).toBe(true);
    await waitFor(() => {
      expect(commands.openNewsArticle).toHaveBeenCalledWith(
        "https://news.example/story-1",
      );
    });

    const contextMenu = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
    });
    safeLink.dispatchEvent(contextMenu);
    expect(contextMenu.defaultPrevented).toBe(true);

    const dragStart = new Event("dragstart", {
      bubbles: true,
      cancelable: true,
    });
    safeLink.dispatchEvent(dragStart);
    expect(dragStart.defaultPrevented).toBe(true);

    expect(screen.getByText("JS Link").closest("a")).toBeNull();
    expect(screen.getByText("File Link").closest("a")).toBeNull();

    for (const anchor of document.querySelectorAll("a[href]")) {
      const href = anchor.getAttribute("href") ?? "";
      expect(href).not.toMatch(/^\s*(javascript|data|vbscript|file):/i);
    }
  });

  it("masks all nominals on AssetDetailPage and AssetRolodex under Ctrl+H and orders deck alphabetically", async () => {
    const user = userEvent.setup();
    commands.getSummary.mockResolvedValue({
      ...marketSummary,
      positions: [
        {
          asset: "SOL",
          quantity: "123.4567",
          cost: "22222.22",
          average_cost: "180.00",
        },
        {
          asset: "ETH",
          quantity: "12.3456",
          cost: "34567.89",
          average_cost: "2800.01",
        },
        {
          asset: "BTC",
          quantity: "0.7654",
          cost: "45678.90",
          average_cost: "59679.77",
        },
      ],
    });
    commands.getValuation.mockResolvedValue({
      ...marketValuation,
      holdings: [
        holding({
          asset: "SOL",
          quantity: "123.4567",
          cost: "22222.22",
          price: "210.50",
          value: "25987.63",
          unrealized_pnl: "3765.41",
          weight: "0.25",
          category: "layer1",
        }),
        holding({
          asset: "ETH",
          quantity: "12.3456",
          cost: "34567.89",
          price: "3300.00",
          value: "40740.48",
          unrealized_pnl: "6172.59",
          weight: "0.40",
          category: "layer1",
        }),
        holding({
          asset: "BTC",
          quantity: "0.7654",
          cost: "45678.90",
          price: "65000.00",
          value: "49751.00",
          unrealized_pnl: "4072.10",
          weight: "0.35",
          category: "layer1",
        }),
      ],
    });
    commands.getAssetMarketStats.mockResolvedValue([
      {
        asset: "ETH",
        held: true,
        targeted: false,
        is_benchmark: false,
        last_price: "3300.00",
        priced_at: "2026-11-26T03:00:00Z",
        change_24h: "0.031",
        change_7d: "0.064",
        change_30d: "0.142",
        pnl_24h_usd: "1200.55",
        pnl_24h_bps: "310",
      },
    ]);
    commands.getAssetChart.mockResolvedValue({
      asset: "ETH",
      start: "2026-11-01T00:00:00Z",
      end: "2026-11-26T00:00:00Z",
      points: [
        { at: "2026-11-25T00:00:00Z", close: "3200.00" },
        { at: "2026-11-26T00:00:00Z", close: "3300.00" },
      ],
      trades: [
        {
          seq: 14,
          occurred_at: "2026-11-25T12:00:00Z",
          event_type: "BUY",
          quantity: "5.4321",
          price_usd: "2791.11",
          average_cost: "2800.01",
          held_quantity: "12.3456",
          swap_role: null,
          counter_asset: null,
        },
      ],
    });

    setAmountsHidden(true);
    renderAppAt("/assets/ETH");

    const picker = await screen.findByRole("combobox", {
      name: "Choose asset",
    });
    await screen.findByRole("region", { name: /ETH trades/i });
    const options = within(picker)
      .getAllByRole("option")
      .map((option) => option.textContent);
    expect(options).toEqual(["BTC", "ETH", "SOL"]);

    for (const toggle of screen.queryAllByText("Show data table")) {
      await user.click(toggle);
    }

    assertNoneInDom([
      "12.3456",
      "2800.01",
      "2,800.01",
      "40740.48",
      "40,740.48",
      "6172.59",
      "6,172.59",
      "5.4321",
      "2791.11",
      "2,791.11",
      "34567.89",
      "34,567.89",
    ]);
    expect(document.body.textContent).toContain("3,300");
  });

  it("handles hostile URL $symbol parameters safely without XSS or open navigation", async () => {
    commands.getSummary.mockResolvedValue(marketSummary);
    commands.getValuation.mockResolvedValue(marketValuation);
    commands.getAssetMarketStats.mockResolvedValue([]);
    commands.getAssetChart.mockResolvedValue({
      asset: "<img src=x onerror=alert(1)>",
      start: "2026-11-01T00:00:00Z",
      end: "2026-11-26T00:00:00Z",
      points: [],
      trades: [],
    });

    const hostile = encodeURIComponent("<img src=x onerror=alert(1)>");
    renderAppAt(`/assets/${hostile}`);

    const picker = await screen.findByRole<HTMLSelectElement>("combobox", {
      name: "Choose asset",
    });
    expect(picker.value).toBe("<img src=x onerror=alert(1)>");
    expect(document.querySelectorAll("img, script")).toHaveLength(0);

    for (const link of document.querySelectorAll("a[href]")) {
      const href = link.getAttribute("href") ?? "";
      expect(href).not.toMatch(/^\s*(javascript|data|https?):/i);
    }
  });
});

describe("UI final Tahap 5 security: retrofitted pages privacy, IPC integrity, and settings search", () => {
  it("hides amounts on /assets, /events, /events/$seq, /risk, /reconcile, /proposals, and /assistant under Ctrl+H", async () => {
    setAmountsHidden(true);

    commands.getSummary.mockResolvedValue(marketSummary);
    commands.getValuation.mockResolvedValue(marketValuation);
    commands.getAssetMarketStats.mockResolvedValue([]);
    renderAppAt("/assets");
    await screen.findByRole("region", { name: "Holdings" });
    assertNoneInDom([
      "62831.84",
      "62,831.84",
      "59690.25",
      "59,690.25",
      "5184.87",
      "5,184.87",
    ]);
    expect(screen.getByRole("button", { name: "Value" })).toBeDisabled();
    cleanup();

    commands.listEvents.mockResolvedValue({
      items: sampleEvents,
      total: sampleEvents.length,
      page: 1,
      size: 50,
    });
    renderAppAt("/events");
    await screen.findByText("#8");
    assertNoneInDom([
      "23683.45",
      "23,683.45",
      "4.5678",
      "19.84",
      "7559.40",
      "7,559.40",
    ]);
    cleanup();

    commands.getEvent.mockResolvedValue(sampleEvents[0]);
    commands.ensureScheduledAnchor.mockResolvedValue({
      settings: null,
      signer: { state: "missing", env_file: null, address: null },
      last_batch: null,
      anchored_to_seq: 0,
      unanchored_events: 9,
      oldest_unanchored_at: null,
      ledger_head_seq: 9,
      due: null,
      next_due_at: null,
      running: false,
      last_run: null,
      alarm: null,
      demo: false,
    });
    commands.listAnchorBatches.mockResolvedValue([]);
    renderAppAt("/events/8");
    await screen.findByText("Event #8");
    assertNoneInDom(["23683.45", "23,683.45", "4.5678", "5184.87", "19.84"]);
    cleanup();

    commands.getForecastRisk.mockRejectedValue(notConfigured);
    commands.getAnomalyReport.mockRejectedValue(notConfigured);
    commands.getRiskReport.mockRejectedValue(notConfigured);
    commands.getAssetCorrelations.mockRejectedValue(notConfigured);
    commands.getStressTest.mockResolvedValue({
      benchmark_asset: "BTC",
      through_day: "2026-11-26",
      priced_value: "117588.82",
      scenarios: [
        {
          scenario: { kind: "benchmark_shock", benchmark_shock: "-0.3" },
          impact_usd: "-35276.64",
          impact_ratio: "-0.3",
          assets: [],
        },
      ],
      historical_replay: null,
      unpriced_assets: [],
    });
    renderAppAt("/risk");
    await screen.findByRole("region", { name: /Stress/i });
    assertNoneInDom(["35276.64", "35,276.64"]);
    cleanup();

    commands.getExchangeStatus.mockResolvedValue({
      bybit_configured: true,
      demo_blocked: false,
      sync_in_progress: false,
      sync_started_at: null,
      sync_progress: null,
      key_info: null,
      cursors: [],
      last_sync_at: "2026-11-26T03:00:00Z",
      wallet_snapshot_at: "2026-11-26T03:00:00Z",
    });
    commands.getReconciliationDiff.mockResolvedValue({
      coverage: {
        exchanges: ["bybit"],
        synced_from: "2026-11-01T00:00:00Z",
        synced_to: "2026-11-26T03:00:00Z",
        fill_count: 1,
        aggregated_order_count: 0,
        internal_transfer_count: 0,
        active_event_count: 1,
        outside_coverage_count: 0,
        wallet_accounts_checked: ["unified", "fund"],
        wallet_snapshot_at: "2026-11-26T03:00:00Z",
        head_seq: 9,
      },
      summary: {
        matched_count: 1,
        mismatch_count: 0,
        unmatched_exchange_count: 0,
        unmatched_ledger_count: 0,
        duplicate_count: 0,
        resolved_count: 0,
        unrecorded_fee_total_usd: "41.92",
        wallet_deltas: [
          {
            asset: "BTC",
            ledger_qty: "3.4567",
            unified_qty: "2.3456",
            fund_qty: "1.1111",
            exchange_qty: "3.4567",
            delta_qty: "0.0001",
          },
        ],
      },
      findings: [],
      filtered_count: 0,
      next_cursor: null,
    });
    renderAppAt("/reconcile");
    await screen.findByRole("region", { name: /Wallet balance/i });
    assertNoneInDom(["3.4567", "2.3456", "1.1111", "0.0001", "41.92"]);
    cleanup();

    const secretRationale = "MODEL_SECRET_RATIONALE_USD_88123";
    commands.listProposals.mockResolvedValue({
      batches: [
        {
          batch_id: "batch-sec-1",
          source: "proposal:assistant",
          status: "pending",
          rationale: secretRationale,
          created_at: "2026-11-26T03:00:00Z",
          updated_at: "2026-11-26T03:00:00Z",
          decided_at: null,
          item_count: 1,
          warning_count: 0,
          items: [
            {
              id: "item-1",
              batch_ord: 1,
              status: "pending",
              event_type: "BUY",
              occurred_at: "2026-11-26T03:00:00Z",
              asset: "BTC",
              quantity: "2.2222",
              price_usd: "65000.00",
              amount_usd: "144443.00",
              fee_usd: "15.55",
              note: "PRIVATE_DRAFT_NOTE",
              reverses_seq: null,
              resulting_seq: null,
              updated_at: "2026-11-26T03:00:00Z",
              to_asset: null,
              to_quantity: null,
              warnings: [],
            },
          ],
        },
      ],
      next_cursor: null,
    });
    renderAppAt("/proposals");
    await screen.findByText(/Review/i);
    assertNoneInDom([secretRationale, "144443", "144,443", "2.2222"]);
    cleanup();

    const secretAnswer = "ASSISTANT_SECRET_BALANCE_774411";
    const secretArgs = "SECRET_TOOL_ARG_55991";
    commands.getAiSettings.mockResolvedValue({
      provider: "gemini",
      model: "test-model",
      fast_model: "test-fast-model",
      default_model: "test-default-model",
      default_fast_model: "test-default-fast-model",
      billing_tier: "paid",
      has_api_key: true,
      rpm_saver: false,
      database_class: "real",
      allowed_on_active_db: true,
      privacy_block_reason: null,
    });
    const turnId = startTurn("Show my summary", "portfolio_summary");
    settleTurn(turnId, {
      reply: {
        answer_markdown: secretAnswer,
        model: "test-model",
        input_tokens: 100,
        output_tokens: 50,
        latency_ms: 420,
        from_cache: false,
        intent: "portfolio_summary",
        tool_sources: [
          {
            tool_name: "get_summary",
            arguments_summary: secretArgs,
            head_seq: 9,
          },
        ],
        created_proposal_batch_id: null,
      },
    });
    renderAppAt("/assistant");
    await screen.findByText(
      "This answer may contain amounts and is hidden.",
      {},
      { timeout: 5000 },
    );
    assertNoneInDom([
      secretAnswer,
      secretArgs,
      formatUsd("117588.82"),
      formatSignedUsd("-2468.35"),
      formatQuantity("3.4567"),
      formatSignedQuantity("0.0001"),
    ]);
    cleanup();
  });

  it("keeps VerifyPage form and EventDetailPage proof card IPC commands and arguments unchanged", async () => {
    const user = userEvent.setup();
    const anchorStatus = {
      settings: {
        rpc_url: "https://rpc.example",
        contract: "0x1111111111111111111111111111111111111111",
        chain_id: 11155111,
        perp_indices: [],
      },
      signer: {
        state: "found" as const,
        env_file: ".env",
        address: "0x2222",
      },
      last_batch: null,
      anchored_to_seq: 10,
      unanchored_events: 0,
      oldest_unanchored_at: null,
      ledger_head_seq: 10,
      due: null,
      next_due_at: null,
      running: false,
      last_run: null,
      alarm: null,
      demo: false,
    };
    const batches = [
      {
        batch_id: 1,
        from_seq: 1,
        to_seq: 10,
        merkle_root: "aa".repeat(32),
        status: "confirmed" as const,
        tx_hash: `0x${"bb".repeat(32)}`,
        explorer_url: `https://sepolia.etherscan.io/tx/0x${"bb".repeat(32)}`,
        block_number: 100,
        block_time: "2026-11-26T02:00:00Z",
        created_at: "2026-11-26T01:59:00Z",
        failure: null,
      },
    ];
    const proof = {
      seq: 8,
      batch_id: 1,
      chain_id: 11155111,
      leaf_matches: true,
      root_matches: true,
      on_chain: true,
      block_number: 100,
      block_time: "2026-11-26T02:00:00Z",
      tx_hash: `0x${"bb".repeat(32)}`,
      explorer_url: `https://sepolia.etherscan.io/tx/0x${"bb".repeat(32)}`,
    };
    commands.ensureScheduledAnchor.mockResolvedValue(anchorStatus);
    commands.listAnchorBatches.mockResolvedValue(batches);
    commands.verifyEventAnchor.mockResolvedValue(proof);
    commands.exportEventProof.mockResolvedValue("proof-8.json");

    renderAppAt("/verify");
    const seqInput = await screen.findByRole("spinbutton", {
      name: "Event #",
    });
    const chooseButton = screen.getByRole("button", { name: "Check" });

    await user.type(seqInput, "0");
    await user.click(chooseButton);
    expect(commands.verifyEventAnchor).not.toHaveBeenCalled();

    await user.clear(seqInput);
    await user.type(seqInput, "8");
    await user.click(chooseButton);

    const verifyBtn = await screen.findByRole("button", {
      name: "Verify on chain",
    });
    await user.click(verifyBtn);
    expect(commands.verifyEventAnchor).toHaveBeenCalledWith(8);

    const exportBtn = screen.getByRole("button", {
      name: "Export proof package",
    });
    await user.click(exportBtn);
    expect(commands.exportEventProof).toHaveBeenCalledWith(8);
    expect(commands.runAnchorNow).not.toHaveBeenCalled();
    cleanup();

    commands.verifyEventAnchor.mockClear();
    commands.exportEventProof.mockClear();
    commands.getEvent.mockResolvedValue(sampleEvents[0]);
    renderAppAt("/events/8");
    const detailVerifyBtn = await screen.findByRole("button", {
      name: "Verify on chain",
    });
    await user.click(detailVerifyBtn);
    expect(commands.verifyEventAnchor).toHaveBeenCalledWith(8);
    await user.click(
      screen.getByRole("button", { name: "Export proof package" }),
    );
    expect(commands.exportEventProof).toHaveBeenCalledWith(8);
    cleanup();
  });

  it("allowlists ?section= on SettingsPage and ignores prototype or injection parameters", async () => {
    const parse = (raw: Record<string, unknown>) =>
      validateSettingsSearch(
        raw as unknown as Parameters<typeof validateSettingsSearch>[0],
      );
    expect(parse({ section: "__proto__" })).toEqual({});
    expect(parse({ section: "constructor" })).toEqual({});
    expect(parse({ section: "<script>alert(1)</script>" })).toEqual({});
    expect(parse({ section: "anchor" })).toEqual({ section: "anchor" });

    renderAppAt("/settings?section=__proto__");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Settings" }),
    ).toBeInTheDocument();
    expect(document.querySelectorAll("script")).toHaveLength(0);
  });
});
