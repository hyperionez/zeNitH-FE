import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearAll } from "@/app/notifications";
import { setAmountsHidden } from "@/app/privacy";
import { readDraft } from "@/components/events/draft";
import { PreviewPanel } from "@/components/events/PreviewPanel";
import {
  previewDelay,
  RecordEventForm,
} from "@/components/events/RecordEventForm";
import type {
  EventDraftInput,
  PreviewDto,
} from "@/components/events/record-types";
import { EventDetail } from "@/features/events/EventDetail";
import { EventsTable } from "@/features/events/EventsTable";
import { ReverseEvent } from "@/features/events/ReverseEvent";
import type { EventDto } from "@/features/events/types";
import type {
  ProposalBatchDto,
  ProposalBatchPreviewDto,
  ProposalItemDto,
} from "@/features/proposals/api";
import {
  formatQuantity,
  formatSignedQuantity,
  formatSignedUsd,
  formatUsd,
} from "@/lib/format";
import { commands } from "./commands";
import "./dialog";
import { marketSummary, marketValuation } from "./market-fixtures";
import { renderAppAt, renderWithRouter } from "./render";

vi.mock("@/bindings", () => import("./commands"));

const slow = { timeout: 15_000 };
const swapBatchId = "0b5f3c1e-0000-4000-8000-000000000091";
const swapItemId = "0b5f3c1e-0000-4000-8000-000000000092";

const swapEvent: EventDto = {
  seq: 42,
  event_id: "0b5f3c1e-0000-4000-8000-000000000093",
  event_type: "SWAP",
  occurred_at: "2026-04-05T10:00:00Z",
  recorded_at: "2026-04-05T10:00:02Z",
  asset: "AAA",
  quantity: "3.14159265",
  price_usd: null,
  amount_usd: "65432.19",
  fee_usd: "87.65",
  source: "manual",
  note: null,
  reverses_seq: null,
  reversed_by: null,
  leaf_hash: "ab".repeat(32),
  chain_hash: "cd".repeat(32),
  to_asset: "BBB",
  to_quantity: "0.7654321",
  hash_version: 2,
};

const swapPreview: PreviewDto = {
  before: {
    cash: "48213.77",
    capital: "91357.13",
    realized_pnl: "-2468.35",
    positions: [
      {
        asset: "AAA",
        quantity: "5.25",
        cost: "44444.11",
        average_cost: "8465.54",
      },
      {
        asset: "BBB",
        quantity: "1.5",
        cost: "11111.22",
        average_cost: "7407.48",
      },
    ],
    event_count: 11,
    head_seq: 11,
    head_chain_hash: "ab".repeat(32),
  },
  after: {
    cash: "48213.77",
    capital: "91357.13",
    realized_pnl: "12345.67",
    positions: [
      {
        asset: "AAA",
        quantity: "2.10840735",
        cost: "17849.45",
        average_cost: "8465.54",
      },
      {
        asset: "BBB",
        quantity: "2.2654321",
        cost: "76455.76",
        average_cost: "33748.87",
      },
    ],
    event_count: 12,
    head_seq: null,
    head_chain_hash: null,
  },
  delta: {
    cash: "0",
    capital: "0",
    realized_pnl: "14814.02",
    positions: [
      { asset: "AAA", quantity: "-3.14159265", cost: "-26594.66" },
      { asset: "BBB", quantity: "0.7654321", cost: "65344.54" },
    ],
  },
};

const swapProposalItem: ProposalItemDto = {
  id: swapItemId,
  batch_ord: 0,
  status: "pending",
  event_type: "SWAP",
  asset: "AAA",
  quantity: "3.14159265",
  price_usd: null,
  amount_usd: "65432.19",
  fee_usd: "87.65",
  note: null,
  reverses_seq: null,
  occurred_at: "2026-04-05T10:00:00Z",
  warnings: [
    {
      code: "ambiguity",
      asset: null,
      amounts: null,
      text: "Check synthetic amount 65432.19 USD",
    },
  ],
  resulting_seq: null,
  to_asset: "BBB",
  to_quantity: "0.7654321",
  updated_at: "2026-04-05T10:00:00Z",
};

