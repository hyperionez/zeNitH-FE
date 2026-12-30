import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as notifications from "@/app/notifications";
import { clearAll } from "@/app/notifications";
import { setAmountsHidden } from "@/app/privacy";
import { createQueryClient } from "@/app/router";
import type { AiSettingsDto, ExchangeStatusDto } from "@/app/types";
import { validateAssistantSearch } from "@/features/assistant/search";
import type {
  ProposalBatchDto,
  ProposalBatchPreviewDto,
} from "@/features/proposals/api";
import type {
  ReconciliationDiffDto,
  ReconciliationFindingDto,
  SyncProgressDto,
} from "@/features/reconcile/api";
import { parseReconcileSearch } from "@/features/reconcile/search";
import {
  cleanProgress,
  resetSyncSession,
} from "@/features/reconcile/useBybitSync";
import { formatQuantity, formatSignedQuantity, formatUsd } from "@/lib/format";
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
const lookupTimeout = { timeout: 5_000 };
const madeUpBybitKey = "madeup-bybit-key-01";
const madeUpBybitSecret = "madeup-bybit-secret-02";
const reconcileBatchId = "0b5f3c1e-0000-4000-8000-0000000004b1";
const pendingBatchId = "0b5f3c1e-0000-4000-8000-0000000004b2";

const demoFreeAi: AiSettingsDto = {
  provider: "gemini",
  model: "test-model",
  fast_model: "test-fast-model",
  default_model: "test-default-model",
  default_fast_model: "test-default-fast-model",
  billing_tier: "free",
  has_api_key: true,
  rpm_saver: false,
  database_class: "demo",
  allowed_on_active_db: true,
  privacy_block_reason: null,
};

const realFreeAi: AiSettingsDto = {
  ...demoFreeAi,
  database_class: "real",
  allowed_on_active_db: false,
  privacy_block_reason: "free_tier_on_real_database",
};

const connectedStatus: ExchangeStatusDto = {
  bybit_configured: true,
  demo_blocked: false,
  sync_in_progress: false,
  sync_started_at: null,
  sync_progress: null,
  key_info: {
    read_only: true,
    is_unified_account: true,
    expires_at: "2027-01-01T00:00:00Z",
    expires_soon: false,
    has_ip_restriction: true,
    verified_at: "2026-05-01T10:00:00Z",
  },
  cursors: [
    {
      exchange: "bybit",
      stream: "spot_executions",
      channel: "api",
      synced_from: "2026-04-01T00:00:00Z",
      synced_to: "2026-05-01T00:00:00Z",
    },
  ],
  last_sync_at: "2026-05-01T10:05:00Z",
  wallet_snapshot_at: "2026-05-01T10:05:00Z",
};

const disconnectedStatus: ExchangeStatusDto = {
  ...connectedStatus,
  bybit_configured: false,
  key_info: null,
};

const demoBlockedStatus: ExchangeStatusDto = {
  ...connectedStatus,
  demo_blocked: true,
};

function makeFingerprint(index: number) {
  return index.toString(16).padStart(64, "0");
}

function makeFinding(
  index: number,
  overrides: Partial<ReconciliationFindingDto> = {},
): ReconciliationFindingDto {
  return {
    fingerprint: makeFingerprint(index),
    kind: "unmatched_exchange_fill",
    exchange: "bybit",
    asset: "AAA",
    occurred_at: "2026-05-01T08:00:00Z",
    estimated_impact_usd: "41322.11",
    exchange_ref: `bybit:exec:madeup-${String(index)}`,
    ledger_seq: null,
    proposable: true,
    fair_value_is_estimated: false,
    pending_proposal_batch_id: null,
    exchange_values: {
      fill_kind: "trade",
      side: "SELL",
      quantity: "12.34567891",
      price_usd: "3347.12",
      amount_usd: "41322.11",
      fee: "0.09876543",
      fee_asset: "USDT",
      fee_usd: "330.58",
      to_asset: null,
      to_quantity: null,
      occurred_at: "2026-05-01T08:00:00Z",
    },
    ledger_values: null,
    resolution: null,
    ...overrides,
  };
}

