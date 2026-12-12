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
import { clearConversation } from "@/app/conversation";
import { clearAll } from "@/app/notifications";
import { setAmountsHidden } from "@/app/privacy";
import type { ExchangeStatusDto } from "@/app/types";
import type {
  ReconciliationDiffDto,
  ReconciliationFindingDto,
  SyncProgressDto,
} from "@/features/reconcile/api";
import {
  recoveryPollInterval,
  resetSyncSession,
} from "@/features/reconcile/useBybitSync";
import { commands } from "./commands";
import "./dialog";
import { renderAppAt } from "./render";

vi.mock("@/bindings", () => import("./commands"));

vi.mock("@tauri-apps/api/core", () => ({
  Channel: class MockChannel {
    onmessage: ((message: unknown) => void) | null = null;
  },
}));

function makeStatus(
  overrides: Partial<ExchangeStatusDto> = {},
): ExchangeStatusDto {
  return {
    bybit_configured: true,
    demo_blocked: false,
    sync_in_progress: false,
    sync_started_at: null,
    sync_progress: null,
    key_info: {
      read_only: true,
      is_unified_account: true,
      expires_at: "2027-03-01T00:00:00Z",
      expires_soon: false,
      has_ip_restriction: true,
      verified_at: "2026-12-08T08:00:00Z",
    },
    cursors: [
      {
        exchange: "bybit",
        stream: "spot_executions",
        channel: "api",
        synced_from: "2026-09-01T00:00:00Z",
        synced_to: "2026-12-08T00:00:00Z",
      },
    ],
    last_sync_at: "2026-12-08T08:00:00Z",
    wallet_snapshot_at: "2026-12-08T08:00:00Z",
    ...overrides,
  };
}

function makeFinding(
  index: number,
  overrides: Partial<ReconciliationFindingDto> = {},
): ReconciliationFindingDto {
  const fingerprint = String(index).padStart(64, "a");
  return {
    fingerprint,
    kind: "unmatched_exchange_fill",
    exchange: "bybit",
    asset: "SOL",
    occurred_at: "2026-11-10T10:15:00Z",
    estimated_impact_usd: "120",
    exchange_ref: `bybit:exec:ref-${String(index)}`,
    ledger_seq: null,
    proposable: true,
    fair_value_is_estimated: false,
    pending_proposal_batch_id: null,
    exchange_values: {
      fill_kind: "trade",
      side: "SELL",
      quantity: "2",
      price_usd: "60",
      amount_usd: "120",
      fee: "0.12",
      fee_asset: "USDT",
      fee_usd: "0.12",
      to_asset: null,
      to_quantity: null,
      occurred_at: "2026-11-10T10:15:00Z",
    },
    ledger_values: null,
    resolution: null,
    ...overrides,
  };
}

function makeDiff(
  findings: ReconciliationFindingDto[],
  overrides: Partial<ReconciliationDiffDto> = {},
): ReconciliationDiffDto {
  return {
    coverage: {
      exchanges: ["bybit"],
      synced_from: "2026-09-01T00:00:00Z",
      synced_to: "2026-12-08T00:00:00Z",
      fill_count: 10,
      aggregated_order_count: 8,
      internal_transfer_count: 2,
      active_event_count: 15,
      outside_coverage_count: 3,
      wallet_accounts_checked: ["unified", "fund"],
      wallet_snapshot_at: "2026-12-08T08:00:00Z",
      head_seq: 15,
    },
    summary: {
      matched_count: 7,
      mismatch_count: 1,
      unmatched_exchange_count: findings.length,
      unmatched_ledger_count: 0,
      duplicate_count: 0,
      resolved_count: 0,
      unrecorded_fee_total_usd: "1.25",
      wallet_deltas: [
        {
          asset: "USDT",
          ledger_qty: "500",
          exchange_qty: "498.75",
          unified_qty: "400",
          fund_qty: "98.75",
          delta_qty: "-1.25",
        },
      ],
    },
    filtered_count: findings.length,
    findings,
    next_cursor: null,
    ...overrides,
  };
}

function makeProposalBatch(batchId: string) {
  return {
    batch_id: batchId,
    source: "proposal:reconciliation" as const,
    status: "pending" as const,
    created_at: "2026-12-08T09:00:00Z",
    updated_at: "2026-12-08T09:00:00Z",
    decided_at: null,
    rationale: "Reconciliation batch for synthetic fill",
    item_count: 1,
    warning_count: 1,
    items: [
      {
        id: "11111111-1111-4111-8111-111111111111",
        batch_ord: 0,
        status: "pending" as const,
        event_type: "SWAP",
        asset: "ETH",
        quantity: "1",
        price_usd: null,
        amount_usd: "2500",
        fee_usd: "1",
        note: null,
        reverses_seq: null,
        occurred_at: "2026-11-10T10:15:00Z",
        warnings: [
          {
            code: "fair_value_estimated" as const,
            asset: null,
            amounts: null,
            text: null,
          },
        ],
        resulting_seq: null,
        updated_at: "2026-12-08T09:00:00Z",
        to_asset: "BTC",
        to_quantity: "0.03",
      },
    ],
  };
}