const swapProposalBatch: ProposalBatchDto = {
  batch_id: swapBatchId,
  source: "proposal:mcp",
  status: "pending",
  created_at: "2026-04-05T10:00:00Z",
  updated_at: "2026-04-05T10:00:00Z",
  decided_at: null,
  rationale: "Made-up swap batch for 65432.19 USD",
  item_count: 1,
  warning_count: 1,
  items: [swapProposalItem],
};

const swapProposalPreview: ProposalBatchPreviewDto = {
  batch_id: swapBatchId,
  valid: true,
  before: swapPreview.before,
  after: swapPreview.after,
  delta: swapPreview.delta,
  item_errors: [],
};

function commandRejection(reason: string, rawSecret: string) {
  return Object.assign(new Error(rawSecret), {
    kind: "rejected",
    message: rawSecret,
    reason,
    seq: 12,
    new_seq: 12,
    retry_after_seconds: null,
  });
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

const settled = () =>
  new Promise((resolve) => {
    setTimeout(resolve, previewDelay + 120);
  });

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
  localStorage.clear();
  sessionStorage.clear();
  setAmountsHidden(false);
  await i18next.changeLanguage("id");
  commands.countPendingProposalBatches.mockResolvedValue(0);
  commands.getDemoStatus.mockResolvedValue({
    enabled: false,
    has_password: false,
  });
  commands.getProposalBatch.mockResolvedValue(swapProposalBatch);
  commands.previewProposalBatch.mockResolvedValue(swapProposalPreview);
  commands.updateProposalDraft.mockResolvedValue(swapProposalItem);
  commands.getSummary.mockResolvedValue(marketSummary);
  commands.getValuation.mockResolvedValue(marketValuation);
  commands.getAssetMarketStats.mockResolvedValue([
    {
      asset: "AAA",
      held: true,
      targeted: true,
      is_benchmark: false,
      last_price: "2500.5",
      priced_at: "2026-04-06T03:00:00Z",
      change_24h: "0.02",
      change_7d: "-0.05",
      change_30d: "0.1",
      pnl_24h_usd: "412.34",
      pnl_24h_bps: "150",
    },
  ]);
  commands.getAssetChart.mockResolvedValue({
    asset: "AAA",
    start: "2026-04-01T00:00:00.000000Z",
    end: "2026-04-10T00:00:00.000000Z",
    points: [
      { at: "2026-04-02T00:00:00.000000Z", close: "2400.25" },
      { at: "2026-04-05T00:00:00.000000Z", close: "2500.5" },
    ],
    trades: [
      {
        seq: 41,
        occurred_at: "2026-04-03T12:00:00.000000Z",
        event_type: "SWAP",
        quantity: "4.87654321",
        price_usd: "7319.44",
        held_quantity: "9.87654321",
        average_cost: "6123.78",
        swap_role: "incoming",
        counter_asset: "CCC",
      },
      {
        seq: 42,
        occurred_at: "2026-04-05T10:00:00.000000Z",
        event_type: "SWAP",
        quantity: "3.14159265",
        price_usd: "8421.99",
        held_quantity: "6.73495056",
        average_cost: "6123.78",
        swap_role: "outgoing",
        counter_asset: "BBB",
      },
    ],
  });
});

afterEach(() => {
  setAmountsHidden(false);
  localStorage.clear();
  sessionStorage.clear();
});