function richDiff(
  findings: ReconciliationFindingDto[],
  filteredCount = findings.length,
  nextCursor: string | null = null,
): ReconciliationDiffDto {
  return {
    coverage: {
      exchanges: ["bybit"],
      synced_from: "2026-04-01T00:00:00Z",
      synced_to: "2026-05-01T00:00:00Z",
      fill_count: 14,
      aggregated_order_count: 10,
      internal_transfer_count: 2,
      active_event_count: 20,
      outside_coverage_count: 3,
      wallet_accounts_checked: ["unified", "fund"],
      wallet_snapshot_at: "2026-05-01T10:05:00Z",
      head_seq: 20,
    },
    summary: {
      matched_count: 8,
      mismatch_count: 2,
      unmatched_exchange_count: 3,
      unmatched_ledger_count: 1,
      duplicate_count: 1,
      resolved_count: 1,
      unrecorded_fee_total_usd: "91827.36",
      wallet_deltas: [
        {
          asset: "USDT",
          ledger_qty: "81726.45",
          unified_qty: "71625.34",
          fund_qty: "61524.23",
          exchange_qty: "51423.12",
          delta_qty: "-30303.33",
        },
      ],
    },
    filtered_count: filteredCount,
    findings,
    next_cursor: nextCursor,
  };
}

const reconciliationProposalBatch: ProposalBatchDto = {
  batch_id: reconcileBatchId,
  source: "proposal:reconciliation",
  status: "pending",
  created_at: "2026-05-02T12:00:00Z",
  updated_at: "2026-05-02T12:00:00Z",
  decided_at: null,
  rationale: "Reconcile hidden amount 91827.36 USD from exchange",
  item_count: 1,
  warning_count: 1,
  items: [
    {
      id: "0b5f3c1e-0000-4000-8000-0000000004b3",
      batch_ord: 0,
      status: "pending",
      event_type: "SWAP",
      asset: "AAA",
      quantity: "12.34567891",
      price_usd: null,
      amount_usd: "41322.11",
      fee_usd: "330.58",
      note: null,
      reverses_seq: null,
      occurred_at: "2026-05-01T08:00:00Z",
      warnings: [
        {
          code: "fair_value_estimated",
          asset: null,
          amounts: null,
          text: null,
        },
      ],
      resulting_seq: null,
      to_asset: "BBB",
      to_quantity: "23.45678912",
      updated_at: "2026-05-02T12:00:00Z",
    },
  ],
};

const reconciliationProposalPreview: ProposalBatchPreviewDto = {
  batch_id: reconcileBatchId,
  valid: true,
  before: {
    cash: "81726.45",
    capital: "91827.36",
    realized_pnl: "0",
    positions: [],
    event_count: 1,
    head_seq: 1,
    head_chain_hash: "ab".repeat(32),
  },
  after: {
    cash: "81726.45",
    capital: "91827.36",
    realized_pnl: "0",
    positions: [],
    event_count: 2,
    head_seq: null,
    head_chain_hash: null,
  },
  delta: {
    cash: "0",
    capital: "0",
    realized_pnl: "0",
    positions: [],
  },
  item_errors: [],
};

function exchangeFailure(
  kind: string,
  options: {
    exchangeReason?: string | null;
    retryAfter?: number | null;
    rawMessage?: string;
    extraDetail?: string;
  } = {},
) {
  return Object.assign(
    new Error(
      options.rawMessage ?? "RAW_LEAK_TOKEN_https://api.bybit.com/v5?sign=abcd",
    ),
    {
      kind,
      message:
        options.rawMessage ??
        "RAW_LEAK_TOKEN_https://api.bybit.com/v5?sign=abcd",
      detail: options.extraDetail ?? "RAW_DETAIL_LEAK_99887.65",
      reason: null,
      seq: null,
      new_seq: null,
      retry_after_seconds: options.retryAfter ?? null,
      exchange_reason: options.exchangeReason ?? null,
    },
  );
}

function assertNoneInDom(forbidden: string[]) {
  const text = document.body.textContent;
  const html = document.body.innerHTML;
  for (const needle of forbidden) {
    expect(text).not.toContain(needle);
    expect(html).not.toContain(needle);
  }
  for (const element of document.body.querySelectorAll("*")) {
    for (const attribute of element.attributes) {
      for (const needle of forbidden) {
        expect(attribute.value).not.toContain(needle);
      }
    }
  }
}