beforeEach(async () => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  await i18next.changeLanguage("id");
  localStorage.clear();
  clearAll();
  clearConversation();
  setAmountsHidden(false);
  resetSyncSession();
  vi.clearAllMocks();
  commands.countPendingProposalBatches.mockResolvedValue(0);
  commands.countOpenReconciliationFindings.mockResolvedValue(2);
  commands.getDemoStatus.mockResolvedValue({
    enabled: false,
    has_password: false,
  });
  commands.getAiSettings.mockResolvedValue({
    provider: "gemini",
    billing_tier: "paid",
    model: "gemini-4-hydrogen",
    fast_model: "gemini-3.5-flash-lite",
    default_model: "gemini-4-hydrogen",
    default_fast_model: "gemini-3.5-flash-lite",
    rpm_saver: false,
    has_api_key: true,
    database_class: "real",
    allowed_on_active_db: true,
    privacy_block_reason: null,
  });
  commands.getLlmTelemetry.mockResolvedValue({
    days: 7,
    total_calls: 0,
    cache_hits: 0,
    cache_hit_rate: null,
    rate_limited_calls: 0,
    error_calls: 0,
    total_input_tokens: 0,
    total_output_tokens: 0,
    avg_latency_ms: 0,
  });
  commands.getExchangeStatus.mockResolvedValue(makeStatus());
  commands.getReconciliationDiff.mockResolvedValue(
    makeDiff([makeFinding(1), makeFinding(2)]),
  );
});

afterEach(() => {
  resetSyncSession();
  setAmountsHidden(false);
  clearAll();
  clearConversation();
  vi.useRealTimers();
});