describe("Ctrl+H privacy across every Swap surface", () => {
  it("hides all Swap numbers across PreviewPanel, EventsTable, EventDetail, and ReverseEvent", async () => {
    setAmountsHidden(true);
    const onPreviewReversal = vi.fn(() => Promise.resolve(swapPreview));
    const onReverse = vi.fn(() => Promise.resolve());
    const user = userEvent.setup();

    renderWithRouter(
      <>
        <PreviewPanel
          preview={swapPreview}
          note="Swap tidak mengubah kas USDT maupun modal."
        />
        <EventsTable events={[swapEvent]} />
        <EventDetail event={swapEvent} />
        <ReverseEvent
          event={swapEvent}
          onPreview={onPreviewReversal}
          onReverse={onReverse}
        />
      </>,
    );

    await screen.findByText("Swap tidak mengubah kas USDT maupun modal.");
    await user.click(screen.getByRole("button", { name: "Balik event ini" }));
    const reverseDialog = screen.getByRole("dialog", {
      name: "Balik event #42",
    });
    await user.type(
      within(reverseDialog).getByLabelText(/Alasan pembalikan/),
      "koreksi",
    );
    await user.click(
      within(reverseDialog).getByRole("button", { name: "Pratinjau" }),
    );
    await waitFor(() => {
      expect(onPreviewReversal).toHaveBeenCalledTimes(1);
    });

    const forbidden = [
      "48213.77",
      "91357.13",
      "2468.35",
      "44444.11",
      "11111.22",
      "12345.67",
      "17849.45",
      "76455.76",
      "14814.02",
      "26594.66",
      "65344.54",
      "3.14159265",
      "0.7654321",
      "65432.19",
      "87.65",
      formatUsd("65432.19"),
      formatUsd("87.65"),
      formatUsd("48213.77"),
      formatUsd("91357.13"),
      formatSignedUsd("14814.02"),
      formatQuantity("3.14159265"),
      formatQuantity("0.7654321"),
      formatSignedQuantity("-3.14159265"),
      formatSignedQuantity("0.7654321"),
    ];

    assertNoneInDom(forbidden);
    expect(document.body.textContent).toContain("AAA");
    expect(document.body.textContent).toContain("BBB");
    expect(document.body.textContent).toContain("v2");
  });

  it(
    "hides Swap draft numbers, rationale, and warning free text in DraftTable under Ctrl+H",
    slow,
    async () => {
      setAmountsHidden(true);
      renderAppAt(`/proposals/${swapBatchId}`);

      await screen.findByRole("table", { name: "Draft dalam batch ini" });
      await screen.findByText("Siap disetujui");

      const forbidden = [
        "3.14159265",
        "0.7654321",
        "65432.19",
        "87.65",
        "48213.77",
        "14814.02",
        "Made-up swap batch",
        "Check synthetic amount",
        formatUsd("65432.19"),
        formatUsd("87.65"),
        formatQuantity("3.14159265"),
        formatQuantity("0.7654321"),
      ];
      assertNoneInDom(forbidden);
      expect(document.body.textContent).toContain("AAA");
      expect(document.body.textContent).toContain("BBB");
    },
  );

  it(
    "hides Swap chart markers, swap legend, average cost, and trade amounts on AssetDetailPage under Ctrl+H",
    slow,
    async () => {
      setAmountsHidden(true);
      renderAppAt("/assets/AAA");

      const trades = await screen.findByRole(
        "region",
        { name: "Transaksi AAA" },
        slow,
      );
      await screen.findByText(
        /Harga rata-rata dan transaksi disembunyikan bersama nominal/,
        {},
        slow,
      );

      const user = userEvent.setup();
      for (const toggle of screen.queryAllByText("Tampilkan tabel data")) {
        await user.click(toggle);
      }

      const forbidden = [
        "4.87654321",
        "7319.44",
        "9.87654321",
        "6123.78",
        "3.14159265",
        "8421.99",
        "6.73495056",
        formatUsd("7319.44"),
        formatUsd("8421.99"),
        formatUsd("6123.78"),
        formatQuantity("4.87654321"),
        formatQuantity("3.14159265"),
        formatQuantity("9.87654321"),
        formatQuantity("6.73495056"),
      ];
      assertNoneInDom(forbidden);
      expect(screen.queryByText("Swap masuk")).not.toBeInTheDocument();
      expect(screen.queryByText("Swap keluar")).not.toBeInTheDocument();
      expect(trades).toHaveTextContent("Swap keluar → BBB");
      expect(trades).toHaveTextContent("Swap masuk ← CCC");
    },
  );

  it(
    "blocks EditDraftDialog for a Swap draft when Ctrl+H is active or toggled mid-edit",
    slow,
    async () => {
      setAmountsHidden(true);
      const user = userEvent.setup();
      renderAppAt(`/proposals/${swapBatchId}`);

      await screen.findByRole("table", { name: "Draft dalam batch ini" });
      await user.click(screen.getByRole("button", { name: "Ubah draft 1" }));

      const dialog = await screen.findByRole("dialog", {
        name: "Ubah draft 1",
      });
      expect(
        within(dialog).getByText("Tampilkan nominal untuk mengubah draft ini."),
      ).toBeInTheDocument();
      expect(
        within(dialog).getByRole("button", { name: "Tampilkan nominal" }),
      ).toBeInTheDocument();
      expect(dialog.querySelectorAll("input")).toHaveLength(0);
      assertNoneInDom(["65432.19", "3.14159265", "0.7654321", "87.65"]);
      expect(commands.updateProposalDraft).not.toHaveBeenCalled();

      await user.click(
        within(dialog).getByRole("button", { name: "Tampilkan nominal" }),
      );
      expect(
        await within(dialog).findByLabelText(/Nilai pasar \(USD\)/),
      ).toHaveValue("65432.19");

      act(() => {
        setAmountsHidden(true);
      });
      expect(dialog.querySelectorAll("input")).toHaveLength(0);
      assertNoneInDom(["65432.19", "3.14159265", "0.7654321", "87.65"]);
    },
  );
});

