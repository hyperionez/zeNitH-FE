import { vi } from "vitest";
import type { commands as generated } from "@/bindings";

type Commands = typeof generated;

export const notConfigured = Object.assign(
  new Error("connection is not configured"),
  { kind: "not_configured" },
);

export const commands = {
  appVersion: vi.fn<Commands["appVersion"]>(() =>
    Promise.resolve("9.9.9-test"),
  ),
  getConnectionSettings: vi.fn<Commands["getConnectionSettings"]>(() =>
    Promise.resolve({
      host: "127.0.0.1",
      port: 5432,
      database: "ledger",
      user: "postgres",
      allow_remote: false,
      has_password: false,
    }),
  ),
  saveConnectionSettings: vi.fn<Commands["saveConnectionSettings"]>(() =>
    Promise.resolve({ status: "connected", detail: null }),
  ),
  healthCheck: vi.fn<Commands["healthCheck"]>(() =>
    Promise.resolve({ status: "not_configured", detail: null }),
  ),
  getSummary: vi.fn<Commands["getSummary"]>(() =>
    Promise.reject(notConfigured),
  ),
  listEvents: vi.fn<Commands["listEvents"]>(() =>
    Promise.reject(notConfigured),
  ),
  getEvent: vi.fn<Commands["getEvent"]>(() => Promise.reject(notConfigured)),
  verifyLedger: vi.fn<Commands["verifyLedger"]>(() =>
    Promise.reject(notConfigured),
  ),
  tradeAmount: vi.fn<Commands["tradeAmount"]>(() => Promise.resolve(null)),
  previewEvent: vi.fn<Commands["previewEvent"]>(() =>
    Promise.reject(notConfigured),
  ),
  recordEvent: vi.fn<Commands["recordEvent"]>(() =>
    Promise.reject(notConfigured),
  ),
  previewReversal: vi.fn<Commands["previewReversal"]>(() =>
    Promise.reject(notConfigured),
  ),
  reverseEvent: vi.fn<Commands["reverseEvent"]>(() =>
    Promise.reject(notConfigured),
  ),
  getValuation: vi.fn<Commands["getValuation"]>(() =>
    Promise.reject(notConfigured),
  ),
  refreshMarket: vi.fn<Commands["refreshMarket"]>(() =>
    Promise.reject(notConfigured),
  ),
  setCoinId: vi.fn<Commands["setCoinId"]>(() => Promise.reject(notConfigured)),
  previewSourceCloses: vi.fn<Commands["previewSourceCloses"]>(() =>
    Promise.reject(notConfigured),
  ),
  acceptPriceJump: vi.fn<Commands["acceptPriceJump"]>(() =>
    Promise.reject(notConfigured),
  ),
  getMarketSettings: vi.fn<Commands["getMarketSettings"]>(() =>
    Promise.reject(notConfigured),
  ),
  setTargetAllocation: vi.fn<Commands["setTargetAllocation"]>(() =>
    Promise.reject(notConfigured),
  ),
  allocationBacktest: vi.fn<Commands["allocationBacktest"]>(() =>
    Promise.reject(notConfigured),
  ),
  getPerformanceOverview: vi.fn<Commands["getPerformanceOverview"]>(() =>
    Promise.reject(notConfigured),
  ),
  getAssetMarketStats: vi.fn<Commands["getAssetMarketStats"]>(() =>
    Promise.reject(notConfigured),
  ),
  getRebalancePlan: vi.fn<Commands["getRebalancePlan"]>(() =>
    Promise.reject(notConfigured),
  ),
  getPriceCoverage: vi.fn<Commands["getPriceCoverage"]>(() =>
    Promise.reject(notConfigured),
  ),
  setRiskFreeRate: vi.fn<Commands["setRiskFreeRate"]>(() =>
    Promise.reject(notConfigured),
  ),
  getRiskReport: vi.fn<Commands["getRiskReport"]>(() =>
    Promise.reject(notConfigured),
  ),
  getForecastRisk: vi.fn<Commands["getForecastRisk"]>(() =>
    Promise.reject(notConfigured),
  ),
  getForecastRiskAttribution: vi.fn<Commands["getForecastRiskAttribution"]>(
    () => Promise.reject(notConfigured),
  ),
  getMarketRegime: vi.fn<Commands["getMarketRegime"]>(() =>
    Promise.resolve(null),
  ),
  getAnomalyReport: vi.fn<Commands["getAnomalyReport"]>(() =>
    Promise.reject(notConfigured),
  ),
  confirmTransactionAnomaly: vi.fn<Commands["confirmTransactionAnomaly"]>(() =>
    Promise.reject(notConfigured),
  ),
  unconfirmTransactionAnomaly: vi.fn<Commands["unconfirmTransactionAnomaly"]>(
    () => Promise.reject(notConfigured),
  ),
  listTransactionAnomalyConfirmations: vi.fn<
    Commands["listTransactionAnomalyConfirmations"]
  >(() => Promise.resolve([])),
  getStressTest: vi.fn<Commands["getStressTest"]>(() =>
    Promise.reject(notConfigured),
  ),
  getAssetCorrelations: vi.fn<Commands["getAssetCorrelations"]>(() =>
    Promise.reject(notConfigured),
  ),
  getPerformanceHistory: vi.fn<Commands["getPerformanceHistory"]>(() =>
    Promise.reject(notConfigured),
  ),
  getReturnAttribution: vi.fn<Commands["getReturnAttribution"]>(() =>
    Promise.reject(notConfigured),
  ),
  getAssetChart: vi.fn<Commands["getAssetChart"]>(() =>
    Promise.reject(notConfigured),
  ),
  getNews: vi.fn<Commands["getNews"]>(() =>
    Promise.resolve({ articles: [], failed_sources: [] }),
  ),
  openNewsArticle: vi.fn<Commands["openNewsArticle"]>(() =>
    Promise.resolve(null),
  ),
  ensureScheduledBackup: vi.fn<Commands["ensureScheduledBackup"]>(() =>
    Promise.reject(notConfigured),
  ),
  runBackupNow: vi.fn<Commands["runBackupNow"]>(() =>
    Promise.reject(notConfigured),
  ),
  setBackupPassphrase: vi.fn<Commands["setBackupPassphrase"]>(() =>
    Promise.reject(notConfigured),
  ),
  chooseBackupFolder: vi.fn<Commands["chooseBackupFolder"]>(() =>
    Promise.reject(notConfigured),
  ),
  chooseBackupFile: vi.fn<Commands["chooseBackupFile"]>(() =>
    Promise.resolve(null),
  ),
  verifyBackupFile: vi.fn<Commands["verifyBackupFile"]>(() =>
    Promise.reject(notConfigured),
  ),
  getDemoStatus: vi.fn<Commands["getDemoStatus"]>(() =>
    Promise.resolve({ enabled: false, has_password: false }),
  ),
  setDemoMode: vi.fn<Commands["setDemoMode"]>(() =>
    Promise.reject(notConfigured),
  ),
  resetDemoData: vi.fn<Commands["resetDemoData"]>(() =>
    Promise.reject(notConfigured),
  ),
  getAiSettings: vi.fn<Commands["getAiSettings"]>(() =>
    Promise.resolve({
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
    }),
  ),
  saveAiSettings: vi.fn<Commands["saveAiSettings"]>(() =>
    Promise.reject(notConfigured),
  ),
  deleteAiApiKey: vi.fn<Commands["deleteAiApiKey"]>(() =>
    Promise.reject(notConfigured),
  ),
  askAssistant: vi.fn<Commands["askAssistant"]>(() =>
    Promise.reject(notConfigured),
  ),
  classifyOtherCategories: vi.fn<Commands["classifyOtherCategories"]>(() =>
    Promise.reject(notConfigured),
  ),
  getLlmTelemetry: vi.fn<Commands["getLlmTelemetry"]>(() =>
    Promise.reject(notConfigured),
  ),
  clearLlmCache: vi.fn<Commands["clearLlmCache"]>(() =>
    Promise.reject(notConfigured),
  ),
  getMcpLaunchInfo: vi.fn<Commands["getMcpLaunchInfo"]>(() =>
    Promise.resolve({ executable_path: null }),
  ),
  countPendingProposalBatches: vi.fn<Commands["countPendingProposalBatches"]>(
    () => Promise.resolve(0),
  ),
  listProposals: vi.fn<Commands["listProposals"]>(() =>
    Promise.reject(notConfigured),
  ),
  getProposalBatch: vi.fn<Commands["getProposalBatch"]>(() =>
    Promise.reject(notConfigured),
  ),
  previewProposalBatch: vi.fn<Commands["previewProposalBatch"]>(() =>
    Promise.reject(notConfigured),
  ),
  updateProposalDraft: vi.fn<Commands["updateProposalDraft"]>(() =>
    Promise.reject(notConfigured),
  ),
  approveProposalBatch: vi.fn<Commands["approveProposalBatch"]>(() =>
    Promise.reject(notConfigured),
  ),
  rejectProposalBatch: vi.fn<Commands["rejectProposalBatch"]>(() =>
    Promise.reject(notConfigured),
  ),
  chooseImportFile: vi.fn<Commands["chooseImportFile"]>(() =>
    Promise.resolve(null),
  ),
  importCsvFile: vi.fn<Commands["importCsvFile"]>(() =>
    Promise.reject(notConfigured),
  ),
  importScreenshotFile: vi.fn<Commands["importScreenshotFile"]>(() =>
    Promise.reject(notConfigured),
  ),
  getExchangeStatus: vi.fn<Commands["getExchangeStatus"]>(() =>
    Promise.reject(notConfigured),
  ),
  saveBybitCredentials: vi.fn<Commands["saveBybitCredentials"]>(() =>
    Promise.reject(notConfigured),
  ),
  deleteBybitCredentials: vi.fn<Commands["deleteBybitCredentials"]>(() =>
    Promise.reject(notConfigured),
  ),
  syncBybit: vi.fn<Commands["syncBybit"]>(() => Promise.reject(notConfigured)),
  importStatementCsv: vi.fn<Commands["importStatementCsv"]>(() =>
    Promise.reject(notConfigured),
  ),
  getReconciliationDiff: vi.fn<Commands["getReconciliationDiff"]>(() =>
    Promise.reject(notConfigured),
  ),
  resolveReconciliationFinding: vi.fn<Commands["resolveReconciliationFinding"]>(
    () => Promise.reject(notConfigured),
  ),
  unresolveReconciliationFinding: vi.fn<
    Commands["unresolveReconciliationFinding"]
  >(() => Promise.reject(notConfigured)),
  createReconciliationProposals: vi.fn<
    Commands["createReconciliationProposals"]
  >(() => Promise.reject(notConfigured)),
  chooseStatementCsv: vi.fn<Commands["chooseStatementCsv"]>(() =>
    Promise.resolve(null),
  ),
  countOpenReconciliationFindings: vi.fn<
    Commands["countOpenReconciliationFindings"]
  >(() => Promise.resolve(0)),
  ensureScheduledAnchor: vi.fn<Commands["ensureScheduledAnchor"]>(() =>
    Promise.reject(notConfigured),
  ),
  runAnchorNow: vi.fn<Commands["runAnchorNow"]>(() =>
    Promise.reject(notConfigured),
  ),
  listAnchorBatches: vi.fn<Commands["listAnchorBatches"]>(() =>
    Promise.reject(notConfigured),
  ),
  saveAnchorSettings: vi.fn<Commands["saveAnchorSettings"]>(() =>
    Promise.reject(notConfigured),
  ),
  chooseAnchorEnvFile: vi.fn<Commands["chooseAnchorEnvFile"]>(() =>
    Promise.reject(notConfigured),
  ),
  readAnchorDeployment: vi.fn<Commands["readAnchorDeployment"]>(() =>
    Promise.reject(notConfigured),
  ),
  getSignerBalance: vi.fn<Commands["getSignerBalance"]>(() =>
    Promise.reject(notConfigured),
  ),
  verifyEventAnchor: vi.fn<Commands["verifyEventAnchor"]>(() =>
    Promise.reject(notConfigured),
  ),
  exportEventProof: vi.fn<Commands["exportEventProof"]>(() =>
    Promise.reject(notConfigured),
  ),
  openAnchorExplorer: vi.fn<Commands["openAnchorExplorer"]>(() =>
    Promise.reject(notConfigured),
  ),
} satisfies Commands;
