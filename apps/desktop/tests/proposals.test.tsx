import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearAll } from "@/app/notifications";
import { setAmountsHidden } from "@/app/privacy";
import type {
  ProposalBatchDto,
  ProposalBatchPreviewDto,
  ProposalItemDto,
} from "@/features/proposals/api";
import { assetSummary } from "@/features/proposals/labels";
import { formatUsd } from "@/lib/format";
import { commands } from "./commands";
import "./dialog";
import { renderAppAt } from "./render";

vi.mock("@/bindings", () => import("./commands"));

const slow = { timeout: 15_000 };
const slowFind = { timeout: 10_000 };
const uuidPattern =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const clientBrands =
  /claude|anthropic|openai|chatgpt|codex|cursor|copilot|gemini/i;

const csvBatchId = "0b5f3c1e-0000-4000-8000-000000000001";
const mcpBatchId = "0b5f3c1e-0000-4000-8000-000000000002";
const approvedBatchId = "0b5f3c1e-0000-4000-8000-000000000003";

function makeItem(overrides: Partial<ProposalItemDto>): ProposalItemDto {
  return {
    id: "0b5f3c1e-0000-4000-8000-0000000000a1",
    batch_ord: 0,
    status: "pending",
    event_type: "BUY",
    asset: "AAA",
    quantity: "2",
    price_usd: "10",
    amount_usd: "20",
    fee_usd: "0.1",
    note: null,
    reverses_seq: null,
    occurred_at: "2026-03-15T12:00:00Z",
    warnings: [],
    resulting_seq: null,
    to_asset: null,
    to_quantity: null,
    updated_at: "2026-03-15T12:00:00Z",
    ...overrides,
  };
}

const csvBatch: ProposalBatchDto = {
  batch_id: csvBatchId,
  source: "import:csv",
  status: "pending",
  created_at: "2026-03-15T12:00:00Z",
  updated_at: "2026-03-15T12:00:00Z",
  decided_at: null,
  rationale: "",
  item_count: 2,
  warning_count: 1,
  items: [
    makeItem({
      warnings: [
        { code: "fee_in_asset", asset: "AAA", amounts: null, text: null },
      ],
    }),
    makeItem({
      id: "0b5f3c1e-0000-4000-8000-0000000000a2",
      batch_ord: 1,
      event_type: "SELL",
      asset: "BBB",
      quantity: "1",
      price_usd: "5",
      amount_usd: "5",
      fee_usd: "0",
    }),
  ],
};

const mcpBatch: ProposalBatchDto = {
  ...csvBatch,
  batch_id: mcpBatchId,
  source: "proposal:mcp",
  rationale: "Made-up rebalance note",
  item_count: 1,
  warning_count: 0,
  items: [
    makeItem({
      id: "0b5f3c1e-0000-4000-8000-0000000000b1",
      event_type: "DEPOSIT",
      asset: null,
      quantity: null,
      price_usd: null,
      amount_usd: "100",
      fee_usd: "0",
    }),
  ],
};

const approvedBatch: ProposalBatchDto = {
  ...csvBatch,
  batch_id: approvedBatchId,
  source: "proposal:assistant",
  status: "approved",
  decided_at: "2026-03-16T09:00:00Z",
  warning_count: 0,
  items: csvBatch.items.map((item, index) => ({
    ...item,
    status: "approved",
    warnings: [],
    resulting_seq: 7 + index,
  })),
};

const before = {
  cash: "500",
  capital: "500",
  realized_pnl: "0",
  positions: [],
  event_count: 4,
  head_seq: 4,
  head_chain_hash: "ab".repeat(32),
};

const validPreview: ProposalBatchPreviewDto = {
  batch_id: csvBatchId,
  valid: true,
  before,
  after: {
    ...before,
    cash: "484.9",
    positions: [
      { asset: "AAA", quantity: "2", cost: "20.1", average_cost: "10.05" },
    ],
    event_count: 6,
    head_seq: null,
    head_chain_hash: null,
  },
  delta: {
    cash: "-15.1",
    capital: "0",
    realized_pnl: "0",
    positions: [{ asset: "AAA", quantity: "2", cost: "20.1" }],
  },
  item_errors: [],
};

