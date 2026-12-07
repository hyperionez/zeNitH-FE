import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearConversation,
  conversationTurns,
  settleTurn,
  startTurn,
} from "@/app/conversation";
import { clearAll } from "@/app/notifications";
import { setAmountsHidden } from "@/app/privacy";
import type { AiSettingsDto, LlmTelemetryDto } from "@/app/types";
import type { AssistantReplyDto } from "@/features/assistant/api";
import { SafeMarkdown } from "@/features/assistant/SafeMarkdown";
import type {
  ProposalBatchDto,
  ProposalBatchPreviewDto,
} from "@/features/proposals/api";
import { commands } from "./commands";
import "./dialog";
import { renderAppAt } from "./render";

vi.mock("@/bindings", () => import("./commands"));

const slow = { timeout: 15_000 };
const madeUpKey = "made-up-secret-key-9x2k";
const batchId = "0b5f3c1e-0000-4000-8000-0000000000f1";

const demoFree: AiSettingsDto = {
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

const realFree: AiSettingsDto = {
  ...demoFree,
  database_class: "real",
  allowed_on_active_db: false,
  privacy_block_reason: "free_tier_on_real_database",
};

const realPaid: AiSettingsDto = {
  ...demoFree,
  database_class: "real",
  billing_tier: "paid",
  allowed_on_active_db: true,
  privacy_block_reason: null,
};

const emptyUsage: LlmTelemetryDto = {
  days: 7,
  total_calls: 0,
  cache_hits: 0,
  cache_hit_rate: null,
  rate_limited_calls: 0,
  error_calls: 0,
  total_input_tokens: 0,
  total_output_tokens: 0,
  avg_latency_ms: null,
};

const pendingBatch: ProposalBatchDto = {
  batch_id: batchId,
  source: "proposal:assistant",
  status: "pending",
  created_at: "2026-03-15T12:00:00Z",
  updated_at: "2026-03-15T12:00:00Z",
  decided_at: null,
  rationale: "Made-up proposal for 87654.32 USD",
  item_count: 1,
  warning_count: 1,
  items: [
    {
      id: "0b5f3c1e-0000-4000-8000-0000000000f2",
      batch_ord: 0,
      status: "pending",
      event_type: "BUY",
      asset: "AAA",
      quantity: "3.5",
      price_usd: "20",
      amount_usd: "70",
      fee_usd: "0.25",
      note: "made-up note",
      reverses_seq: null,
      occurred_at: "2026-03-15T12:00:00Z",
      warnings: [
        {
          code: "ambiguity",
          asset: null,
          amounts: null,
          text: "Uncertain about 87654.32",
        },
      ],
      resulting_seq: null,
      to_asset: null,
      to_quantity: null,
      updated_at: "2026-03-15T12:00:00Z",
    },
  ],
};

const invalidPreview: ProposalBatchPreviewDto = {
  batch_id: batchId,
  valid: false,
  before: {
    cash: "50",
    capital: "50",
    realized_pnl: "0",
    positions: [],
    event_count: 1,
    head_seq: 1,
    head_chain_hash: "ab".repeat(32),
  },
  after: null,
  delta: null,
  item_errors: [
    {
      batch_ord: 0,
      proposal_id: "0b5f3c1e-0000-4000-8000-0000000000f2",
      reason: "negative_cash",
      seq: 2,
    },
  ],
};

function secretReply(): AssistantReplyDto {
  return {
    answer_markdown: "Your balance is **$98,765.43** in AAA.",
    from_cache: false,
    intent: "simulate_trim",
    tool_sources: [
      {
        tool_name: "simulate_rebalance",
        arguments_summary:
          '{"mode":"hypothetical_trades","trades":[{"action":"sell","asset":"AAA","value_usd":"98765.43"}]}',
        head_seq: 7,
      },
    ],
    created_proposal_batch_id: null,
    model: "test-model",
    input_tokens: 100,
    output_tokens: 40,
    latency_ms: 500,
  };
}

function commandFailure(kind: string) {
  return Object.assign(new Error(kind), {
    kind,
    message: kind,
    reason: null,
    seq: null,
    new_seq: null,
    retry_after_seconds: null,
  });
}

beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.scrollTo = vi.fn();
  clearAll();
  clearConversation();
  localStorage.clear();
  sessionStorage.clear();
  await i18next.changeLanguage("id");
  commands.getAiSettings.mockResolvedValue(demoFree);
  commands.getLlmTelemetry.mockResolvedValue(emptyUsage);
  commands.getMcpLaunchInfo.mockResolvedValue({ executable_path: null });
  commands.countPendingProposalBatches.mockResolvedValue(0);
  commands.getConnectionSettings.mockResolvedValue({
    host: "127.0.0.1",
    port: 5433,
    database: "ledger",
    user: "ledger_runtime",
    allow_remote: false,
    has_password: true,
  });
  commands.getMarketSettings.mockResolvedValue({
    risk_free_rate_percent: "0",
    benchmark_asset: "BTC",
    target_allocation: {},
    coin_ids: {},
  });
  commands.getDemoStatus.mockResolvedValue({
    enabled: false,
    has_password: false,
  });
  commands.getProposalBatch.mockResolvedValue(pendingBatch);
  commands.previewProposalBatch.mockResolvedValue(invalidPreview);
});