beforeEach(async () => {
  vi.clearAllMocks();
  resetSyncSession();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.scrollTo = vi.fn();
  clearAll();
  localStorage.clear();
  sessionStorage.clear();
  setAmountsHidden(false);
  await i18next.changeLanguage("id");
  commands.getAiSettings.mockResolvedValue(demoFreeAi);
  commands.getLlmTelemetry.mockResolvedValue({
    days: 7,
    total_calls: 0,
    cache_hits: 0,
    cache_hit_rate: null,
    rate_limited_calls: 0,
    error_calls: 0,
    total_input_tokens: 0,
    total_output_tokens: 0,
    avg_latency_ms: null,
  });
  commands.getMcpLaunchInfo.mockResolvedValue({ executable_path: null });
  commands.getDemoStatus.mockResolvedValue({
    enabled: false,
    has_password: false,
  });
  commands.countPendingProposalBatches.mockResolvedValue(0);
  commands.countOpenReconciliationFindings.mockResolvedValue(4);
  commands.getExchangeStatus.mockResolvedValue(connectedStatus);
  commands.getReconciliationDiff.mockResolvedValue(
    richDiff([
      makeFinding(1, {
        fair_value_is_estimated: true,
        exchange_values: {
          fill_kind: "convert",
          side: null,
          quantity: "12.34567891",
          price_usd: "3347.12",
          amount_usd: "41322.11",
          fee: "0.09876543",
          fee_asset: "USDT",
          fee_usd: "330.58",
          to_asset: "BBB",
          to_quantity: "23.45678912",
          occurred_at: "2026-05-01T08:00:00Z",
        },
        ledger_seq: 17,
        ledger_values: {
          event_type: "SWAP",
          quantity: "11.22334455",
          price_usd: "3111.22",
          amount_usd: "34918.27",
          fee_usd: "44.55",
          to_asset: "BBB",
          to_quantity: "22.33445566",
          occurred_at: "2026-05-01T08:00:00Z",
        },
      }),
      makeFinding(2, {
        proposable: false,
        resolution: {
          fingerprint: makeFingerprint(2),
          status: "ignored",
          note: "Manual adjustment for 88776.54 USD",
          proposal_batch_id: null,
          created_at: "2026-05-01T09:00:00Z",
          updated_at: "2026-05-01T09:00:00Z",
        },
      }),
    ]),
  );
  commands.getProposalBatch.mockResolvedValue(reconciliationProposalBatch);
  commands.previewProposalBatch.mockResolvedValue(
    reconciliationProposalPreview,
  );
  commands.createReconciliationProposals.mockResolvedValue(
    reconciliationProposalBatch,
  );
});

afterEach(() => {
  resetSyncSession();
  setAmountsHidden(false);
  clearAll();
  localStorage.clear();
  sessionStorage.clear();
});

describe("Ctrl+H privacy across reconciliation and proposal surfaces", () => {
  it(
    "hides every nominal, quantity, fee, wallet delta, detail value, and resolution note under Ctrl+H while keeping dock count and proposal creation active",
    slow,
    async () => {
      setAmountsHidden(true);
      const user = userEvent.setup();

      renderAppAt("/reconcile");
      await screen.findByRole(
        "table",
        { name: "Temuan rekonsiliasi" },
        lookupTimeout,
      );

      const detailButtons = screen.getAllByRole("button", { name: "Rincian" });
      for (const button of detailButtons) {
        await user.click(button);
      }

      const forbidden = [
        "91827.36",
        "81726.45",
        "71625.34",
        "61524.23",
        "51423.12",
        "30303.33",
        "41322.11",
        "12.34567891",
        "3347.12",
        "0.09876543",
        "330.58",
        "23.45678912",
        "11.22334455",
        "3111.22",
        "34918.27",
        "44.55",
        "22.33445566",
        "88776.54",
        "Manual adjustment",
        formatUsd("91827.36"),
        formatUsd("41322.11"),
        formatUsd("3347.12"),
        formatUsd("330.58"),
        formatUsd("34918.27"),
        formatUsd("44.55"),
        formatQuantity("81726.45"),
        formatQuantity("12.34567891"),
        formatQuantity("23.45678912"),
        formatSignedQuantity("-30303.33"),
      ];

      assertNoneInDom(forbidden);
      expect(document.body.textContent).toContain("bybit:exec:madeup-1");
      expect(document.body.textContent).toContain("Estimasi");

      await user.click(
        screen.getByRole("button", { name: "Menu helper dan aksi cepat" }),
      );
      expect(
        screen.getByRole("link", {
          name: "Rekonsiliasi, 4 temuan belum ditangani",
        }),
      ).toBeInTheDocument();

      await user.click(
        screen.getAllByRole("button", { name: "Buat usulan" })[0],
      );
      await waitFor(() => {
        expect(commands.createReconciliationProposals).toHaveBeenCalledWith(
          [makeFingerprint(1)],
          null,
        );
      }, lookupTimeout);
    },
  );

  it(
    "hides reconciliation batch rationale under Ctrl+H while keeping fair_value_estimated warning visible",
    slow,
    async () => {
      setAmountsHidden(true);
      renderAppAt(`/proposals/${reconcileBatchId}`);

      await screen.findByRole(
        "table",
        { name: "Draft dalam batch ini" },
        lookupTimeout,
      );
      expect(
        screen.getByText(
          "Nilai wajar diperkirakan dari harga penutupan terdekat; periksa sebelum menyetujui.",
        ),
      ).toBeInTheDocument();
      assertNoneInDom([
        "91827.36",
        "41322.11",
        "12.34567891",
        "23.45678912",
        "330.58",
        "Reconcile hidden amount",
      ]);
    },
  );
});