const invalidPreview: ProposalBatchPreviewDto = {
  batch_id: csvBatchId,
  valid: false,
  before,
  after: null,
  delta: null,
  item_errors: [
    {
      batch_ord: 1,
      proposal_id: "0b5f3c1e-0000-4000-8000-0000000000a2",
      reason: "insufficient_quantity",
      seq: null,
    },
  ],
};

function failure(kind: string) {
  return Object.assign(new Error(kind), { kind, message: kind });
}

const toast = (text: string) =>
  within(screen.getByRole("region", { name: "Notifikasi" })).findByText(
    text,
    undefined,
    slowFind,
  );

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  clearAll();
  localStorage.clear();
  await i18next.changeLanguage("id");
  commands.countPendingProposalBatches.mockResolvedValue(2);
  commands.listProposals.mockResolvedValue({
    batches: [csvBatch, mcpBatch],
    next_cursor: null,
  });
  commands.getProposalBatch.mockResolvedValue(csvBatch);
  commands.previewProposalBatch.mockResolvedValue(validPreview);
  commands.tradeAmount.mockResolvedValue("20");
});

afterEach(() => {
  setAmountsHidden(false);
});

async function batchCard(title: string) {
  const heading = await screen.findByRole(
    "heading",
    { level: 2, name: title },
    slowFind,
  );
  const card = heading.closest("article");
  if (card === null) {
    throw new Error("batch card is missing");
  }
  return within(card);
}