describe("zero money arithmetic and DOM price_usd injection resistance", () => {
  it(
    "preserves exact raw decimal strings for Swap IPC payloads without Number normalization",
    slow,
    async () => {
      const onTradeAmount = vi.fn(() => Promise.resolve("999"));
      const onPreview = vi.fn(() => Promise.resolve(swapPreview));
      const onRecord = vi.fn(() => Promise.resolve());
      const user = userEvent.setup();

      render(
        <RecordEventForm
          labelledBy="swap-raw"
          onTradeAmount={onTradeAmount}
          onPreview={onPreview}
          onRecord={onRecord}
        />,
      );

      await user.selectOptions(
        screen.getByRole("combobox", { name: "Jenis event" }),
        "SWAP",
      );
      await user.type(screen.getByLabelText(/Aset asal/), "aaa");
      await user.type(
        screen.getByLabelText(/Jumlah keluar/),
        "01.230000000000000001",
      );
      await user.type(screen.getByLabelText(/Aset tujuan/), "bbb");
      await user.type(
        screen.getByLabelText(/Jumlah masuk/),
        "00.000000000000000009",
      );
      await user.type(
        screen.getByLabelText(/Nilai pasar \(USD\)/),
        "0500.12340000",
      );
      const feeInput = screen.getByLabelText(/Biaya \(USD\)/);
      await user.clear(feeInput);
      await user.type(feeInput, "00.05000000");

      await settled();

      expect(onTradeAmount).not.toHaveBeenCalled();
      expect(onPreview).toHaveBeenCalledTimes(1);
      const previewDraft = (
        onPreview.mock.calls[0] as unknown as [EventDraftInput]
      )[0];
      expect(previewDraft.event_type).toBe("SWAP");
      expect(previewDraft.asset).toBe("AAA");
      expect(previewDraft.to_asset).toBe("BBB");
      expect(previewDraft.quantity).toBe("01.230000000000000001");
      expect(previewDraft.to_quantity).toBe("00.000000000000000009");
      expect(previewDraft.amount_usd).toBe("0500.12340000");
      expect(previewDraft.fee_usd).toBe("00.05000000");
      expect(previewDraft.price_usd).toBeNull();

      await user.click(screen.getByRole("button", { name: "Simpan" }));
      const confirm = screen.getByRole("dialog", { name: "Simpan event ini?" });
      await user.click(
        within(confirm).getByRole("button", { name: "Simpan permanen" }),
      );

      await waitFor(() => {
        expect(onRecord).toHaveBeenCalledTimes(1);
      });
      const recordDraft = (
        onRecord.mock.calls[0] as unknown as [EventDraftInput]
      )[0];
      expect(recordDraft).toEqual(previewDraft);
    },
  );

  it(
    "forces price_usd to null on Swap even when a rogue price_usd input is injected into DOM",
    slow,
    async () => {
      const onTradeAmount = vi.fn(() => Promise.resolve("999"));
      const onPreview = vi.fn(() => Promise.resolve(swapPreview));
      const onRecord = vi.fn(() => Promise.resolve());
      const user = userEvent.setup();

      const { container } = render(
        <RecordEventForm
          labelledBy="swap-tamper"
          onTradeAmount={onTradeAmount}
          onPreview={onPreview}
          onRecord={onRecord}
        />,
      );

      await user.selectOptions(
        screen.getByRole("combobox", { name: "Jenis event" }),
        "SWAP",
      );
      const form = container.querySelector("form");
      if (form === null) {
        throw new Error("record form missing");
      }
      const roguePrice = document.createElement("input");
      roguePrice.name = "price_usd";
      roguePrice.value = "9999.99";
      form.appendChild(roguePrice);

      await user.type(screen.getByLabelText(/Aset asal/), "AAA");
      await user.type(screen.getByLabelText(/Jumlah keluar/), "2");
      await user.type(screen.getByLabelText(/Aset tujuan/), "BBB");
      await user.type(screen.getByLabelText(/Jumlah masuk/), "1");
      await user.type(screen.getByLabelText(/Nilai pasar \(USD\)/), "500");

      expect(readDraft(form).price_usd).toBeNull();
      await settled();

      expect(onTradeAmount).not.toHaveBeenCalled();
      expect(onPreview).toHaveBeenCalledTimes(1);
      const draft = (
        onPreview.mock.calls[0] as unknown as [EventDraftInput]
      )[0];
      expect(draft.price_usd).toBeNull();
    },
  );

  it("drops injected to_asset and to_quantity from non-Swap drafts", () => {
    const { container } = render(
      <RecordEventForm
        labelledBy="buy-tamper"
        onTradeAmount={vi.fn(() => Promise.resolve("100"))}
        onPreview={vi.fn(() => Promise.resolve(swapPreview))}
        onRecord={vi.fn(() => Promise.resolve())}
      />,
    );
    const form = container.querySelector("form");
    if (form === null) {
      throw new Error("record form missing");
    }
    const rogueToAsset = document.createElement("input");
    rogueToAsset.name = "to_asset";
    rogueToAsset.value = "BBB";
    const rogueToQty = document.createElement("input");
    rogueToQty.name = "to_quantity";
    rogueToQty.value = "5";
    form.appendChild(rogueToAsset);
    form.appendChild(rogueToQty);

    const draft = readDraft(form);
    expect(draft.event_type).toBe("BUY");
    expect(draft.to_asset).toBeUndefined();
    expect(draft.to_quantity).toBeUndefined();
  });

  it(
    "forces price_usd to null and preserves exact strings in EditDraftDialog even with DOM tampering",
    slow,
    async () => {
      const user = userEvent.setup();
      renderAppAt(`/proposals/${swapBatchId}`);

      await screen.findByRole("table", { name: "Draft dalam batch ini" });
      await user.click(screen.getByRole("button", { name: "Ubah draft 1" }));
      const dialog = await screen.findByRole("dialog", {
        name: "Ubah draft 1",
      });
      const form = dialog.querySelector("form");
      if (form === null) {
        throw new Error("edit form missing");
      }
      const roguePrice = document.createElement("input");
      roguePrice.name = "price_usd";
      roguePrice.value = "1234.56";
      form.appendChild(roguePrice);

      const amountInput = within(dialog).getByLabelText(/Nilai pasar \(USD\)/);
      await user.clear(amountInput);
      await user.type(amountInput, "0777.50000000");
      await user.click(
        within(dialog).getByRole("button", { name: "Simpan draft" }),
      );

      await waitFor(() => {
        expect(commands.updateProposalDraft).toHaveBeenCalledTimes(1);
      });
      const sent = commands.updateProposalDraft.mock.calls[0][0];
      expect(sent.event_type).toBe("SWAP");
      expect(sent.price_usd).toBeNull();
      expect(sent.amount_usd).toBe("0777.50000000");
      expect(sent.quantity).toBe("3.14159265");
      expect(sent.to_quantity).toBe("0.7654321");
      expect(commands.tradeAmount).not.toHaveBeenCalled();
    },
  );
});