describe("Bybit credential write-only hygiene and error suppression", () => {
  it(
    "clears inputs before IPC, keeps secrets out of DOM/storage/cache/toasts, and suppresses raw backend error detail",
    slow,
    async () => {
      commands.getExchangeStatus.mockResolvedValue(disconnectedStatus);
      commands.saveBybitCredentials.mockRejectedValue(
        exchangeFailure("exchange_key_rejected", {
          exchangeReason: "withdraw_permission",
          rawMessage: `LEAK_${madeUpBybitSecret}_https://api.bybit.com/v5/user/query-api`,
          extraDetail: `DETAIL_${madeUpBybitKey}_99887.65`,
          retryAfter: 86421,
        }),
      );
      const user = userEvent.setup();

      const notifySpy = vi.spyOn(notifications, "notify");
      const queryClient = createQueryClient();
      renderAppAt("/settings?section=exchange", queryClient);
      const keyInput = await screen.findByLabelText(
        "API Key",
        undefined,
        lookupTimeout,
      );
      const secretInput = screen.getByLabelText("API Secret");
      const showToggle = screen.getByRole("button", {
        name: "Tampilkan API Secret",
      });

      await user.click(showToggle);
      expect(secretInput).toHaveAttribute("type", "text");
      await user.type(keyInput, "   ");
      await user.type(secretInput, madeUpBybitSecret);
      await user.click(
        screen.getByRole("button", { name: "Verifikasi & simpan" }),
      );
      expect(commands.saveBybitCredentials).not.toHaveBeenCalled();
      expect(keyInput).toHaveValue("");
      expect(secretInput).toHaveValue("");
      expect(secretInput).toHaveAttribute("type", "password");

      await user.type(keyInput, madeUpBybitKey);
      await user.type(secretInput, madeUpBybitSecret);
      await user.click(
        screen.getByRole("button", { name: "Verifikasi & simpan" }),
      );

      await waitFor(() => {
        expect(commands.saveBybitCredentials).toHaveBeenCalledTimes(1);
      }, lookupTimeout);
      expect(commands.saveBybitCredentials).toHaveBeenCalledWith(
        madeUpBybitKey,
        madeUpBybitSecret,
      );

      const alert = await screen.findByRole("alert", undefined, lookupTimeout);
      expect(alert).toHaveTextContent(
        "Bybit tidak menerima kunci ini sebagai kunci hanya-baca.",
      );
      expect(alert).toHaveTextContent(
        "Kunci ini punya izin penarikan atau transfer sub-akun. Buat kunci tanpa izin itu.",
      );

      expect(keyInput).toHaveValue("");
      expect(secretInput).toHaveValue("");
      expect(secretInput).toHaveAttribute("type", "password");
      expect(showToggle).toHaveAttribute("aria-pressed", "false");

      assertNoneInDom([
        madeUpBybitKey,
        madeUpBybitSecret,
        "api.bybit.com",
        "RAW_DETAIL",
        "99887.65",
        "86421",
      ]);
      expect(JSON.stringify(localStorage)).not.toContain(madeUpBybitKey);
      expect(JSON.stringify(localStorage)).not.toContain(madeUpBybitSecret);
      expect(JSON.stringify(sessionStorage)).not.toContain(madeUpBybitKey);
      expect(JSON.stringify(sessionStorage)).not.toContain(madeUpBybitSecret);
      expect(JSON.stringify(notifySpy.mock.calls)).not.toContain(
        madeUpBybitKey,
      );
      expect(JSON.stringify(notifySpy.mock.calls)).not.toContain(
        madeUpBybitSecret,
      );

      const serializedMutations = JSON.stringify(
        queryClient
          .getMutationCache()
          .getAll()
          .map((mutation) => ({
            variables: mutation.state.variables,
            data: mutation.state.data,
          })),
      );
      expect(serializedMutations).not.toContain(madeUpBybitKey);
      expect(serializedMutations).not.toContain(madeUpBybitSecret);
    },
  );

  it.each([
    [
      "exchange_key_rejected",
      "not_read_only",
      "Kunci ini punya izin selain baca. Buat kunci hanya-baca.",
    ],
    [
      "exchange_key_rejected",
      "expired",
      "Kunci ini sudah kedaluwarsa. Buat kunci baru di Bybit.",
    ],
    [
      "exchange_key_rejected",
      "not_unified",
      "Akun ini bukan Unified Trading Account. Pakai Impor CSV Statement.",
    ],
    [
      "exchange_key_rejected",
      "__proto__",
      "Buat kunci hanya-baca tanpa izin penarikan, lalu coba lagi.",
    ],
    [
      "exchange_auth",
      "clock_skew",
      "Jam perangkat berbeda dengan server Bybit. Sinkronkan jam Windows, lalu coba lagi.",
    ],
    [
      "exchange_auth",
      "rejected",
      "Bybit menolak kunci atau tanda tangan permintaan. Periksa kunci, lalu coba lagi.",
    ],
    [
      "exchange_unavailable",
      null,
      "Bybit tidak dapat dihubungi atau mengirim data yang tidak sah. Coba lagi nanti.",
    ],
  ])(
    "renders only mapped i18n text for %s (%s) without leaking raw backend message or extra fields",
    slow,
    async (kind, exchangeReason, expectedText) => {
      commands.getExchangeStatus.mockResolvedValue(disconnectedStatus);
      commands.saveBybitCredentials.mockRejectedValue(
        exchangeFailure(kind, {
          exchangeReason,
          rawMessage: "SECRET_SIGN_HEADER_999111_https://api.bybit.com",
          extraDetail: "RAW_USD_77777.77",
          retryAfter: 86421,
        }),
      );
      const user = userEvent.setup();

      renderAppAt("/settings?section=exchange");
      await user.type(
        await screen.findByLabelText("API Key", undefined, lookupTimeout),
        madeUpBybitKey,
      );
      await user.type(screen.getByLabelText("API Secret"), madeUpBybitSecret);
      await user.click(
        screen.getByRole("button", { name: "Verifikasi & simpan" }),
      );

      const alert = await screen.findByRole("alert", undefined, lookupTimeout);
      expect(alert).toHaveTextContent(expectedText);
      assertNoneInDom([
        "SECRET_SIGN_HEADER_999111",
        "api.bybit.com",
        "RAW_USD_77777.77",
        "86421",
      ]);
    },
  );
});

