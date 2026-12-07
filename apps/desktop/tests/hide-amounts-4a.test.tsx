import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearConversation } from "@/app/conversation";
import { clearAll } from "@/app/notifications";
import { setAmountsHidden } from "@/app/privacy";
import type { AiSettingsDto } from "@/app/types";
import type {
  ProposalBatchDto,
  ProposalBatchPreviewDto,
} from "@/features/proposals/api";
import { formatUsd } from "@/lib/format";
import { commands } from "./commands";
import "./dialog";
import { renderAppAt } from "./render";

vi.mock("@/bindings", () => import("./commands"));

const slow = { timeout: 15_000 };
const batchId = "0b5f3c1e-0000-4000-8000-0000000000e1";

const batch: ProposalBatchDto = {
  batch_id: batchId,
  source: "proposal:mcp",
  status: "pending",
  created_at: "2026-03-15T12:00:00Z",
  updated_at: "2026-03-15T12:00:00Z",
  decided_at: null,
  rationale: "Made-up rationale mentioning 4321.5 USD",
  item_count: 1,
  warning_count: 2,
  items: [
    {
      id: "0b5f3c1e-0000-4000-8000-0000000000e2",
      batch_ord: 0,
      status: "pending",
      event_type: "BUY",
      asset: "AAA",
      quantity: "7.25",
      price_usd: "13.5",
      amount_usd: "97.875",
      fee_usd: "0.375",
      note: null,
      reverses_seq: null,
      occurred_at: "2026-03-15T12:00:00Z",
      warnings: [
        {
          code: "amount_recomputed",
          asset: null,
          amounts: { from: "98.1", to: "97.875" },
          text: null,
        },
        {
          code: "ambiguity",
          asset: null,
          amounts: null,
          text: "Made-up ambiguity about 4321.5 USD",
        },
      ],
      resulting_seq: null,
      to_asset: null,
      to_quantity: null,
      updated_at: "2026-03-15T12:00:00Z",
    },
  ],
};

const before = {
  cash: "1234.5",
  capital: "1234.5",
  realized_pnl: "0",
  positions: [],
  event_count: 3,
  head_seq: 3,
  head_chain_hash: "ab".repeat(32),
};

const preview: ProposalBatchPreviewDto = {
  batch_id: batchId,
  valid: true,
  before,
  after: { ...before, cash: "1136.25", event_count: 4 },
  delta: {
    cash: "-98.25",
    capital: "0",
    realized_pnl: "0",
    positions: [],
  },
  item_errors: [],
};

const demoPaid: AiSettingsDto = {
  provider: "gemini",
  model: "test-model",
  fast_model: "test-fast-model",
  default_model: "test-default-model",
  default_fast_model: "test-default-fast-model",
  billing_tier: "paid",
  has_api_key: true,
  rpm_saver: false,
  database_class: "demo",
  allowed_on_active_db: true,
  privacy_block_reason: null,
};

function shownAmounts() {
  return [
    formatUsd("97.875"),
    formatUsd("98.1"),
    formatUsd("1234.5"),
    formatUsd("1136.25"),
  ];
}

beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  Element.prototype.scrollIntoView = vi.fn();
  clearAll();
  clearConversation();
  localStorage.clear();
  await i18next.changeLanguage("id");
  commands.getProposalBatch.mockResolvedValue(batch);
  commands.previewProposalBatch.mockResolvedValue(preview);
  commands.countPendingProposalBatches.mockResolvedValue(4);
  commands.getAiSettings.mockResolvedValue(demoPaid);
  commands.getLlmTelemetry.mockResolvedValue({
    days: 7,
    total_calls: 12,
    cache_hits: 3,
    cache_hit_rate: "0.25",
    rate_limited_calls: 0,
    error_calls: 0,
    total_input_tokens: 1000,
    total_output_tokens: 500,
    avg_latency_ms: 1200,
  });
});

afterEach(() => {
  setAmountsHidden(false);
});

async function openBatch() {
  renderAppAt(`/proposals/${batchId}`);
  await screen.findByRole(
    "table",
    { name: "Draft dalam batch ini" },
    { timeout: 5000 },
  );
  await screen.findByText("Siap disetujui", {}, { timeout: 5000 });
}

describe("hiding amounts on the proposal review", () => {
  it("keeps every amount and free text out of the DOM", slow, async () => {
    setAmountsHidden(true);
    await openBatch();
    const text = document.body.textContent;

    for (const amount of shownAmounts()) {
      expect(text).not.toContain(amount);
    }
    expect(text).not.toContain("4321.5");
    expect(text).not.toContain("Made-up rationale");
    expect(text).not.toContain("Made-up ambiguity");
    expect(screen.getAllByText("••••").length).toBeGreaterThan(5);
    expect(
      screen.getByText(
        "Alasan ini bisa memuat nominal dan sedang disembunyikan.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText("1 peringatan (disembunyikan bersama nominal)"),
    ).toBeInTheDocument();
  });

  it("shows the amounts again when they are not hidden", slow, async () => {
    await openBatch();
    const text = document.body.textContent;

    for (const amount of shownAmounts()) {
      expect(text).toContain(amount);
    }
    expect(text).toContain("Made-up ambiguity");
  });

  it("keeps the pending count visible", slow, async () => {
    setAmountsHidden(true);
    await openBatch();

    expect(
      await screen.findByRole("button", {
        name: /menu helper dan aksi cepat, 4 menunggu tinjauan/i,
      }),
    ).toBeInTheDocument();
  });

  it("follows the dock switch", slow, async () => {
    await openBatch();
    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: /^Menu helper dan aksi cepat/ }),
    );

    await user.click(
      screen.getByRole("button", { name: "Sembunyikan nominal" }),
    );

    await waitFor(() => {
      expect(document.body.textContent).not.toContain(formatUsd("97.875"));
    });
    expect(document.body.textContent).not.toContain("Made-up rationale");
  });
});

describe("hiding amounts on the assistant", () => {
  it("keeps the usage summary visible", slow, async () => {
    setAmountsHidden(true);
    renderAppAt("/assistant");

    const usage = await screen.findByText(
      /7 hari terakhir: 12 pertanyaan/,
      {},
      { timeout: 10_000 },
    );
    expect(
      within(usage).getByRole("link", { name: "Rincian" }),
    ).toBeInTheDocument();
  });
});