describe("Swap rejection containment and XSS resilience", () => {
  it.each([
    [
      "swap_fee_not_below_amount",
      "Fee harus lebih kecil dari nilai pasar swap.",
    ],
    [
      "swap_cash_asset",
      "USDT adalah kas. Untuk menukar ke atau dari USDT, pakai Beli atau Jual.",
    ],
    ["swap_same_asset", "Aset tujuan harus berbeda dari aset asal."],
    [
      "swap_price_not_allowed",
      "Swap tidak memakai harga per koin. Isi nilai pasar USD saja.",
    ],
  ])(
    "blocks save and avoids leaking raw backend text for %s",
    async (reason, expectedText) => {
      const secretError = "INTERNAL_SQL_SECRET_999111";
      const onPreview = vi.fn(() =>
        Promise.reject(commandRejection(reason, secretError)),
      );
      const onRecord = vi.fn(() => Promise.resolve());
      const user = userEvent.setup();

      render(
        <RecordEventForm
          labelledBy={`reject-${reason}`}
          onTradeAmount={vi.fn(() => Promise.resolve(null))}
          onPreview={onPreview}
          onRecord={onRecord}
        />,
      );

      await user.selectOptions(
        screen.getByRole("combobox", { name: "Jenis event" }),
        "SWAP",
      );
      await user.type(screen.getByLabelText(/Aset asal/), "AAA");
      await user.type(screen.getByLabelText(/Jumlah keluar/), "1");
      await user.type(screen.getByLabelText(/Aset tujuan/), "BBB");
      await user.type(screen.getByLabelText(/Jumlah masuk/), "0.5");
      await user.type(screen.getByLabelText(/Nilai pasar \(USD\)/), "100");

      await settled();

      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent(expectedText);
      expect(document.body.textContent).not.toContain(secretError);
      expect(screen.getByRole("button", { name: "Simpan" })).toBeDisabled();
      expect(onRecord).not.toHaveBeenCalled();
    },
  );

  it(
    "does not fire preview_event with an incomplete Swap draft immediately after switching from a valid Buy",
    slow,
    async () => {
      const onTradeAmount = vi.fn(() => Promise.resolve("200"));
      const onPreview = vi.fn(() => Promise.resolve(swapPreview));
      const user = userEvent.setup();

      render(
        <RecordEventForm
          labelledBy="switch-buy-swap"
          onTradeAmount={onTradeAmount}
          onPreview={onPreview}
          onRecord={vi.fn(() => Promise.resolve())}
        />,
      );

      await user.type(screen.getByLabelText(/^Aset/), "AAA");
      await user.type(screen.getByLabelText(/Kuantitas/), "2");
      await user.type(screen.getByLabelText(/Harga \(USD\)/), "100");
      await settled();
      expect(onPreview).toHaveBeenCalledTimes(1);
      onPreview.mockClear();

      await user.selectOptions(
        screen.getByRole("combobox", { name: "Jenis event" }),
        "SWAP",
      );
      await settled();

      expect(onPreview).not.toHaveBeenCalled();
    },
  );

  it("escapes malicious HTML/script strings in Swap asset and counter_asset fields", async () => {
    const xssAsset = '<img src="x" onerror="window.__swapXss = 1">';
    const evilEvent: EventDto = {
      ...swapEvent,
      asset: xssAsset,
      to_asset: "<script>window.__swapXss = 2</script>",
    };

    renderWithRouter(
      <>
        <EventsTable events={[evilEvent]} />
        <EventDetail event={evilEvent} />
      </>,
    );

    await screen.findByText("Event #42");
    expect(document.body.querySelectorAll("script, img, iframe")).toHaveLength(
      0,
    );
    for (const element of document.body.querySelectorAll("*")) {
      for (const attribute of Array.from(element.attributes)) {
        expect(attribute.name.toLowerCase()).not.toMatch(/^on/);
      }
    }
    expect(document.body.textContent).toContain(xssAsset);
  });
});