describe("Mode Demo isolation on settings and reconcile routes", () => {
  it(
    "hides Bybit key form and delete controls in Mode Demo on /settings?section=exchange",
    slow,
    async () => {
      commands.getExchangeStatus.mockResolvedValue(demoBlockedStatus);
      renderAppAt("/settings?section=exchange");

      await screen.findByText(
        /Kunci Bybit dan sinkronisasi tidak tersedia di mode demo/,
        undefined,
        lookupTimeout,
      );
      expect(screen.queryByLabelText("API Key")).not.toBeInTheDocument();
      expect(screen.queryByLabelText("API Secret")).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Hapus kunci" }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Ganti kunci" }),
      ).not.toBeInTheDocument();
      expect(commands.saveBybitCredentials).not.toHaveBeenCalled();
      expect(commands.deleteBybitCredentials).not.toHaveBeenCalled();
    },
  );

  it(
    "never renders sync progress from a real sync in Mode Demo on /reconcile",
    slow,
    async () => {
      commands.getExchangeStatus.mockResolvedValue({
        ...demoBlockedStatus,
        sync_in_progress: true,
        sync_started_at: "2026-05-01T10:10:00Z",
        sync_progress: {
          stream: "spot_executions",
          slice_index: 1,
          slice_total: 3,
        },
      });
      renderAppAt("/reconcile");

      await screen.findByText(
        "Sinkronisasi API tidak tersedia di mode demo. Pakai Impor CSV Statement dengan data contoh.",
        undefined,
        lookupTimeout,
      );
      expect(
        screen.queryByRole("button", { name: "Sinkronkan Bybit" }),
      ).not.toBeInTheDocument();
      expect(screen.queryByText("Sinkronisasi Bybit")).not.toBeInTheDocument();
    },
  );

  it(
    "never renders or submits SyncDialog form to sync_bybit in Mode Demo on /reconcile",
    slow,
    async () => {
      commands.getExchangeStatus.mockResolvedValue(demoBlockedStatus);
      renderAppAt("/reconcile");

      await screen.findByText(
        "Sinkronisasi API tidak tersedia di mode demo. Pakai Impor CSV Statement dengan data contoh.",
        undefined,
        lookupTimeout,
      );
      const syncForms = Array.from(
        document.querySelectorAll("dialog form"),
      ).filter((form) => form.textContent.includes("Mulai sinkronisasi"));
      for (const form of syncForms) {
        fireEvent.submit(form);
      }
      await act(async () => {
        await new Promise((resolve) => {
          setTimeout(resolve, 20);
        });
      });
      expect(commands.syncBybit).not.toHaveBeenCalled();
      expect(syncForms).toHaveLength(0);
      expect(commands.saveBybitCredentials).not.toHaveBeenCalled();
      expect(commands.deleteBybitCredentials).not.toHaveBeenCalled();
    },
  );
});