describe("proposal list", () => {
  it(
    "shows pending batches by default with translated sources",
    slow,
    async () => {
      const router = renderAppAt("/proposals");

      const csv = await batchCard("Impor CSV · 2 draft");
      await batchCard("Klien MCP · 1 draft");

      expect(router.state.location.search).toEqual({ status: "pending" });
      expect(commands.listProposals).toHaveBeenCalledWith({
        status: "pending",
        limit: 50,
      });
      expect(csv.getByText("Menunggu tinjauan")).toBeInTheDocument();
      expect(csv.getByText("1 peringatan")).toBeInTheDocument();
      expect(csv.getByText("Beli 1 · Jual 1 · AAA, BBB")).toBeInTheDocument();
      expect(csv.getByRole("link", { name: "Tinjau" })).toHaveAttribute(
        "href",
        `/proposals/${csvBatchId}`,
      );
      const main = screen.getByRole("main");
      expect(main.textContent).not.toMatch(uuidPattern);
      expect(main.textContent).not.toMatch(clientBrands);
      expect(screen.getByRole("radio", { name: "Menunggu, 2" })).toBeChecked();
    },
  );

  it("writes the status filter to the URL", slow, async () => {
    const router = renderAppAt("/proposals");
    const user = userEvent.setup();
    await batchCard("Impor CSV · 2 draft");
    commands.listProposals.mockResolvedValue({
      batches: [approvedBatch],
      next_cursor: null,
    });

    await user.click(screen.getByRole("radio", { name: "Disetujui" }));

    await waitFor(() => {
      expect(router.state.location.search).toEqual({ status: "approved" });
    });
    const card = await batchCard("Dari asisten · 2 draft");
    expect(commands.listProposals).toHaveBeenLastCalledWith({
      status: "approved",
      limit: 50,
    });
    expect(card.getByText(/^Disetujui .+ · event #7–#8$/)).toBeInTheDocument();
    expect(card.getByRole("link", { name: "Lihat" })).toHaveAttribute(
      "href",
      `/proposals/${approvedBatchId}`,
    );
  });

  it("lists every status without a status argument", slow, async () => {
    renderAppAt("/proposals?status=all");
    await batchCard("Impor CSV · 2 draft");

    expect(commands.listProposals).toHaveBeenCalledWith({ limit: 50 });
  });

  it.each([
    ["pending", "Tidak ada usulan yang menunggu"],
    ["approved", "Belum ada usulan disetujui."],
    ["rejected", "Belum ada usulan ditolak."],
    ["all", "Belum ada usulan."],
  ])("explains an empty %s filter", slow, async (status, text) => {
    commands.listProposals.mockResolvedValue({
      batches: [],
      next_cursor: null,
    });
    renderAppAt(`/proposals?status=${status}`);

    expect(
      await screen.findByText(text, undefined, slowFind),
    ).toBeInTheDocument();
  });

  it("loads older batches from the cursor", slow, async () => {
    commands.listProposals.mockResolvedValueOnce({
      batches: [csvBatch],
      next_cursor: { sort_at: "2026-03-15T12:00:00Z", batch_id: csvBatchId },
    });
    commands.listProposals.mockResolvedValueOnce({
      batches: [mcpBatch],
      next_cursor: null,
    });
    renderAppAt("/proposals");
    const user = userEvent.setup();
    await batchCard("Impor CSV · 2 draft");

    await user.click(screen.getByRole("button", { name: "Muat lebih banyak" }));

    await batchCard("Klien MCP · 1 draft");
    expect(commands.listProposals).toHaveBeenLastCalledWith({
      status: "pending",
      limit: 50,
      before_sort_at: "2026-03-15T12:00:00Z",
      before_batch_id: csvBatchId,
    });
    expect(
      screen.queryByRole("button", { name: "Muat lebih banyak" }),
    ).toBeNull();
  });

  it("hides a rationale while amounts are hidden", slow, async () => {
    setAmountsHidden(true);
    renderAppAt("/proposals");
    const card = await batchCard("Klien MCP · 1 draft");

    expect(card.queryByText("Made-up rebalance note")).toBeNull();
    expect(
      card.getByText(
        "Alasan ini bisa memuat nominal dan sedang disembunyikan.",
      ),
    ).toBeInTheDocument();
  });
});

async function openBatch(path = `/proposals/${csvBatchId}`) {
  const router = renderAppAt(path);
  const user = userEvent.setup();
  await screen.findByRole("table", { name: "Draft dalam batch ini" }, slowFind);
  return { router, user };
}

const approveButton = () =>
  screen.getByRole("button", { name: "Setujui 2 event" });

describe("approve a batch", () => {
  it("waits for a valid preview before approving", slow, async () => {
    const preview = deferred<ProposalBatchPreviewDto>();
    commands.previewProposalBatch.mockReturnValue(preview.promise);
    await openBatch();

    expect(approveButton()).toBeDisabled();
    expect(
      screen.getByText("Menunggu pratinjau efek selesai dimuat."),
    ).toBeInTheDocument();

    await act(async () => {
      preview.resolve(validPreview);
      await preview.promise;
    });

    await waitFor(() => {
      expect(approveButton()).toBeEnabled();
    }, slowFind);
    expect(screen.getByText("Siap disetujui")).toBeInTheDocument();
  });

  it(
    "keeps an invalid batch locked and marks the failing row",
    slow,
    async () => {
      commands.previewProposalBatch.mockResolvedValue(invalidPreview);
      const { user } = await openBatch();

      expect(
        await screen.findByText(
          "Batch ini belum bisa disetujui",
          undefined,
          slowFind,
        ),
      ).toBeInTheDocument();
      expect(approveButton()).toBeDisabled();
      const table = screen.getByRole("table", {
        name: "Draft dalam batch ini",
      });
      expect(
        within(table).getByText(
          "Kuantitas aset tidak cukup untuk dijual atau dikeluarkan.",
        ),
      ).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Lihat baris 2" }));

      expect(
        screen.getByRole("button", { name: "Ubah draft 2" }),
      ).toHaveFocus();
    },
  );

  it(
    "refreshes the preview, confirms once and locks the batch",
    slow,
    async () => {
      const approval = deferred<{
        batch_id: string;
        resulting_seqs: number[];
        head_seq: number;
        head_chain_hash: string;
      }>();
      commands.approveProposalBatch.mockReturnValue(approval.promise);
      const { user } = await openBatch();
      await waitFor(() => {
        expect(approveButton()).toBeEnabled();
      });
      const previewCalls = commands.previewProposalBatch.mock.calls.length;

      await user.click(approveButton());

      const dialog = await screen.findByRole(
        "dialog",
        {
          name: "Setujui 2 event?",
        },
        slowFind,
      );
      expect(commands.previewProposalBatch.mock.calls.length).toBeGreaterThan(
        previewCalls,
      );
      expect(dialog).toHaveTextContent("Beli 1 dan Jual 1");
      expect(
        within(dialog).getByRole("button", { name: "Batal" }),
      ).toHaveFocus();

      await user.click(
        within(dialog).getByRole("button", { name: "Setujui dan catat" }),
      );
      const busy = screen.getByRole("button", { name: "Mencatat…" });
      expect(busy).toBeDisabled();
      await user.click(busy);
      expect(commands.approveProposalBatch).toHaveBeenCalledTimes(1);
      expect(commands.approveProposalBatch).toHaveBeenCalledWith(csvBatchId);

      commands.getProposalBatch.mockResolvedValue(approvedBatch);
      await act(async () => {
        approval.resolve({
          batch_id: csvBatchId,
          resulting_seqs: [7, 8],
          head_seq: 8,
          head_chain_hash: "cd".repeat(32),
        });
        await approval.promise;
      });

      expect(await toast("2 event dicatat")).toBeInTheDocument();
      expect(
        await screen.findByRole(
          "link",
          { name: "Tercatat sebagai event #7" },
          slowFind,
        ),
      ).toHaveAttribute("href", "/events/7");
      expect(screen.queryByRole("button", { name: /^Ubah draft/ })).toBeNull();
      expect(screen.queryByRole("button", { name: /^Setujui/ })).toBeNull();
      expect(screen.queryByRole("button", { name: "Tolak batch" })).toBeNull();
    },
  );

  it("refetches the batch after a conflict", slow, async () => {
    commands.approveProposalBatch.mockRejectedValue(
      failure("proposal_conflict"),
    );
    const { user } = await openBatch();
    await waitFor(() => {
      expect(approveButton()).toBeEnabled();
    }, slowFind);
    const batchCalls = commands.getProposalBatch.mock.calls.length;

    await user.click(approveButton());
    await user.click(
      await screen.findByRole(
        "button",
        { name: "Setujui dan catat" },
        slowFind,
      ),
    );

    expect(
      await toast("Batch ini sudah diputuskan di tempat lain."),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(commands.getProposalBatch.mock.calls.length).toBeGreaterThan(
        batchCalls,
      );
    });
  });

  it("shows the item errors after a rejected approval", slow, async () => {
    commands.approveProposalBatch.mockRejectedValue(failure("rejected"));
    const { user } = await openBatch();
    await waitFor(() => {
      expect(approveButton()).toBeEnabled();
    }, slowFind);

    await user.click(approveButton());
    commands.previewProposalBatch.mockResolvedValue(invalidPreview);
    await user.click(
      await screen.findByRole(
        "button",
        { name: "Setujui dan catat" },
        slowFind,
      ),
    );

    expect(
      await toast("Batch tidak bisa disetujui; tidak ada event yang dicatat."),
    ).toBeInTheDocument();
    const table = screen.getByRole("table", { name: "Draft dalam batch ini" });
    expect(
      await within(table).findByText(
        "Kuantitas aset tidak cukup untuk dijual atau dikeluarkan.",
        undefined,
        slowFind,
      ),
    ).toBeInTheDocument();
  });

  it(
    "does not open approval and shows the error when the pre-approve preview refresh fails",
    slow,
    async () => {
      const { user } = await openBatch();
      await waitFor(() => {
        expect(approveButton()).toBeEnabled();
      });

      commands.previewProposalBatch.mockRejectedValueOnce(
        failure("proposal_conflict"),
      );
      await user.click(approveButton());

      expect(
        await screen.findByText(
          "Batch ini sudah diputuskan di tempat lain.",
          undefined,
          slowFind,
        ),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("dialog", { name: "Setujui 2 event?" }),
      ).toBeNull();
    },
  );
});

describe("reject a batch", () => {
  it("confirms and goes back to the pending list", slow, async () => {
    commands.rejectProposalBatch.mockResolvedValue(null);
    const { router, user } = await openBatch();

    await user.click(screen.getByRole("button", { name: "Tolak batch" }));
    const dialog = await screen.findByRole(
      "dialog",
      {
        name: "Tolak batch ini?",
      },
      slowFind,
    );
    expect(within(dialog).getByRole("button", { name: "Batal" })).toHaveFocus();
    await user.click(
      within(dialog).getByRole("button", { name: "Tolak batch" }),
    );

    expect(commands.rejectProposalBatch).toHaveBeenCalledWith(csvBatchId);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/proposals");
    });
    expect(router.state.location.search).toEqual({ status: "pending" });
    expect(await toast("Batch ditolak")).toBeInTheDocument();
  });
});