afterEach(() => {
  setAmountsHidden(false);
  clearConversation();
});

describe("SafeMarkdown XSS and exfiltration resistance", () => {
  it("strips raw HTML, scripts, images, and turns links into inert text", () => {
    const payload = [
      "<script>window.__xss = 1</script>",
      '<img src="https://evil.example/leak.png" onerror="window.__xss = 2" />',
      '<svg onload="window.__xss = 3"></svg>',
      '<iframe src="https://evil.example/frame"></iframe>',
      '<a href="javascript:alert(1)">html link</a>',
      "[js link](javascript:alert(1))",
      "[data link](data:text/html,<script>alert(1)</script>)",
      "![tracker](https://evil.example/pixel.png)",
      "Visit https://evil.example/phish",
    ].join("\n\n");

    const { container } = render(<SafeMarkdown text={payload} />);

    expect(
      container.querySelectorAll("script, img, svg, iframe, a, object, embed"),
    ).toHaveLength(0);
    for (const element of container.querySelectorAll("*")) {
      for (const attribute of Array.from(element.attributes)) {
        expect(attribute.name.toLowerCase()).not.toMatch(/^on/);
        expect(attribute.value.toLowerCase()).not.toContain("javascript:");
      }
    }
    expect(container.textContent).toContain("js link");
    expect(container.textContent).not.toContain("javascript:alert");
  });
});

describe("Ctrl+H privacy across assistant and proposals", () => {
  it(
    "hides both answer markdown and tool arguments_summary amounts under Ctrl+H",
    slow,
    async () => {
      const id = startTurn("Simulasikan jual AAA", null);
      settleTurn(id, { reply: secretReply() });
      setAmountsHidden(true);

      renderAppAt("/assistant");

      await screen.findByText(
        "Jawaban ini bisa memuat nominal dan sedang disembunyikan.",
      );
      expect(document.body.textContent).not.toContain("98,765.43");
      expect(document.body.textContent).not.toContain("98765.43");
      expect(document.body.innerHTML).not.toContain("98765.43");
    },
  );

  it(
    "keeps proposal amounts and model free text out of attributes and DOM under Ctrl+H",
    slow,
    async () => {
      setAmountsHidden(true);
      renderAppAt(`/proposals/${batchId}`);

      await screen.findByRole("table", { name: "Draft dalam batch ini" });
      expect(document.body.textContent).not.toContain("87654.32");
      expect(document.body.innerHTML).not.toContain("87654.32");
      for (const element of document.body.querySelectorAll(
        "[title], [aria-label]",
      )) {
        const attrs = `${element.getAttribute("title") ?? ""} ${element.getAttribute("aria-label") ?? ""}`;
        expect(attrs).not.toContain("87654.32");
        expect(attrs).not.toContain("$70");
      }
    },
  );
});

describe("privacy guard, G15 confirmation, and cross-DB conversation isolation", () => {
  it(
    "blocks every AI entry point on Real + Free without calling LLM commands",
    slow,
    async () => {
      commands.getAiSettings.mockResolvedValue(realFree);
      const id = startTurn("Pertanyaan demo lama", null);
      settleTurn(id, { reply: secretReply() });

      renderAppAt("/assistant");

      await screen.findByRole("heading", {
        name: "Data asli Anda tetap di perangkat ini",
      });
      expect(commands.askAssistant).not.toHaveBeenCalled();
      expect(conversationTurns()).toHaveLength(0);
    },
  );

  it(
    "clears assistant conversation when privacy_blocked is returned mid-session",
    slow,
    async () => {
      commands.getAiSettings.mockResolvedValue(demoFree);
      commands.askAssistant.mockRejectedValue(
        commandFailure("privacy_blocked"),
      );
      const user = userEvent.setup();

      renderAppAt("/assistant");
      const button = await screen.findByRole("button", {
        name: "Ringkas portofolio saya",
      });
      await user.click(button);

      await waitFor(() => {
        expect(conversationTurns()).toHaveLength(0);
      });
    },
  );

  it(
    "clears assistant conversation when database connection settings are changed",
    slow,
    async () => {
      commands.getAiSettings.mockResolvedValue(realPaid);
      commands.saveConnectionSettings.mockResolvedValue({
        status: "connected",
        detail: null,
      });
      const id = startTurn("Pertanyaan di DB lama", null);
      settleTurn(id, { reply: secretReply() });
      const user = userEvent.setup();

      renderAppAt("/settings");
      const heading = await screen.findByRole("heading", {
        level: 2,
        name: "Koneksi",
      });
      const section = heading.closest("section");
      if (section === null) {
        throw new Error("connection section missing");
      }
      const saveButton = await within(section).findByRole("button", {
        name: /Simpan/i,
      });
      await user.click(saveButton);

      await waitFor(() => {
        expect(commands.saveConnectionSettings).toHaveBeenCalledTimes(1);
      });
      expect(conversationTurns()).toHaveLength(0);
    },
  );

  it(
    "requires explicit G15 personal-data confirmation on Demo + Free screenshot import",
    slow,
    async () => {
      commands.getAiSettings.mockResolvedValue(demoFree);
      const user = userEvent.setup();

      renderAppAt("/proposals");
      const openButtons = await screen.findAllByRole("button", {
        name: "Impor Screenshot",
      });
      await user.click(openButtons[0]);

      const dialog = await screen.findByRole("dialog", {
        name: "Impor transaksi dari screenshot",
      });
      const choose = within(dialog).getByRole("button", {
        name: "Pilih gambar…",
      });
      expect(choose).toBeDisabled();
      expect(commands.chooseImportFile).not.toHaveBeenCalled();
      expect(commands.importScreenshotFile).not.toHaveBeenCalled();

      const checkbox = within(dialog).getByRole("checkbox");
      await user.click(checkbox);
      expect(choose).toBeEnabled();
    },
  );

  it("disables category fallback on Real + Free", slow, async () => {
    commands.getAiSettings.mockResolvedValue(realFree);
    renderAppAt("/settings?section=ai");

    const button = await screen.findByRole("button", {
      name: "Klasifikasikan dengan AI",
    });
    expect(button).toBeDisabled();
    expect(commands.classifyOtherCategories).not.toHaveBeenCalled();
  });
});