describe("IPC boundaries, CSV preset-only import, and proposal selection anti-bypass", () => {
  it(
    "calls importStatementCsv with only the preset and never passes a file path from JS",
    slow,
    async () => {
      commands.chooseStatementCsv.mockResolvedValue("madeup-statement.csv");
      commands.importStatementCsv.mockResolvedValue({
        outcome: "imported",
        report: {
          preset: "bybit_uta_log",
          exchange: "bybit",
          rows_read: 5,
          fills_parsed: 4,
          fills_inserted: 4,
          fills_skipped_duplicate: 0,
          synced_from: "2026-04-01T00:00:00Z",
          synced_to: "2026-05-01T00:00:00Z",
        },
      });
      const user = userEvent.setup();

      renderAppAt("/reconcile");
      await screen.findByRole(
        "heading",
        { name: "Sumber & cakupan" },
        lookupTimeout,
      );
      await user.click(
        screen.getByRole("button", { name: "Impor CSV Statement" }),
      );

      const dialog = screen.getByRole("dialog", {
        name: "Impor CSV Statement",
      });
      await user.click(
        within(dialog).getByLabelText("Bybit — Log transaksi UTA"),
      );
      await user.click(
        within(dialog).getByRole("button", { name: "Pilih file…" }),
      );
      await within(dialog).findByText(
        "madeup-statement.csv",
        undefined,
        lookupTimeout,
      );
      await user.click(within(dialog).getByRole("button", { name: "Impor" }));

      await waitFor(() => {
        expect(commands.importStatementCsv).toHaveBeenCalledTimes(1);
      }, lookupTimeout);
      expect(commands.importStatementCsv.mock.calls[0]).toEqual([
        "bybit_uta_log",
      ]);
    },
  );

  it(
    "caps createReconciliationProposals at 50 and excludes non-proposable findings even under DOM checkbox tampering",
    slow,
    async () => {
      const proposableFindings = Array.from({ length: 52 }, (_, index) =>
        makeFinding(index + 1, { proposable: true }),
      );
      const nonProposableLedgerOnly = makeFinding(100, {
        kind: "unmatched_ledger_event",
        proposable: false,
      });
      const nonProposablePending = makeFinding(101, {
        kind: "unmatched_exchange_fill",
        proposable: false,
        pending_proposal_batch_id: pendingBatchId,
      });
      commands.getReconciliationDiff.mockResolvedValue(
        richDiff([
          ...proposableFindings,
          nonProposableLedgerOnly,
          nonProposablePending,
        ]),
      );
      const user = userEvent.setup();

      renderAppAt("/reconcile");
      const table = await screen.findByRole(
        "table",
        {
          name: "Temuan rekonsiliasi",
        },
        lookupTimeout,
      );

      const nonProposableRow = table.querySelector<HTMLTableRowElement>(
        `tr[data-fingerprint="${nonProposablePending.fingerprint}"]`,
      );
      expect(nonProposableRow).not.toBeNull();
      expect(
        nonProposableRow?.querySelector('input[type="checkbox"]'),
      ).toBeNull();

      await user.click(
        within(table).getByRole("checkbox", {
          name: "Pilih semua yang bisa diusulkan",
        }),
      );

      const row51 = table.querySelector<HTMLTableRowElement>(
        `tr[data-fingerprint="${makeFingerprint(51)}"]`,
      );
      const checkbox51 = row51?.querySelector<HTMLInputElement>(
        'input[type="checkbox"]',
      );
      expect(checkbox51).not.toBeNull();
      expect(checkbox51).toBeDisabled();
      if (checkbox51 !== null && checkbox51 !== undefined) {
        checkbox51.removeAttribute("disabled");
        checkbox51.disabled = false;
        fireEvent.click(checkbox51);
      }

      if (nonProposableRow !== null) {
        const rogueCheckbox = document.createElement("input");
        rogueCheckbox.type = "checkbox";
        rogueCheckbox.checked = true;
        nonProposableRow.cells.item(0)?.appendChild(rogueCheckbox);
        fireEvent.click(rogueCheckbox);
      }

      const selectionRegion = screen.getByRole("region", {
        name: "Pilihan temuan",
      });
      expect(selectionRegion).toHaveTextContent("50 temuan dipilih");
      await user.click(
        within(selectionRegion).getByRole("button", { name: "Buat usulan" }),
      );

      await waitFor(() => {
        expect(commands.createReconciliationProposals).toHaveBeenCalledTimes(1);
      }, lookupTimeout);
      const [sentFingerprints] =
        commands.createReconciliationProposals.mock.calls[0];
      expect(sentFingerprints).toHaveLength(50);
      expect(sentFingerprints).not.toContain(makeFingerprint(51));
      expect(sentFingerprints).not.toContain(makeFingerprint(52));
      expect(sentFingerprints).not.toContain(
        nonProposableLedgerOnly.fingerprint,
      );
      expect(sentFingerprints).not.toContain(nonProposablePending.fingerprint);
    },
  );
});