describe("edit a draft", () => {
  it("offers edits only on a pending batch", slow, async () => {
    commands.getProposalBatch.mockResolvedValue(approvedBatch);
    await openBatch(`/proposals/${approvedBatchId}`);

    expect(screen.queryByRole("button", { name: /^Ubah draft/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Tolak batch" })).toBeNull();
  });

  it("shows the amount from zeNitH as read-only output", slow, async () => {
    commands.tradeAmount.mockImplementation((quantity) =>
      Promise.resolve(quantity === "3" ? "30" : "20"),
    );
    const { user } = await openBatch();

    await user.click(screen.getByRole("button", { name: "Ubah draft 1" }));
    const dialog = await screen.findByRole(
      "dialog",
      { name: "Ubah draft 1" },
      slowFind,
    );
    const amount = within(dialog).getByRole("status", { name: "Jumlah (USD)" });
    await waitFor(() => {
      expect(amount).toHaveTextContent(formatUsd("20"));
    }, slowFind);
    expect(
      within(dialog).queryByRole("textbox", { name: /Jumlah/ }),
    ).toBeNull();

    const quantity = within(dialog).getByRole("textbox", { name: /Kuantitas/ });
    await user.clear(quantity);
    await user.type(quantity, "3");

    await waitFor(() => {
      expect(amount).toHaveTextContent(formatUsd("30"));
    }, slowFind);
    expect(commands.tradeAmount).toHaveBeenLastCalledWith("3", "10");
  });

  it("asks before discarding a changed draft", slow, async () => {
    const { user } = await openBatch();
    await user.click(screen.getByRole("button", { name: "Ubah draft 1" }));
    const dialog = await screen.findByRole("dialog", { name: "Ubah draft 1" });
    await user.type(
      within(dialog).getByRole("textbox", { name: /Catatan/ }),
      "made-up",
    );

    await user.keyboard("{Escape}");
    const discard = await screen.findByRole("dialog", {
      name: "Buang perubahan?",
    });
    await user.click(
      within(discard).getByRole("button", { name: "Lanjut mengubah" }),
    );
    expect(dialog).toHaveAttribute("open");

    await user.keyboard("{Escape}");
    await user.click(
      within(
        await screen.findByRole("dialog", { name: "Buang perubahan?" }),
      ).getByRole("button", { name: "Buang perubahan" }),
    );
    await waitFor(() => {
      expect(dialog).not.toHaveAttribute("open");
    });
  });

  it(
    "saves the draft, refreshes the batch and returns focus",
    slow,
    async () => {
      commands.updateProposalDraft.mockResolvedValue(csvBatch.items[0]);
      const { user } = await openBatch();
      const batchCalls = commands.getProposalBatch.mock.calls.length;
      const previewCalls = commands.previewProposalBatch.mock.calls.length;
      const edit = screen.getByRole("button", { name: "Ubah draft 1" });

      await user.click(edit);
      const dialog = await screen.findByRole("dialog", {
        name: "Ubah draft 1",
      });
      const quantity = within(dialog).getByRole("textbox", {
        name: /Kuantitas/,
      });
      await user.clear(quantity);
      await user.type(quantity, "3");
      await user.click(
        within(dialog).getByRole("button", { name: "Simpan draft" }),
      );

      expect(commands.updateProposalDraft).toHaveBeenCalledWith({
        id: csvBatch.items[0].id,
        event_type: "BUY",
        asset: "AAA",
        quantity: "3",
        price_usd: "10",
        amount_usd: null,
        fee_usd: "0.1",
        note: null,
        reverses_seq: null,
        occurred_at: "2026-03-15T12:00:00.000Z",
      });
      expect(await toast("Draft diperbarui")).toBeInTheDocument();
      await waitFor(() => {
        expect(dialog).not.toHaveAttribute("open");
      });
      expect(edit).toHaveFocus();
      await waitFor(() => {
        expect(commands.getProposalBatch.mock.calls.length).toBeGreaterThan(
          batchCalls,
        );
      });
      expect(commands.previewProposalBatch.mock.calls.length).toBeGreaterThan(
        previewCalls,
      );
    },
  );

  it(
    "closes the dialog when the batch was decided elsewhere",
    slow,
    async () => {
      commands.updateProposalDraft.mockRejectedValue(
        failure("proposal_conflict"),
      );
      const { user } = await openBatch();

      await user.click(screen.getByRole("button", { name: "Ubah draft 1" }));
      const dialog = await screen.findByRole("dialog", {
        name: "Ubah draft 1",
      });
      await user.click(
        within(dialog).getByRole("button", { name: "Simpan draft" }),
      );

      expect(
        await toast("Batch ini sudah diputuskan; perubahan tidak disimpan."),
      ).toBeInTheDocument();
      await waitFor(() => {
        expect(dialog).not.toHaveAttribute("open");
      });
    },
  );

  it(
    "refreshes the pending count when editing a draft hits a conflict",
    slow,
    async () => {
      commands.updateProposalDraft.mockRejectedValue(
        failure("proposal_conflict"),
      );
      const { user } = await openBatch();
      const pendingCalls =
        commands.countPendingProposalBatches.mock.calls.length;

      await user.click(screen.getByRole("button", { name: "Ubah draft 1" }));
      const dialog = await screen.findByRole("dialog", {
        name: "Ubah draft 1",
      });
      await user.click(
        within(dialog).getByRole("button", { name: "Simpan draft" }),
      );

      await waitFor(() => {
        expect(
          commands.countPendingProposalBatches.mock.calls.length,
        ).toBeGreaterThan(pendingCalls);
      });
    },
  );

  it(
    "asks to show amounts before editing while they are hidden",
    slow,
    async () => {
      setAmountsHidden(true);
      const { user } = await openBatch();

      await user.click(screen.getByRole("button", { name: "Ubah draft 1" }));
      const dialog = await screen.findByRole("dialog", {
        name: "Ubah draft 1",
      });
      expect(
        within(dialog).getByText("Tampilkan nominal untuk mengubah draft ini."),
      ).toBeInTheDocument();
      expect(within(dialog).queryByRole("textbox")).toBeNull();

      await user.click(
        within(dialog).getByRole("button", { name: "Tampilkan nominal" }),
      );

      expect(
        within(dialog).getByRole("textbox", { name: /Kuantitas/ }),
      ).toHaveValue("2");
    },
  );

  it(
    "renders swap drafts in DraftTable, includes to_asset in assetSummary and edits swap amount_usd without tradeAmount",
    slow,
    async () => {
      const swapItem = makeItem({
        id: "0b5f3c1e-0000-4000-8000-0000000000s1",
        batch_ord: 0,
        event_type: "SWAP",
        asset: "ETH",
        quantity: "1.5",
        price_usd: null,
        amount_usd: "1200",
        fee_usd: "2.4",
        to_asset: "BTC",
        to_quantity: "0.02",
      });
      const swapBatch: ProposalBatchDto = {
        ...csvBatch,
        item_count: 1,
        warning_count: 0,
        items: [swapItem],
      };
      commands.getProposalBatch.mockResolvedValue(swapBatch);
      commands.updateProposalDraft.mockResolvedValue({
        ...swapItem,
        amount_usd: "1300",
      });

      expect(
        assetSummary(i18next.t.bind(i18next), [
          swapItem,
          makeItem({ asset: "SOL", to_asset: "ADA" }),
        ]),
      ).toBe("ETH, BTC, SOL +1");

      const { user } = await openBatch();
      const table = screen.getByRole("table", {
        name: "Draft dalam batch ini",
      });
      expect(within(table).getByText("Swap")).toBeInTheDocument();
      expect(table).toHaveTextContent("ETH");
      expect(table).toHaveTextContent("BTC");
      expect(within(table).getByText("tidak berlaku untuk swap")).toHaveClass(
        "sr-only",
      );

      await user.click(screen.getByRole("button", { name: "Ubah draft 1" }));
      const dialog = await screen.findByRole("dialog", {
        name: "Ubah draft 1",
      });
      const marketValue = within(dialog).getByRole("textbox", {
        name: /Nilai pasar \(USD\)/,
      });
      expect(marketValue).toHaveValue("1200");
      expect(
        within(dialog).queryByRole("status", { name: "Jumlah (USD)" }),
      ).toBeNull();

      await user.clear(marketValue);
      await user.type(marketValue, "1300");
      await user.click(
        within(dialog).getByRole("button", { name: "Simpan draft" }),
      );

      expect(commands.tradeAmount).not.toHaveBeenCalled();
      expect(commands.updateProposalDraft).toHaveBeenCalledWith({
        id: swapItem.id,
        event_type: "SWAP",
        asset: "ETH",
        quantity: "1.5",
        price_usd: null,
        amount_usd: "1300",
        fee_usd: "2.4",
        note: null,
        reverses_seq: null,
        occurred_at: "2026-03-15T12:00:00.000Z",
        to_asset: "BTC",
        to_quantity: "0.02",
      });
    },
  );

  it(
    "switches between SWAP and BUY in EditDraftDialog and flags fee on swap_fee_not_below_amount",
    slow,
    async () => {
      commands.updateProposalDraft.mockRejectedValue({
        kind: "rejected",
        reason: "swap_fee_not_below_amount",
        message: "rejected",
      });
      const { user } = await openBatch();

      await user.click(screen.getByRole("button", { name: "Ubah draft 1" }));
      const dialog = await screen.findByRole("dialog", {
        name: "Ubah draft 1",
      });
      const select = within(dialog).getByRole("combobox", {
        name: "Jenis event",
      });

      expect(
        within(dialog).queryByRole("textbox", { name: /Aset tujuan/ }),
      ).toBeNull();

      await user.selectOptions(select, "SWAP");
      expect(
        within(dialog).getByRole("textbox", { name: /Aset tujuan/ }),
      ).toBeInTheDocument();
      expect(
        within(dialog).getByRole("textbox", { name: /Jumlah masuk/ }),
      ).toBeInTheDocument();
      expect(
        within(dialog).getByRole("textbox", { name: /Nilai pasar \(USD\)/ }),
      ).toBeInTheDocument();

      await user.type(
        within(dialog).getByRole("textbox", { name: /Aset tujuan/ }),
        "BTC",
      );
      await user.type(
        within(dialog).getByRole("textbox", { name: /Jumlah masuk/ }),
        "0.02",
      );
      const fee = within(dialog).getByRole("textbox", {
        name: /Biaya \(USD\)/,
      });
      await user.clear(fee);
      await user.type(fee, "20");
      await user.click(
        within(dialog).getByRole("button", { name: "Simpan draft" }),
      );

      expect(
        await within(dialog).findByRole("alert", undefined, slowFind),
      ).toHaveTextContent("Fee harus lebih kecil dari nilai pasar swap.");
      expect(fee).toHaveAttribute("aria-invalid", "true");

      await user.selectOptions(select, "BUY");
      expect(
        within(dialog).queryByRole("textbox", { name: /Aset tujuan/ }),
      ).toBeNull();
      expect(
        within(dialog).getByRole("textbox", { name: /Harga \(USD\)/ }),
      ).toBeInTheDocument();
    },
  );

  it(
    "cancels a pending tradeAmount timer when switching from BUY to SWAP",
    slow,
    async () => {
      const { user } = await openBatch();

      await user.click(screen.getByRole("button", { name: "Ubah draft 1" }));
      const dialog = await screen.findByRole("dialog", {
        name: "Ubah draft 1",
      });
      const quantity = within(dialog).getByRole("textbox", {
        name: /Kuantitas/,
      });
      await user.clear(quantity);
      await user.type(quantity, "3");
      await user.selectOptions(
        within(dialog).getByRole("combobox", { name: "Jenis event" }),
        "SWAP",
      );

      await new Promise((resolve) => {
        setTimeout(resolve, 500);
      });
      expect(commands.tradeAmount).not.toHaveBeenCalled();
    },
  );
});