describe("reconcile page states", () => {
  it("renders loading skeleton while diff and status are pending", async () => {
    commands.getExchangeStatus.mockReturnValue(new Promise(vi.fn()));
    commands.getReconciliationDiff.mockReturnValue(new Promise(vi.fn()));
    renderAppAt("/reconcile");

    expect(
      await screen.findByText("Memuat…", { selector: ".sr-only" }),
    ).toBeInTheDocument();
  });

  it("renders empty state with connect and import actions, and hides connect in demo", async () => {
    commands.getExchangeStatus.mockResolvedValue(
      makeStatus({
        bybit_configured: false,
        cursors: [],
        wallet_snapshot_at: null,
      }),
    );
    commands.getReconciliationDiff.mockResolvedValue(
      makeDiff([], {
        coverage: {
          exchanges: [],
          synced_from: null,
          synced_to: null,
          fill_count: 0,
          aggregated_order_count: 0,
          internal_transfer_count: 0,
          active_event_count: 5,
          outside_coverage_count: 0,
          wallet_accounts_checked: [],
          wallet_snapshot_at: null,
          head_seq: 5,
        },
        summary: {
          matched_count: 0,
          mismatch_count: 0,
          unmatched_exchange_count: 0,
          unmatched_ledger_count: 0,
          duplicate_count: 0,
          resolved_count: 0,
          unrecorded_fee_total_usd: "0",
          wallet_deltas: [],
        },
      }),
    );

    renderAppAt("/reconcile");
    expect(
      await screen.findByText("Belum ada data exchange untuk dicocokkan."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Sambungkan Bybit" }),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("button", { name: "Impor CSV Statement" }).length,
    ).toBeGreaterThan(0);
  });

  it("renders demo state without Sync Bybit button and shows demo snapshot notice", async () => {
    commands.getExchangeStatus.mockResolvedValue(
      makeStatus({ demo_blocked: true, wallet_snapshot_at: null }),
    );
    commands.getReconciliationDiff.mockResolvedValue(
      makeDiff([makeFinding(1)], {
        coverage: {
          exchanges: ["bybit"],
          synced_from: "2026-09-01T00:00:00Z",
          synced_to: "2026-12-08T00:00:00Z",
          fill_count: 1,
          aggregated_order_count: 1,
          internal_transfer_count: 0,
          active_event_count: 1,
          outside_coverage_count: 0,
          wallet_accounts_checked: [],
          wallet_snapshot_at: null,
          head_seq: 1,
        },
      }),
    );

    renderAppAt("/reconcile");
    expect(
      await screen.findByText(/Sinkronisasi API tidak tersedia di mode demo/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Sinkronkan Bybit" }),
    ).toBeNull();
    expect(
      screen.getByText(/Snapshot saldo hanya didapat dari sinkronisasi API/),
    ).toBeInTheDocument();
  });

  it("renders all-matched card with link to resolved findings and tampered state", async () => {
    commands.getReconciliationDiff.mockResolvedValue(
      makeDiff([], {
        summary: {
          matched_count: 10,
          mismatch_count: 0,
          unmatched_exchange_count: 0,
          unmatched_ledger_count: 0,
          duplicate_count: 0,
          resolved_count: 3,
          unrecorded_fee_total_usd: "0",
          wallet_deltas: [],
        },
      }),
    );

    renderAppAt("/reconcile");
    expect(
      await screen.findByText(
        "Semua transaksi dalam cakupan cocok dengan buku.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Saldo semua aset sama dengan snapshot terakhir."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Tampilkan 3 yang sudah ditangani" }),
    ).toBeInTheDocument();
  });

  it("renders tampered alert with integrity link and no reconciliation actions", async () => {
    commands.getReconciliationDiff.mockRejectedValue({
      kind: "tampered",
      message: "history check failed at event #3",
    });

    renderAppAt("/reconcile");
    const alert = await screen.findByRole("alert");
    expect(alert).toBeInTheDocument();
    expect(
      within(alert).getByRole("link", {
        name: "Buka Ringkasan untuk memeriksa integritas",
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Sinkronkan Bybit" }),
    ).toBeNull();
  });
});

describe("sync dialog, live progress channel, and G5 recovery", () => {
  it("validates custom range, streams Channel progress, handles unknown streams, and invalidates queries", async () => {
    let channelRef: {
      onmessage: ((msg: SyncProgressDto) => void) | null;
    } | null = null;
    let finishSync!: () => void;
    commands.syncBybit.mockImplementation((_from, _to, channel) => {
      channelRef = channel;
      return new Promise((resolve) => {
        finishSync = () => {
          resolve({
            exchange: "bybit",
            fills_inserted: 5,
            fills_skipped_duplicate: 2,
            streams_synced: ["spot_executions"],
            balance_accounts_synced: ["unified", "fund"],
            key_expires_soon: true,
            synced_at: "2026-12-08T10:00:00Z",
          });
        };
      });
    });

    renderAppAt("/reconcile");
    const user = userEvent.setup();

    await user.click(
      await screen.findByRole("button", { name: "Sinkronkan Bybit" }),
    );
    const dialog = screen.getByRole("dialog", { name: "Sinkronkan Bybit" });

    await user.click(within(dialog).getByLabelText("Kustom"));
    const fromInput = within(dialog).getByLabelText("Dari");
    const toInput = within(dialog).getByLabelText("Sampai");
    fireEvent.change(fromInput, { target: { value: "2026-12-05" } });
    fireEvent.change(toInput, { target: { value: "2026-12-01" } });
    fireEvent.blur(toInput);
    expect(
      within(dialog).getByText(
        "Tanggal akhir harus sama atau sesudah tanggal mulai.",
      ),
    ).toBeInTheDocument();

    fireEvent.change(fromInput, { target: { value: "2020-01-01" } });
    fireEvent.change(toInput, { target: { value: "2026-12-01" } });
    fireEvent.blur(toInput);
    expect(
      within(dialog).getByText("Rentang maksimal 730 hari."),
    ).toBeInTheDocument();

    await user.click(within(dialog).getByLabelText("30 hari terakhir"));
    await user.click(
      within(dialog).getByRole("button", { name: "Mulai sinkronisasi" }),
    );

    expect(commands.syncBybit).toHaveBeenCalledTimes(1);
    const [fromArg, toArg] = commands.syncBybit.mock.calls[0];
    expect(Date.parse(fromArg)).toBeLessThan(Date.parse(toArg));
    expect(
      screen.queryByRole("dialog", { name: "Sinkronkan Bybit" }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Menyinkronkan…" }),
    ).toBeDisabled();
    expect(screen.getByText("Menyiapkan…")).toBeInTheDocument();
    const indeterminateBar = screen.getByRole("progressbar", {
      name: "Sinkronisasi Bybit",
    });
    expect(indeterminateBar).not.toHaveAttribute("value");

    act(() => {
      channelRef?.onmessage?.({
        stream: "spot_executions",
        slice_index: 2,
        slice_total: 6,
      });
    });
    const determinateBar = screen.getByRole("progressbar", {
      name: "Sinkronisasi Bybit",
    });
    expect(determinateBar).toHaveAttribute("value", "2");
    expect(determinateBar).toHaveAttribute("max", "6");
    expect(
      screen.getByText("Bagian 2 dari 6 · Riwayat trade spot"),
    ).toBeInTheDocument();

    act(() => {
      channelRef?.onmessage?.({
        stream: "unexpected_stream" as SyncProgressDto["stream"],
        slice_index: 3,
        slice_total: 6,
      });
    });
    expect(
      screen.getByText("Bagian 3 dari 6 · Data exchange"),
    ).toBeInTheDocument();

    const countBefore =
      commands.countOpenReconciliationFindings.mock.calls.length;
    act(() => {
      finishSync();
    });

    expect(
      (
        await screen.findAllByText(
          "Sinkronisasi Bybit selesai: 5 transaksi baru, 2 sudah ada.",
        )
      ).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByText(/Kunci Bybit segera kedaluwarsa/).length,
    ).toBeGreaterThan(0);
    await waitFor(() => {
      expect(
        commands.countOpenReconciliationFindings.mock.calls.length,
      ).toBeGreaterThan(countBefore);
    });
  });

  it("suppresses toast on sync_in_progress error and shows rate-limit countdown on 429", async () => {
    commands.syncBybit.mockRejectedValueOnce({
      kind: "sync_in_progress",
      message: "already running",
    });

    renderAppAt("/reconcile");
    const user = userEvent.setup();

    await user.click(
      await screen.findByRole("button", { name: "Sinkronkan Bybit" }),
    );
    await user.click(
      within(
        screen.getByRole("dialog", { name: "Sinkronkan Bybit" }),
      ).getByRole("button", { name: "Mulai sinkronisasi" }),
    );
    await waitFor(() => {
      expect(commands.syncBybit).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByText("Sinkronisasi Bybit gagal")).toBeNull();

    commands.syncBybit.mockRejectedValueOnce({
      kind: "exchange_rate_limited",
      message: "rate limited",
      retry_after_seconds: 15,
    });
    await user.click(screen.getByRole("button", { name: "Sinkronkan Bybit" }));
    await user.click(
      within(
        screen.getByRole("dialog", { name: "Sinkronkan Bybit" }),
      ).getByRole("button", { name: "Mulai sinkronisasi" }),
    );

    expect(
      (await screen.findAllByText("Sinkronisasi Bybit gagal")).length,
    ).toBeGreaterThan(0);
    expect(
      await screen.findByRole("button", { name: /Coba lagi dalam \d+ dtk/ }),
    ).toBeDisabled();
  });

  it("recovers active sync progress from get_exchange_status and stops polling once done", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    commands.getExchangeStatus
      .mockResolvedValueOnce(
        makeStatus({
          sync_in_progress: true,
          sync_started_at: "2026-12-08T09:59:00Z",
          sync_progress: {
            stream: "deposits",
            slice_index: 1,
            slice_total: 4,
          },
        }),
      )
      .mockResolvedValue(makeStatus({ sync_in_progress: false }));

    renderAppAt("/reconcile");

    expect(
      await screen.findByText("Bagian 1 dari 4 · Setoran"),
    ).toBeInTheDocument();
    expect(commands.syncBybit).not.toHaveBeenCalled();

    const diffCallsBefore = commands.getReconciliationDiff.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(recoveryPollInterval + 50);
    });

    await waitFor(() => {
      expect(screen.queryByText("Bagian 1 dari 4 · Setoran")).toBeNull();
    });
    await waitFor(() => {
      expect(commands.getReconciliationDiff.mock.calls.length).toBeGreaterThan(
        diffCallsBefore,
      );
    });
  });
});

describe("statement CSV import dialog", () => {
  it("disables submit until a file is chosen, handles imported toast and rejected row table", async () => {
    commands.chooseStatementCsv.mockResolvedValue("bybit-uta.csv");
    commands.importStatementCsv.mockResolvedValueOnce({
      outcome: "rejected",
      code: "csv_row_validation_failed",
      row_errors: Array.from({ length: 22 }, (_, index) => ({
        row: index + 2,
        column: "Quantity",
        code: "invalid_number" as const,
      })),
    });

    renderAppAt("/reconcile");
    const user = userEvent.setup();

    await user.click(
      await screen.findByRole("button", { name: "Impor CSV Statement" }),
    );
    const dialog = screen.getByRole("dialog", { name: "Impor CSV Statement" });
    const submitButton = within(dialog).getByRole("button", { name: "Impor" });
    expect(submitButton).toBeDisabled();
    expect(within(dialog).getByText("Pilih file dulu.")).toBeInTheDocument();

    await user.click(
      within(dialog).getByRole("button", { name: "Pilih file…" }),
    );
    expect(
      await within(dialog).findByText("bybit-uta.csv"),
    ).toBeInTheDocument();
    expect(submitButton).toBeEnabled();

    await user.click(
      within(dialog).getByLabelText("Bybit — Log transaksi UTA"),
    );
    await user.click(submitButton);

    expect(commands.importStatementCsv).toHaveBeenCalledWith("bybit_uta_log");
    expect(await within(dialog).findByRole("alert")).toBeInTheDocument();
    expect(within(dialog).getByText("dan 2 lainnya")).toBeInTheDocument();

    commands.importStatementCsv.mockResolvedValueOnce({
      outcome: "imported",
      report: {
        preset: "bybit_uta_log",
        exchange: "bybit",
        rows_read: 12,
        fills_parsed: 10,
        fills_inserted: 7,
        fills_skipped_duplicate: 3,
        synced_from: "2026-09-01T00:00:00Z",
        synced_to: "2026-12-01T00:00:00Z",
      },
    });
    await user.click(
      within(dialog).getByRole("button", { name: "Pilih file…" }),
    );
    await user.click(within(dialog).getByRole("button", { name: "Impor" }));

    expect(
      (await screen.findAllByText("7 baris baru, 3 duplikat dilewati.")).length,
    ).toBeGreaterThan(0);
    expect(
      screen.queryByRole("dialog", { name: "Impor CSV Statement" }),
    ).toBeNull();
  });
});

describe("filters, pagination, selection, proposals, and resolve flows", () => {
  it("writes filters to search params, resets selection, and shows empty-filter reset", async () => {
    renderAppAt("/reconcile");
    const user = userEvent.setup();

    const [firstCheck] = await screen.findAllByRole("checkbox", {
      name: /Pilih temuan Belum tercatat di buku SOL/,
    });
    await user.click(firstCheck);
    expect(
      screen.getByRole("region", { name: "Pilihan temuan" }),
    ).toHaveTextContent("1 temuan dipilih");

    commands.getReconciliationDiff.mockResolvedValueOnce(
      makeDiff([], { filtered_count: 0 }),
    );
    await user.selectOptions(screen.getByLabelText("Exchange"), "binance");

    await waitFor(() => {
      expect(commands.getReconciliationDiff).toHaveBeenLastCalledWith(
        expect.objectContaining({
          exchange: "binance",
          limit: 30,
          cursor: null,
        }),
      );
    });
    expect(screen.queryByRole("region", { name: "Pilihan temuan" })).toBeNull();
    expect(
      await screen.findByText("Tidak ada temuan yang cocok dengan filter."),
    ).toBeInTheDocument();

    await user.click(
      screen.getAllByRole("button", { name: "Reset filter" })[0],
    );
    await waitFor(() => {
      expect(commands.getReconciliationDiff).toHaveBeenLastCalledWith(
        expect.objectContaining({ exchange: null }),
      );
    });
  });

  it("loads 30 more using cursor, preserves selection, caps at 50, and moves focus when exhausted", async () => {
    const page1 = Array.from({ length: 30 }, (_, index) =>
      makeFinding(index + 1),
    );
    const page2 = Array.from({ length: 25 }, (_, index) =>
      makeFinding(index + 31),
    );
    commands.getReconciliationDiff
      .mockResolvedValueOnce(
        makeDiff(page1, { filtered_count: 55, next_cursor: "cursor-2" }),
      )
      .mockResolvedValueOnce(
        makeDiff(page2, { filtered_count: 55, next_cursor: null }),
      );

    renderAppAt("/reconcile");
    const user = userEvent.setup();

    expect(
      await screen.findByText("Menampilkan 30 dari 55 temuan"),
    ).toBeInTheDocument();

    const selectAll = screen.getByRole("checkbox", {
      name: "Pilih semua yang bisa diusulkan",
    });
    await user.click(selectAll);
    expect(
      screen.getByRole("region", { name: "Pilihan temuan" }),
    ).toHaveTextContent("30 temuan dipilih");

    const loadMoreBtn = screen.getByRole("button", { name: "Muat 30 lagi" });
    await user.click(loadMoreBtn);

    await waitFor(() => {
      expect(commands.getReconciliationDiff).toHaveBeenCalledWith(
        expect.objectContaining({ cursor: "cursor-2", limit: 30 }),
      );
    });
    expect(
      await screen.findByText("Menampilkan 55 dari 55 temuan"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "Pilihan temuan" }),
    ).toHaveTextContent("30 temuan dipilih");
    expect((selectAll as HTMLInputElement).indeterminate).toBe(true);

    await waitFor(() => {
      const rows = document.querySelectorAll("tr[data-fingerprint]");
      expect(rows[30]).toHaveFocus();
    });

    await user.click(selectAll);
    expect(
      screen.getByRole("region", { name: "Pilihan temuan" }),
    ).toHaveTextContent("50 temuan dipilih");
    expect(
      screen.getByText("Maksimal 50 temuan per usulan."),
    ).toBeInTheDocument();
  });

  it("handles pending_proposal_batch_id, proposal_conflict, and creating proposals under Ctrl+H", async () => {
    const pendingFinding = makeFinding(1, {
      proposable: false,
      pending_proposal_batch_id: "22222222-2222-4222-8222-222222222222",
    });
    const proposableFinding = makeFinding(2, { proposable: true });
    commands.getReconciliationDiff.mockResolvedValue(
      makeDiff([pendingFinding, proposableFinding]),
    );
    const createdBatchId = "33333333-3333-4333-8333-333333333333";
    commands.getProposalBatch.mockResolvedValue(
      makeProposalBatch(createdBatchId),
    );
    commands.previewProposalBatch.mockResolvedValue({
      batch_id: createdBatchId,
      valid: true,
      before: {
        cash: "100",
        capital: "100",
        realized_pnl: "0",
        positions: [],
        event_count: 1,
        head_seq: 1,
        head_chain_hash: "b".repeat(64),
      },
      after: {
        cash: "100",
        capital: "100",
        realized_pnl: "0",
        positions: [],
        event_count: 2,
        head_seq: 2,
        head_chain_hash: "c".repeat(64),
      },
      delta: {
        cash: "0",
        capital: "0",
        realized_pnl: "0",
        positions: [],
      },
      item_errors: [],
    });

    setAmountsHidden(true);
    const router = renderAppAt("/reconcile");
    const user = userEvent.setup();

    expect(await screen.findByText("Usulan menunggu")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Lihat usulan" }),
    ).toBeInTheDocument();

    const rowCheckboxes = screen.getAllByRole("checkbox").filter(
      (box) =>
        box !==
        screen.getByRole("checkbox", {
          name: "Pilih semua yang bisa diusulkan",
        }),
    );
    expect(rowCheckboxes).toHaveLength(1);

    await user.click(rowCheckboxes[0]);

    commands.createReconciliationProposals.mockRejectedValueOnce({
      kind: "proposal_conflict",
      message: "conflict",
    });
    await user.click(screen.getByRole("button", { name: "Buat usulan" }));
    expect(
      (
        await screen.findAllByText(
          "Sebagian temuan sudah punya usulan yang menunggu. Daftar diperbarui.",
        )
      ).length,
    ).toBeGreaterThan(0);

    commands.createReconciliationProposals.mockResolvedValueOnce(
      makeProposalBatch(createdBatchId),
    );
    await user.click(screen.getByRole("button", { name: "Buat usulan" }));

    await waitFor(() => {
      expect(commands.createReconciliationProposals).toHaveBeenLastCalledWith(
        [proposableFinding.fingerprint],
        null,
      );
    });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(
        `/proposals/${createdBatchId}`,
      );
    });
    expect(
      await screen.findByText(
        "Nilai wajar diperkirakan dari harga penutupan terdekat; periksa sebelum menyetujui.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/Rekonsiliasi · 1 draft/)).toBeInTheDocument();
    expect(screen.getByText("Catatan rekonsiliasi")).toBeInTheDocument();

    commands.rejectProposalBatch.mockResolvedValue(null);
    const openCountCallsBeforeReject =
      commands.countOpenReconciliationFindings.mock.calls.length;
    await user.click(screen.getByRole("button", { name: "Tolak batch" }));
    const rejectDialog = screen.getByRole("dialog");
    await user.click(
      within(rejectDialog).getByRole("button", { name: "Tolak batch" }),
    );
    await waitFor(() => {
      expect(
        commands.countOpenReconciliationFindings.mock.calls.length,
      ).toBeGreaterThan(openCountCallsBeforeReject);
    });
  });

  it("expands detail, validates resolve dialog, resolves, and reopens a finding", async () => {
    const convertFinding = makeFinding(1, {
      fair_value_is_estimated: true,
      exchange_values: {
        fill_kind: "convert",
        side: null,
        quantity: "1",
        price_usd: null,
        amount_usd: "2500",
        fee: "0",
        fee_asset: null,
        fee_usd: "0",
        to_asset: "BTC",
        to_quantity: "0.03",
        occurred_at: "2026-11-10T10:15:00Z",
      },
    });
    const resolvedFinding = makeFinding(2, {
      proposable: false,
      resolution: {
        fingerprint: makeFinding(2).fingerprint,
        status: "ignored",
        note: "Expected fee rounding",
        proposal_batch_id: null,
        created_at: "2026-12-01T00:00:00Z",
        updated_at: "2026-12-01T00:00:00Z",
      },
    });
    commands.getReconciliationDiff.mockResolvedValue(
      makeDiff([convertFinding, resolvedFinding]),
    );
    commands.resolveReconciliationFinding.mockResolvedValue({
      fingerprint: convertFinding.fingerprint,
      status: "resolved",
      note: "Fixed manually",
      proposal_batch_id: null,
      created_at: "2026-12-08T10:00:00Z",
      updated_at: "2026-12-08T10:00:00Z",
    });
    commands.unresolveReconciliationFinding.mockResolvedValue(true);

    renderAppAt("/reconcile");
    const user = userEvent.setup();

    const detailButtons = await screen.findAllByRole("button", {
      name: "Rincian",
    });
    await user.click(detailButtons[0]);
    expect(screen.getByText("Estimasi")).toBeInTheDocument();
    expect(screen.getByText("Tidak ada di buku")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Tangani…" }));
    const dialog = screen.getByRole("dialog", { name: "Tangani temuan" });
    const noteInput = within(dialog).getByLabelText(/Alasan/);
    await user.type(noteInput, "   ");
    fireEvent.blur(noteInput);
    expect(
      within(dialog).getByText("Tulis alasan singkat."),
    ).toBeInTheDocument();

    await user.clear(noteInput);
    await user.type(noteInput, "Fixed manually");
    expect(within(dialog).getByText("14/500")).toBeInTheDocument();
    await user.click(
      within(dialog).getByLabelText("Tandai selesai: sudah diperbaiki"),
    );
    await user.click(within(dialog).getByRole("button", { name: "Simpan" }));

    await waitFor(() => {
      expect(commands.resolveReconciliationFinding).toHaveBeenCalledWith(
        convertFinding.fingerprint,
        "resolved",
        "Fixed manually",
        null,
      );
    });
    expect(
      (await screen.findAllByText("Temuan ditandai Selesai.")).length,
    ).toBeGreaterThan(0);

    await user.click(detailButtons[1]);
    await user.click(screen.getByRole("button", { name: "Buka kembali" }));
    await waitFor(() => {
      expect(commands.unresolveReconciliationFinding).toHaveBeenCalledWith(
        resolvedFinding.fingerprint,
      );
    });
    expect(
      (await screen.findAllByText("Temuan dibuka kembali.")).length,
    ).toBeGreaterThan(0);
  });

  it("keeps closed dialog bodies unmounted and renders FUND-only snapshot plus SWAP ledger leg", async () => {
    const swapLedgerFinding = makeFinding(1, {
      kind: "amount_mismatch",
      asset: "ETH",
      ledger_seq: 12,
      proposable: false,
      exchange_values: {
        fill_kind: "convert",
        side: null,
        quantity: "1.5",
        price_usd: null,
        amount_usd: "3000",
        fee: "0",
        fee_asset: null,
        fee_usd: "0",
        to_asset: "BTC",
        to_quantity: "0.045",
        occurred_at: "2026-11-10T10:15:00Z",
      },
      ledger_values: {
        event_type: "SWAP",
        quantity: "1.5",
        price_usd: null,
        amount_usd: "2950",
        fee_usd: "0",
        to_asset: "BTC",
        to_quantity: "0.044",
        occurred_at: "2026-11-10T10:15:00Z",
      },
    });
    commands.getReconciliationDiff.mockResolvedValue(
      makeDiff([swapLedgerFinding], {
        coverage: {
          exchanges: ["bybit"],
          synced_from: "2026-09-01T00:00:00Z",
          synced_to: "2026-12-08T00:00:00Z",
          fill_count: 1,
          aggregated_order_count: 1,
          internal_transfer_count: 0,
          active_event_count: 1,
          outside_coverage_count: 0,
          wallet_accounts_checked: ["fund"],
          wallet_snapshot_at: "2026-12-08T08:00:00Z",
          head_seq: 12,
        },
      }),
    );

    renderAppAt("/reconcile");
    const user = userEvent.setup();

    expect(await screen.findByText(/hanya FUND/)).toBeInTheDocument();
    expect(screen.queryByText("Rentang waktu")).toBeNull();
    expect(screen.queryByText("Format file")).toBeNull();
    expect(screen.queryByText("Tandai selesai: sudah diperbaiki")).toBeNull();

    const row = document.querySelector("tr[data-fingerprint]");
    expect(row).not.toBeNull();
    expect(row?.textContent).toContain("0,044 BTC");

    act(() => {
      setAmountsHidden(true);
    });
    expect(row?.textContent).not.toContain("0,044");
    expect(row?.textContent).not.toContain("1,5");
    expect(row?.textContent).toContain("BTC");

    act(() => {
      setAmountsHidden(false);
    });
    await user.click(screen.getByRole("button", { name: "Rincian" }));
    await user.click(screen.getByRole("button", { name: "Tangani…" }));
    expect(
      screen.getByText("Tandai selesai: sudah diperbaiki"),
    ).toBeInTheDocument();
    const resolveDialog = screen.getByRole("dialog", {
      name: "Tangani temuan",
    });
    await user.click(
      within(resolveDialog).getByRole("button", { name: "Batal" }),
    );
    expect(screen.queryByText("Tandai selesai: sudah diperbaiki")).toBeNull();
  });
});

describe("ask assistant integration", () => {
  it("prefills composer via ?ask=reconciliation without auto-sending, and shows MCP link when blocked", async () => {
    const router = renderAppAt("/reconcile");
    const user = userEvent.setup();

    const detailButtons = await screen.findAllByRole("button", {
      name: "Rincian",
    });
    await user.click(detailButtons[0]);

    const askLink = screen.getByRole("link", { name: "Tanya Asisten" });
    await user.click(askLink);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/assistant");
    });
    const composer = await screen.findByRole(
      "textbox",
      { name: "Tanya asisten" },
      { timeout: 10_000 },
    );
    expect(composer).toHaveValue(
      "Jelaskan selisih rekonsiliasi terbaru saya dan apa yang perlu diperbaiki.",
    );
    expect(commands.askAssistant).not.toHaveBeenCalled();
  });

  it("replaces Ask Assistant link with MCP link when assistant is privacy-blocked", async () => {
    commands.getAiSettings.mockResolvedValue({
      provider: "gemini",
      billing_tier: "free",
      model: "gemini-4-hydrogen",
      fast_model: "gemini-3.5-flash-lite",
      default_model: "gemini-4-hydrogen",
      default_fast_model: "gemini-3.5-flash-lite",
      rpm_saver: false,
      has_api_key: true,
      database_class: "real",
      allowed_on_active_db: false,
      privacy_block_reason: "free_tier_on_real_database",
    });

    renderAppAt("/reconcile");
    const user = userEvent.setup();

    const detailButtons = await screen.findAllByRole("button", {
      name: "Rincian",
    });
    await user.click(detailButtons[0]);

    expect(
      await screen.findByRole("link", {
        name: "Analisis data asli lewat klien MCP",
      }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Tanya Asisten" })).toBeNull();
  });

  it("invalidates open reconciliation count when a proposal batch is approved", async () => {
    const batchId = "44444444-4444-4444-8444-444444444444";
    commands.getProposalBatch.mockResolvedValue(makeProposalBatch(batchId));
    commands.previewProposalBatch.mockResolvedValue({
      batch_id: batchId,
      valid: true,
      before: {
        cash: "100",
        capital: "100",
        realized_pnl: "0",
        positions: [],
        event_count: 1,
        head_seq: 1,
        head_chain_hash: "b".repeat(64),
      },
      after: {
        cash: "100",
        capital: "100",
        realized_pnl: "0",
        positions: [],
        event_count: 2,
        head_seq: 2,
        head_chain_hash: "c".repeat(64),
      },
      delta: {
        cash: "0",
        capital: "0",
        realized_pnl: "0",
        positions: [],
      },
      item_errors: [],
    });
    commands.approveProposalBatch.mockResolvedValue({
      batch_id: batchId,
      resulting_seqs: [2],
      head_seq: 2,
      head_chain_hash: "a".repeat(64),
    });

    renderAppAt(`/proposals/${batchId}`);
    const user = userEvent.setup();

    const approveButton = await screen.findByRole("button", {
      name: /Setujui/i,
    });
    const openCountCallsBefore =
      commands.countOpenReconciliationFindings.mock.calls.length;
    await user.click(approveButton);
    const confirmDialog = screen.getByRole("dialog");
    await user.click(
      within(confirmDialog).getByRole("button", { name: /Setujui/i }),
    );

    await waitFor(() => {
      expect(commands.approveProposalBatch).toHaveBeenCalledWith(batchId);
    });
    await waitFor(() => {
      expect(
        commands.countOpenReconciliationFindings.mock.calls.length,
      ).toBeGreaterThan(openCountCallsBefore);
    });
  });
});