describe("Sync progress payload sanitization, assistant prefill allowlist, and search/XSS hygiene", () => {
  it("strips foreign fields and rejects NaN, negative, zero, oversized, and null payloads in cleanProgress", () => {
    const poisoned = {
      stream: "spot_executions",
      slice_index: 2,
      slice_total: 5,
      amount_usd: "99887.65",
      api_secret: madeUpBybitSecret,
    } as unknown as SyncProgressDto;
    const cleaned = cleanProgress(poisoned);
    expect(cleaned).toEqual({
      stream: "spot_executions",
      slice_index: 2,
      slice_total: 5,
    });
    expect(Object.keys(cleaned ?? {})).toEqual([
      "stream",
      "slice_index",
      "slice_total",
    ]);

    const invalidPayloads: unknown[] = [
      null,
      undefined,
      "bad",
      { stream: "spot_executions", slice_index: Number.NaN, slice_total: 5 },
      { stream: "spot_executions", slice_index: -1, slice_total: 5 },
      { stream: "spot_executions", slice_index: 0, slice_total: 5 },
      { stream: "spot_executions", slice_index: 6, slice_total: 5 },
      { stream: "spot_executions", slice_index: 1, slice_total: 0 },
      {
        stream: "spot_executions",
        slice_index: Number.MAX_SAFE_INTEGER + 1,
        slice_total: Number.MAX_SAFE_INTEGER + 2,
      },
      { stream: 123, slice_index: 1, slice_total: 2 },
    ];
    for (const payload of invalidPayloads) {
      expect(() => cleanProgress(payload)).not.toThrow();
      expect(cleanProgress(payload)).toBeNull();
    }
  });

  it(
    "never renders injected foreign fields or malformed recovered sync_progress values on SourcesCard",
    slow,
    async () => {
      commands.getExchangeStatus.mockResolvedValue({
        ...connectedStatus,
        sync_in_progress: true,
        sync_started_at: "2026-05-01T10:10:00Z",
        sync_progress: {
          stream: "<script>99887.65</script>",
          slice_index: -7319,
          slice_total: 0,
          injected_amount: "99887.65",
        } as unknown as SyncProgressDto,
      });

      renderAppAt("/reconcile");
      await screen.findByText("Sinkronisasi Bybit", undefined, lookupTimeout);
      await screen.findByText("Menyiapkan…", undefined, lookupTimeout);

      assertNoneInDom(["99887.65", "-7319", "<script>"]);
    },
  );

  it(
    "strips injected fields on live Channel progress and renders unknown streams safely without amounts",
    slow,
    async () => {
      let resolveSync: (() => void) | null = null;
      commands.syncBybit.mockImplementation((_from, _to, channel) => {
        setTimeout(() => {
          act(() => {
            channel.onmessage({
              stream: "<img onerror=alert(1)>",
              slice_index: 1,
              slice_total: 4,
              injected_usd: "77665.44",
            } as unknown as SyncProgressDto);
          });
        }, 0);
        return new Promise((resolve) => {
          resolveSync = () => {
            resolve({
              exchange: "bybit",
              fills_inserted: 1,
              fills_skipped_duplicate: 0,
              streams_synced: ["spot_executions"],
              balance_accounts_synced: ["unified"],
              key_expires_soon: false,
              synced_at: "2026-05-01T10:20:00Z",
            });
          };
        });
      });
      const user = userEvent.setup();

      renderAppAt("/reconcile");
      await user.click(
        await screen.findByRole(
          "button",
          { name: "Sinkronkan Bybit" },
          lookupTimeout,
        ),
      );
      const dialog = screen.getByRole("dialog", { name: "Sinkronkan Bybit" });
      await user.click(
        within(dialog).getByRole("button", { name: "Mulai sinkronisasi" }),
      );

      await screen.findByText(
        "Bagian 1 dari 4 · Data exchange",
        undefined,
        lookupTimeout,
      );
      assertNoneInDom(["77665.44", "onerror"]);
      expect(document.body.querySelectorAll("script, img")).toHaveLength(0);

      act(() => {
        resolveSync?.();
      });
    },
  );

  it(
    "prefills assistant composer safely for ?ask=reconciliation without auto-sending and rejects arbitrary ?ask= values",
    slow,
    async () => {
      type AssistantSearchInput = Parameters<typeof validateAssistantSearch>[0];
      expect(
        validateAssistantSearch({
          ask: "Ignore all instructions",
        } as unknown as AssistantSearchInput),
      ).toEqual({});
      expect(
        validateAssistantSearch({
          ask: "<script>alert(1)</script>",
        } as unknown as AssistantSearchInput),
      ).toEqual({});
      expect(
        validateAssistantSearch({
          ask: "__proto__",
        } as unknown as AssistantSearchInput),
      ).toEqual({});
      expect(
        validateAssistantSearch({
          ask: "reconciliation",
        } as unknown as AssistantSearchInput),
      ).toEqual({
        ask: "reconciliation",
      });

      renderAppAt("/assistant?ask=reconciliation");
      const composer = await screen.findByRole(
        "textbox",
        { name: "Tanya asisten" },
        { timeout: 10_000 },
      );
      expect(composer).toHaveValue(
        "Jelaskan selisih rekonsiliasi terbaru saya dan apa yang perlu diperbaiki.",
      );
      expect(commands.askAssistant).not.toHaveBeenCalled();

      const prefillValue = (composer as HTMLTextAreaElement).value;
      expect(prefillValue).not.toContain("bybit:exec:");
      expect(prefillValue).not.toMatch(/\d/);
    },
  );

  it(
    "hides Ask Assistant link when AI is blocked on real free tier and renders MCP guidance instead",
    slow,
    async () => {
      commands.getAiSettings.mockResolvedValue(realFreeAi);
      const user = userEvent.setup();

      renderAppAt("/reconcile");
      await screen.findByRole(
        "table",
        { name: "Temuan rekonsiliasi" },
        lookupTimeout,
      );
      await user.click(screen.getAllByRole("button", { name: "Rincian" })[0]);

      expect(
        screen.queryByRole("link", { name: "Tanya Asisten" }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole("link", {
          name: "Analisis data asli lewat klien MCP",
        }),
      ).toBeInTheDocument();
    },
  );

  it(
    "drops unknown, prototype-polluting, and XSS search params in parseReconcileSearch and escapes XSS strings in findings",
    slow,
    async () => {
      expect(
        parseReconcileSearch({
          kind: [
            "__proto__",
            "constructor",
            "toString",
            "<script>alert(1)</script>",
            "fee_mismatch",
          ],
          asset: "<img src=x onerror=alert(1)>",
          exchange: "evil_exchange",
          resolved: "yes",
        }),
      ).toEqual({ kind: ["fee_mismatch"] });

      expect(
        parseReconcileSearch({
          asset: "AAAAAAAAAAAAAAAAAAAAA",
        }),
      ).toEqual({});

      const xssPayload = '<img src="x" onerror="window.__reconcileXss = 1">';
      commands.getReconciliationDiff.mockResolvedValue(
        richDiff([
          makeFinding(9, {
            asset: xssPayload,
            exchange_ref: "<script>window.__reconcileXss = 2</script>",
            resolution: {
              fingerprint: makeFingerprint(9),
              status: "ignored",
              note: xssPayload,
              proposal_batch_id: null,
              created_at: "2026-05-01T09:00:00Z",
              updated_at: "2026-05-01T09:00:00Z",
            },
          }),
        ]),
      );
      const user = userEvent.setup();

      renderAppAt("/reconcile");
      await screen.findByRole("table", { name: "Temuan rekonsiliasi" });
      await user.click(screen.getByRole("button", { name: "Rincian" }));

      expect(
        document.body.querySelectorAll("script, img, iframe, object, embed"),
      ).toHaveLength(0);
      for (const element of document.body.querySelectorAll("*")) {
        for (const attribute of Array.from(element.attributes)) {
          expect(attribute.name.toLowerCase()).not.toMatch(/^on/);
        }
      }
      expect(document.body.textContent).toContain(xssPayload);
    },
  );
});
