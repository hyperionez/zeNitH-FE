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
} satisfies Commands;