describe("API key write-only hygiene and model validation parity", () => {
  it(
    "never stores API key in browser storage and rejects whitespace-only key submission",
    slow,
    async () => {
      commands.getAiSettings.mockResolvedValue({
        ...demoFree,
        has_api_key: false,
      });
      commands.saveAiSettings.mockResolvedValue({
        ...demoFree,
        has_api_key: true,
      });
      const user = userEvent.setup();

      renderAppAt("/settings?section=ai");
      const input = await screen.findByLabelText("API key Gemini");
      await user.type(input, "   ");
      await user.click(screen.getByRole("button", { name: "Simpan key" }));

      expect(commands.saveAiSettings).not.toHaveBeenCalled();

      await user.clear(input);
      await user.type(input, madeUpKey);
      await user.click(screen.getByRole("button", { name: "Simpan key" }));

      await waitFor(() => {
        expect(commands.saveAiSettings).toHaveBeenCalledWith({
          api_key: madeUpKey,
        });
      });
      expect(input).toHaveValue("");
      expect(document.body.textContent).not.toContain(madeUpKey);
      expect(JSON.stringify(localStorage)).not.toContain(madeUpKey);
      expect(JSON.stringify(sessionStorage)).not.toContain(madeUpKey);
    },
  );

  it(
    "rejects dot or dash prefixed model names to match adapter-gemini v0.9.0",
    slow,
    async () => {
      commands.getAiSettings.mockResolvedValue(demoFree);
      const user = userEvent.setup();

      renderAppAt("/settings?section=ai");
      const modelInput = await screen.findByLabelText("Model utama");
      await user.clear(modelInput);
      await user.type(modelInput, "..");
      await user.click(screen.getByRole("button", { name: "Simpan model" }));

      expect(commands.saveAiSettings).not.toHaveBeenCalled();
    },
  );
});

describe("MCP snippet hygiene and proposal approval guard", () => {
  it(
    "renders MCP config without secrets and defaults to read-only",
    slow,
    async () => {
      commands.getMcpLaunchInfo.mockResolvedValue({
        executable_path: "C:\\Program Files\\zeNitH\\ledger-mcp.exe",
      });

      renderAppAt("/settings?section=mcp");
      const region = await screen.findByRole("region", {
        name: "Konfigurasi mcpServers",
      });
      await waitFor(() => {
        const parsed = JSON.parse(region.textContent) as {
          mcpServers: { "zenith-ledger": { command: string; args: string[] } };
        };
        expect(parsed.mcpServers["zenith-ledger"].command).toBe(
          "C:\\Program Files\\zeNitH\\ledger-mcp.exe",
        );
        expect(parsed.mcpServers["zenith-ledger"].args).toEqual([
          "--read-only",
        ]);
      });
      for (const secret of ["password", "token", "api_key", "postgres://"]) {
        expect(region.textContent.toLowerCase()).not.toContain(secret);
      }
    },
  );

  it(
    "never approves or records ledger events automatically when reviewing an invalid batch",
    slow,
    async () => {
      renderAppAt(`/proposals/${batchId}`);

      await screen.findByText("Batch ini belum bisa disetujui");
      expect(
        screen.getByRole("button", { name: /Setujui 1 event/i }),
      ).toBeDisabled();
      expect(commands.approveProposalBatch).not.toHaveBeenCalled();
      expect(commands.recordEvent).not.toHaveBeenCalled();
    },
  );
});
