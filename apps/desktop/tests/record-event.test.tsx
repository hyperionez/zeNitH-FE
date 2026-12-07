import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import i18next, { type TFunction } from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setAmountsHidden } from "@/app/privacy";
import {
  fieldsOf,
  ledgerErrorMessage,
  readDraft,
} from "@/components/events/draft";
import { PreviewPanel } from "@/components/events/PreviewPanel";
import { previewDelay } from "@/components/events/RecordEventForm";
import { RecordEventDialog } from "@/components/events/RecordEventDialog";
import { RecordEventForm } from "@/components/events/RecordEventForm";
import type {
  EventDraftInput,
  PreviewDto,
} from "@/components/events/record-types";
import { ReverseEvent } from "@/features/events/ReverseEvent";
import type { EventDto } from "@/features/events/types";
import type { SummaryDto } from "@/features/summary/types";
import "./dialog";

beforeEach(async () => {
  await i18next.changeLanguage("id");
});

afterEach(() => {
  setAmountsHidden(false);
  localStorage.clear();
});

const before: SummaryDto = {
  cash: "500",
  capital: "500",
  realized_pnl: "0",
  positions: [
    { asset: "AAA", quantity: "1", cost: "40", average_cost: "40" },
    { asset: "BBB", quantity: "3", cost: "30", average_cost: "10" },
    { asset: "CCC", quantity: "2", cost: "20", average_cost: "10" },
  ],
  event_count: 4,
  head_seq: 4,
  head_chain_hash: "ab".repeat(32),
};

const preview: PreviewDto = {
  before,
  after: {
    cash: "377.65",
    capital: "500",
    realized_pnl: "0",
    positions: [
      { asset: "AAA", quantity: "3.5", cost: "162.35", average_cost: "46.38" },
      { asset: "BBB", quantity: "3", cost: "30", average_cost: "10" },
      {
        asset: "DDD",
        quantity: "0.000000000000000001",
        cost: "0.01",
        average_cost: null,
      },
    ],
    event_count: 5,
    head_seq: null,
    head_chain_hash: null,
  },
  delta: {
    cash: "-122.35",
    capital: "0",
    realized_pnl: "-7.5",
    positions: [
      { asset: "AAA", quantity: "2.5", cost: "122.35" },
      { asset: "CCC", quantity: "-2", cost: "-20" },
      { asset: "DDD", quantity: "0.000000000000000001", cost: "0.01" },
    ],
  },
};

const quantity = "2.500000000000000001";

function fakeTradeAmount() {
  return vi.fn((typedQuantity: string, price: string) =>
    Promise.resolve(
      typedQuantity === quantity && price === "48.9" ? "122.25" : "1",
    ),
  );
}

function setup(overrides: Partial<Parameters<typeof RecordEventForm>[0]> = {}) {
  const onTradeAmount = fakeTradeAmount();
  const onPreview = vi.fn(() => Promise.resolve(preview));
  const onRecord = vi.fn(() => Promise.resolve());
  render(
    <RecordEventForm
      labelledBy="record-title"
      onTradeAmount={onTradeAmount}
      onPreview={onPreview}
      onRecord={onRecord}
      {...overrides}
    />,
  );
  return { onTradeAmount, onPreview, onRecord, user: userEvent.setup() };
}

const settled = () =>
  new Promise((resolve) => {
    setTimeout(resolve, previewDelay + 100);
  });

const field = (name: RegExp) => screen.getByLabelText(name);

const typeSelect = () => screen.getByRole("combobox", { name: "Jenis event" });

const chooseType = (user: UserEvent, type: string) =>
  user.selectOptions(typeSelect(), type);

async function fillBuy(user: UserEvent) {
  fireEvent.change(field(/^Waktu terjadi/), {
    target: { value: "2026-03-15T12:30" },
  });
  await user.type(field(/^Aset/), "AAA");
  await user.type(field(/^Kuantitas/), quantity);
  await user.type(field(/^Harga/), "48.9");
  await user.clear(field(/^Biaya/));
  await user.type(field(/^Biaya/), "0.1");
}

async function previewBuy(user: UserEvent) {
  await fillBuy(user);
  await waitFor(() => {
    expect(screen.getByRole("button", { name: "Simpan" })).toBeEnabled();
  });
}

const buyDraft: EventDraftInput = {
  event_type: "BUY",
  asset: "AAA",
  quantity,
  price_usd: "48.9",
  amount_usd: "122.25",
  fee_usd: "0.1",
  note: null,
  occurred_at: new Date(2026, 2, 15, 12, 30).toISOString(),
  source: "manual",
};

describe("RecordEventForm", () => {
  it("shows only the fields of the chosen type", async () => {
    const { user } = setup();
    const shown = () =>
      [/^Aset/, /^Kuantitas/, /^Harga/, /^Jumlah/, /^Biaya/].map(
        (label) => screen.queryByLabelText(label) !== null,
      );

    expect(screen.queryByRole("option", { name: "Pembalikan" })).toBeNull();
    expect(typeSelect()).toHaveValue("BUY");
    expect(screen.getByRole("option", { name: "Beli" })).toHaveProperty(
      "selected",
      true,
    );
    expect(shown()).toEqual([true, true, true, true, true]);
    expect(field(/^Catatan/)).not.toBeRequired();

    await chooseType(user, "DEPOSIT");
    expect(shown()).toEqual([false, false, false, true, false]);

    await chooseType(user, "LOSS");
    expect(shown()).toEqual([false, false, false, true, false]);
    expect(field(/^Catatan/)).toBeRequired();

    await chooseType(user, "AIRDROP");
    expect(shown()).toEqual([true, true, true, true, false]);
    expect(field(/^Catatan/)).toBeRequired();

    await chooseType(user, "FIAT_SELL");
    expect(shown()).toEqual([true, true, true, true, true]);
    expect(field(/^Catatan/)).not.toBeRequired();
  });

  it("offers every recordable type as an option with its icon and group", () => {
    setup();
    const select = typeSelect();

    expect(select).toHaveAttribute("name", "event_type");
    expect(select).toHaveClass("type-select");
    expect(
      select.querySelector(":scope > button > selectedcontent"),
    ).not.toBeNull();
    const options = within(select).getAllByRole("option");
    expect(options.map((option) => option.getAttribute("value"))).toEqual([
      "BUY",
      "SELL",
      "SWAP",
      "DEPOSIT",
      "WITHDRAW",
      "LOSS",
      "PROFIT",
      "FIAT_BUY",
      "FIAT_SELL",
      "AIRDROP",
      "COIN_LOSS",
    ]);
    for (const option of options) {
      expect(option).not.toHaveAttribute("aria-label");
      expect(option.querySelector("svg[data-group]")).toHaveAttribute(
        "aria-hidden",
        "true",
      );
      expect(option.querySelector("button, a, input")).toBeNull();
    }
    expect(screen.getByRole("option", { name: "Setor" })).toBeInTheDocument();
  });

  it("sends hidden fields as null and the fee as zero", async () => {
    const { user, onPreview } = setup();
    await chooseType(user, "DEPOSIT");
    await user.type(field(/^Jumlah/), "1000");

    await waitFor(() => {
      expect(onPreview).toHaveBeenCalledWith(
        expect.objectContaining({
          event_type: "DEPOSIT",
          asset: null,
          quantity: null,
          price_usd: null,
          amount_usd: "1000",
          fee_usd: "0",
          note: null,
        }),
      );
    });
  });

  it("accepts dot decimals within the scale and passes them through unchanged", async () => {
    const { user, onPreview } = setup();
    const quantityInput = field(/^Kuantitas/) as HTMLInputElement;
    const price = field(/^Harga/) as HTMLInputElement;

    expect(quantityInput).toHaveAttribute("inputmode", "decimal");
    expect(quantityInput).toHaveAttribute("type", "text");
    for (const [input, value, valid] of [
      [quantityInput, "1,5", false],
      [quantityInput, "1.2.3", false],
      [quantityInput, "0", false],
      [quantityInput, `0.${"1".repeat(19)}`, false],
      [quantityInput, `0.${"1".repeat(18)}`, true],
      [price, "1.123456789", false],
      [price, "1.12345678", true],
    ] as const) {
      fireEvent.input(input, { target: { value } });
      expect(input.validity.valid).toBe(valid);
    }

    fireEvent.input(quantityInput, { target: { value: "" } });
    fireEvent.input(price, { target: { value: "" } });
    await fillBuy(user);

    await waitFor(() => {
      expect(onPreview).toHaveBeenLastCalledWith(buyDraft);
    });
  });

  it("converts the local occurred time to UTC", async () => {
    const { user, onPreview } = setup();
    const occurred = field(/^Waktu terjadi/) as HTMLInputElement;
    expect(occurred).toHaveAttribute("type", "datetime-local");
    expect(occurred.value).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);

    await previewBuy(user);

    const [draft] = onPreview.mock.lastCall as unknown as [EventDraftInput];
    expect(new Date(2026, 2, 15).getTimezoneOffset()).toBe(-420);
    expect(draft.occurred_at).toBe("2026-03-15T05:30:00.000Z");
  });

  it("bounds the occurred time from the Bitcoin genesis day to one day ahead", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-03-15T05:30:00Z"));
    try {
      const { user, onPreview } = setup();
      const occurred = field(/^Waktu terjadi/) as HTMLInputElement;
      expect(occurred).toHaveAttribute("min", "2009-01-03T07:00");
      expect(occurred).toHaveAttribute("max", "2026-03-16T12:30");
      for (const [value, valid] of [
        ["2009-01-03T06:59", false],
        ["2009-01-03T07:00", true],
        ["2026-03-16T12:30", true],
        ["2026-03-16T12:31", false],
      ] as const) {
        fireEvent.input(occurred, { target: { value } });
        expect(occurred.validity.valid, value).toBe(valid);
      }

      await previewBuy(user);
      const calls = onPreview.mock.calls.length;
      fireEvent.input(occurred, { target: { value: "2009-01-03T06:59" } });
      fireEvent.blur(occurred);
      await settled();

      expect(onPreview).toHaveBeenCalledTimes(calls);
      expect(occurred).toHaveAttribute("aria-invalid", "true");
      expect(
        screen.getByText(
          "Isi tanggal dan waktu mulai 3 Januari 2009 00.00 UTC sampai 1 hari dari sekarang.",
        ),
      ).toBeVisible();
      expect(screen.getByRole("button", { name: "Simpan" })).toBeDisabled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("accepts only 1 to 20 ASCII letters or digits as the asset", () => {
    setup();
    const asset = field(/^Aset/) as HTMLInputElement;
    expect(asset).toHaveAccessibleDescription(
      "Kode aset 1 sampai 20 huruf A–Z atau angka 0–9, misalnya BTC. Disimpan dalam huruf besar.",
    );
    for (const [value, valid] of [
      ["BTC\u202E", false],
      ["B\u200BTC", false],
      ["ВТС", false],
      ["ß", false],
      ["A".repeat(21), false],
      ["BT-C", false],
      ["A\u0000B", false],
      [" eth ", true],
      ["1inch", true],
      ["A".repeat(20), true],
    ] as const) {
      fireEvent.input(asset, { target: { value } });
      expect(asset.validity.valid, JSON.stringify(value)).toBe(valid);
    }
  });

  it.each([
    ["asset", (user: UserEvent) => user.type(field(/^Aset/), "B")],
    ["quantity", (user: UserEvent) => user.type(field(/^Kuantitas/), "1")],
    ["price", (user: UserEvent) => user.type(field(/^Harga/), "1")],
    ["fee", (user: UserEvent) => user.type(field(/^Biaya/), "1")],
    [
      "source",
      (user: UserEvent) => user.selectOptions(field(/^Sumber/), "bybit"),
    ],
    [
      "occurred_at",
      () => {
        fireEvent.input(field(/^Waktu terjadi/), {
          target: { value: "2026-03-16T12:30" },
        });
        return Promise.resolve();
      },
    ],
    ["note", (user: UserEvent) => user.type(field(/^Catatan/), "x")],
  ])("disables Save when %s changes after a preview", async (_name, edit) => {
    const { user } = setup();
    await previewBuy(user);

    await edit(user);

    expect(screen.getByRole("button", { name: "Simpan" })).toBeDisabled();
    expect(
      screen.queryByRole("region", { name: "Dampak pratinjau" }),
    ).toBeNull();
  });

  it("records once and disables both confirm buttons while saving", async () => {
    let finish: () => void = () => undefined;
    const onRecord = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const { user } = setup({ onRecord });
    await previewBuy(user);
    const save = screen.getByRole("button", { name: "Simpan" });
    await user.click(save);
    const confirm = screen.getByRole("button", { name: "Simpan permanen" });
    await user.click(confirm);
    await user.click(confirm);

    expect(onRecord).toHaveBeenCalledOnce();
    expect(save).toBeDisabled();
    expect(confirm).toBeDisabled();
    act(() => {
      confirm.closest("dialog")?.showModal();
    });
    await user.click(confirm);
    expect(onRecord).toHaveBeenCalledOnce();

    await act(async () => {
      finish();
      await Promise.resolve();
    });
    expect(confirm).toBeEnabled();
  });

  it("shows a failed record, keeps the form and asks for a new preview", async () => {
    const failures = [
      Object.assign(new Error("rejected"), {
        kind: "rejected",
        reason: "negative_cash",
        seq: 5,
        new_seq: 5,
      }),
      Object.assign(new Error("database request failed"), {
        kind: "db_unavailable",
        reason: null,
        seq: null,
        new_seq: null,
      }),
    ];
    const onRecord = vi.fn(() =>
      Promise.reject(failures.shift() ?? new Error("none")),
    );
    const { user } = setup({ onRecord });
    await fillBuy(user);

    for (const [text, edit] of [
      ["Kas tidak cukup: saldo kas akan menjadi negatif.", ""],
      ["Database tidak dapat dihubungi.", "x"],
    ]) {
      if (edit !== "") {
        await user.type(field(/^Catatan/), edit);
      }
      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Simpan" })).toBeEnabled();
      });
      await user.click(screen.getByRole("button", { name: "Simpan" }));
      await user.click(screen.getByRole("button", { name: "Simpan permanen" }));

      expect((await screen.findByRole("alert")).textContent).toBe(text);
      expect(screen.getByRole("button", { name: "Simpan" })).toBeDisabled();
      expect(field(/^Kuantitas/)).toHaveValue(quantity);
    }
    expect(onRecord).toHaveBeenCalledTimes(2);
  });

  it("keeps typed amounts out of the dialog and the rejection while hidden", async () => {
    setAmountsHidden(true);
    const { user } = setup({
      onRecord: () =>
        Promise.reject(
          Object.assign(new Error("rejected"), {
            kind: "rejected",
            reason: "insufficient_quantity",
            seq: 5,
            new_seq: 5,
          }),
        ),
    });
    await previewBuy(user);
    await user.click(screen.getByRole("button", { name: "Simpan" }));
    const dialog = screen.getByRole("dialog", { name: "Simpan event ini?" });
    const typed = [quantity, "2.5", "48.9", "122.25", "0.1"];
    for (const raw of typed) {
      expect(dialog.textContent).not.toContain(raw);
    }

    await user.click(screen.getByRole("button", { name: "Simpan permanen" }));
    const alert = await screen.findByRole("alert");
    for (const raw of typed) {
      expect(alert.textContent).not.toContain(raw);
    }
  });

  it("enables Save only while the preview matches the current input", async () => {
    const { user } = setup();
    const save = screen.getByRole("button", { name: "Simpan" });
    expect(save).toBeDisabled();

    await fillBuy(user);
    expect(save).toBeDisabled();

    await waitFor(() => {
      expect(save).toBeEnabled();
    });
    expect(
      screen.getByRole("region", { name: "Dampak pratinjau" }),
    ).toBeInTheDocument();

    await user.type(field(/^Catatan/), "x");
    expect(save).toBeDisabled();
    expect(
      screen.queryByRole("region", { name: "Dampak pratinjau" }),
    ).toBeNull();

    await user.clear(field(/^Catatan/));
    expect(save).toBeEnabled();

    await chooseType(user, "SELL");
    expect(save).toBeDisabled();
  });

  it("explains a rejected draft with the plain reason", async () => {
    const { user } = setup({
      onPreview: () =>
        Promise.reject(
          Object.assign(new Error("rejected"), {
            kind: "rejected",
            reason: "negative_cash",
            seq: 9,
            new_seq: 9,
          }),
        ),
    });
    await chooseType(user, "WITHDRAW");
    await user.type(field(/^Jumlah/), "999");

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Kas tidak cukup: saldo kas akan menjadi negatif.",
    );
    expect(screen.getByRole("button", { name: "Simpan" })).toBeDisabled();
  });

  it("tells the owner to migrate an outdated schema", async () => {
    const { user } = setup({
      onPreview: () =>
        Promise.reject(
          Object.assign(new Error("schema"), {
            kind: "schema_outdated",
            reason: null,
            seq: null,
            new_seq: null,
          }),
        ),
    });
    await chooseType(user, "DEPOSIT");
    await user.type(field(/^Jumlah/), "1");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "ledger-migrate",
    );
  });

  it("shows the trade amount computed in Rust and masks it while hidden", async () => {
    const { user, onTradeAmount } = setup();
    const amount = field(/^Jumlah/);
    expect(amount.tagName).toBe("OUTPUT");
    expect(amount).toHaveAccessibleDescription(
      "Dihitung otomatis: kuantitas × harga, dibulatkan ke 8 desimal.",
    );
    expect(amount).toHaveTextContent("—");

    await user.type(field(/^Kuantitas/), ` ${quantity} `);
    await user.type(field(/^Harga/), "48.9");

    await waitFor(() => {
      expect(amount).toHaveTextContent("122.25 USD");
    });
    expect(onTradeAmount).toHaveBeenLastCalledWith(quantity, "48.9");

    act(() => {
      setAmountsHidden(true);
    });
    expect(amount).not.toHaveTextContent("122.25");
    expect(amount).toHaveTextContent("••••");
  });

  it("explains an amount that Rust cannot compute instead of previewing", async () => {
    const { user, onPreview } = setup({
      onTradeAmount: () => Promise.resolve(null),
    });
    await fillBuy(user);

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Jumlah tidak bisa dihitung dari kuantitas dan harga ini.",
    );
    expect(onPreview).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Simpan" })).toBeDisabled();
  });

  it("does not flag a number while it is still being typed", async () => {
    const { user } = setup();
    const quantityInput = field(/^Kuantitas/);
    await user.type(quantityInput, "0.004321");
    await user.tab();
    expect(quantityInput).toHaveAttribute("aria-invalid", "false");

    await user.clear(quantityInput);
    await user.type(quantityInput, "0.00");
    expect(quantityInput).toHaveAttribute("aria-invalid", "false");

    await user.tab();
    expect(quantityInput).toHaveAttribute("aria-invalid", "true");

    await user.type(quantityInput, "5");
    expect(quantityInput).toHaveAttribute("aria-invalid", "false");
  });

  it("previews on its own after the last change and shows a skeleton meanwhile", async () => {
    const onPreview = vi.fn(() => new Promise<PreviewDto>(() => undefined));
    const { user } = setup({ onPreview });
    expect(screen.queryByText("Memuat pratinjau…")).toBeNull();

    await fillBuy(user);

    expect(screen.getByText("Memuat pratinjau…")).toBeInTheDocument();
    expect(
      screen.getByText("Memuat pratinjau…").closest("section"),
    ).toHaveAttribute("aria-busy", "true");
    await waitFor(() => {
      expect(onPreview).toHaveBeenLastCalledWith(buyDraft);
    });

    await user.clear(field(/^Harga/));
    expect(screen.queryByText("Memuat pratinjau…")).toBeNull();
    expect(
      screen.getByText(
        "Lengkapi kolom wajib dengan format yang benar untuk melihat dampaknya.",
      ),
    ).toBeInTheDocument();
  });

  it("confirms before recording the exact previewed draft", async () => {
    const { user, onRecord } = setup();
    await fillBuy(user);
    const save = screen.getByRole("button", { name: "Simpan" });
    await waitFor(() => {
      expect(save).toBeEnabled();
    });

    await user.click(save);
    const dialog = screen.getByRole("dialog", { name: "Simpan event ini?" });
    expect(dialog).toHaveTextContent(
      "Event bersifat permanen. Koreksi hanya lewat reversal.",
    );
    expect(dialog).toHaveAttribute("closedby", "any");
    expect(dialog).not.toHaveAttribute("role");
    expect(dialog).not.toHaveAttribute("aria-modal");
    const cancel = screen.getByRole("button", { name: "Batal" });
    expect(cancel).toHaveAttribute("autofocus");
    expect(cancel).toHaveFocus();

    await user.click(cancel);
    expect(dialog).not.toHaveAttribute("open");
    expect(onRecord).not.toHaveBeenCalled();

    await user.click(save);
    await user.click(screen.getByRole("button", { name: "Simpan permanen" }));
    expect(onRecord).toHaveBeenCalledExactlyOnceWith(buyDraft);
  });
});

function setupDialog(
  overrides: Partial<Parameters<typeof RecordEventDialog>[0]> = {},
) {
  const onPreview = vi.fn(() => Promise.resolve(preview));
  const onRecord = vi.fn(() => Promise.resolve());
  render(
    <RecordEventDialog
      onTradeAmount={fakeTradeAmount()}
      onPreview={onPreview}
      onRecord={onRecord}
      {...overrides}
    />,
  );
  return { onPreview, onRecord, user: userEvent.setup() };
}

async function openRecordDialog(user: UserEvent) {
  const trigger = screen.getByRole("button", { name: "Catat event" });
  await user.click(trigger);
  return {
    trigger,
    dialog: screen.getByRole<HTMLDialogElement>("dialog", {
      name: "Catat event",
    }),
  };
}

describe("RecordEventDialog", () => {
  it("opens the form in a modal dialog named by its heading", async () => {
    const { user } = setupDialog();
    expect(screen.queryByRole("dialog")).toBeNull();

    const { dialog } = await openRecordDialog(user);

    expect(dialog).toHaveAttribute("open");
    expect(dialog).toHaveAttribute("data-test-modal");
    expect(dialog).toHaveAttribute("closedby", "any");
    expect(dialog).not.toHaveAttribute("role");
    expect(dialog).not.toHaveAttribute("aria-modal");
    expect(
      within(dialog).getByRole("heading", { name: "Catat event" }),
    ).toBeInTheDocument();
    expect(typeSelect()).toHaveFocus();
    expect(within(dialog).getByRole("form", { name: "Catat event" })).toBe(
      typeSelect().closest("form"),
    );

    await chooseType(user, "DEPOSIT");
    expect(screen.queryByLabelText(/^Aset/)).toBeNull();
    expect(field(/^Jumlah/)).toBeInTheDocument();
  });

  it("closes a clean form at once", async () => {
    const { user } = setupDialog();
    const { dialog } = await openRecordDialog(user);

    await user.click(within(dialog).getByRole("button", { name: "Tutup" }));

    expect(dialog).not.toHaveAttribute("open");
  });

  it("asks to discard a dirty form before closing and starts clean again", async () => {
    const { user } = setupDialog();
    const { dialog } = await openRecordDialog(user);
    const message = within(dialog).getByText(/Isian belum disimpan/);
    expect(message).toHaveClass("invisible");

    await user.type(field(/^Catatan/), "12");
    await user.click(within(dialog).getByRole("button", { name: "Tutup" }));

    expect(dialog).toHaveAttribute("open");
    expect(message).not.toHaveClass("invisible");
    const discard = screen.getByRole("button", { name: "Buang perubahan" });
    expect(discard).toHaveFocus();
    expect(discard).toHaveAttribute("aria-describedby", message.id);

    await user.click(discard);
    expect(dialog).not.toHaveAttribute("open");

    await openRecordDialog(user);
    expect(field(/^Catatan/)).toHaveValue("");
    await user.click(within(dialog).getByRole("button", { name: "Tutup" }));
    expect(dialog).not.toHaveAttribute("open");
  });

  it("treats a changed type as a dirty form", async () => {
    const { user } = setupDialog();
    const { dialog } = await openRecordDialog(user);

    await chooseType(user, "DEPOSIT");
    const cancel = new Event("cancel", { cancelable: true });
    act(() => {
      dialog.dispatchEvent(cancel);
    });

    expect(cancel.defaultPrevented).toBe(true);
    expect(dialog).toHaveAttribute("open");
  });

  it("closes after a successful record", async () => {
    const { user, onRecord } = setupDialog();
    const { dialog } = await openRecordDialog(user);
    await previewBuy(user);

    await user.click(screen.getByRole("button", { name: "Simpan" }));
    const confirm = screen.getByRole("dialog", { name: "Simpan event ini?" });
    expect(dialog).toContainElement(confirm);
    await user.click(screen.getByRole("button", { name: "Simpan permanen" }));

    expect(onRecord).toHaveBeenCalledExactlyOnceWith(buyDraft);
    await waitFor(() => {
      expect(dialog).not.toHaveAttribute("open");
    });
  });

  it("keeps the dialog open with an inline alert when recording fails", async () => {
    const { user } = setupDialog({
      onRecord: () =>
        Promise.reject(
          Object.assign(new Error("rejected"), {
            kind: "rejected",
            reason: "negative_cash",
            seq: 5,
            new_seq: 5,
          }),
        ),
    });
    const { dialog } = await openRecordDialog(user);
    await previewBuy(user);

    await user.click(screen.getByRole("button", { name: "Simpan" }));
    await user.click(screen.getByRole("button", { name: "Simpan permanen" }));

    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      "Kas tidak cukup: saldo kas akan menjadi negatif.",
    );
    expect(dialog).toHaveAttribute("open");
    expect(field(/^Kuantitas/)).toHaveValue(quantity);
  });
});

function deferredRecord() {
  let finish: () => void = () => undefined;
  const onRecord = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  return {
    onRecord,
    finish: () => {
      finish();
    },
  };
}

const unsavedMessage = (dialog: HTMLElement) =>
  within(dialog).getByText(/Isian belum disimpan/);

const confirmDialog = () =>
  screen.getByRole<HTMLDialogElement>("dialog", { name: "Simpan event ini?" });

async function openConfirm(user: UserEvent) {
  await user.click(screen.getByRole("button", { name: "Simpan" }));
  return confirmDialog();
}

function expectCleanBuyForm(dialog: HTMLElement) {
  const select = typeSelect() as HTMLSelectElement;
  expect(select).toHaveValue("BUY");
  const buy = within(select).getByRole("option", { name: "Beli" });
  expect(buy).toHaveProperty("selected", true);
  expect(buy).toHaveProperty("defaultSelected", true);
  expect(select.selectedOptions).toHaveLength(1);
  for (const label of [/^Aset/, /^Kuantitas/, /^Harga/]) {
    expect(field(label)).toHaveValue("");
  }
  expect(field(/^Jumlah/)).toHaveTextContent("—");
  expect(field(/^Biaya/)).toHaveValue("0");
  expect(
    within(dialog).queryByRole("region", { name: "Dampak pratinjau" }),
  ).toBeNull();
  expect(within(dialog).getByRole("button", { name: "Simpan" })).toBeDisabled();
}

describe("RecordEventDialog lifecycle", () => {
  it("starts one record even when two confirmations arrive before a re-render", async () => {
    const { onRecord } = deferredRecord();
    const { user } = setupDialog({ onRecord });
    await openRecordDialog(user);
    await previewBuy(user);
    const confirm = await openConfirm(user);
    const button = within(confirm).getByRole<HTMLButtonElement>("button", {
      name: "Simpan permanen",
    });

    act(() => {
      fireEvent.click(button);
      confirm.showModal();
      fireEvent.click(button);
    });
    expect(onRecord).toHaveBeenCalledOnce();

    act(() => {
      confirm.showModal();
      button.form?.requestSubmit(button);
      confirm.showModal();
      button.form?.requestSubmit(button);
    });
    expect(onRecord).toHaveBeenCalledOnce();
  });

  it("locks the dialog while a record is in flight", async () => {
    const pending = deferredRecord();
    const { user } = setupDialog({ onRecord: pending.onRecord });
    const { dialog } = await openRecordDialog(user);
    await previewBuy(user);
    const confirm = await openConfirm(user);
    await user.click(
      within(confirm).getByRole("button", { name: "Simpan permanen" }),
    );
    const close = within(dialog).getByRole("button", { name: "Tutup" });

    await user.keyboard("{Escape}");
    act(() => {
      dialog.requestClose();
    });
    await user.click(close);

    expect(close).toBeDisabled();
    expect(dialog).toHaveAttribute("open");
    expect(unsavedMessage(dialog)).toHaveClass("invisible");
    expect(
      screen.queryByRole("button", { name: "Buang perubahan" }),
    ).toBeNull();

    await act(async () => {
      pending.finish();
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(dialog).not.toHaveAttribute("open");
    });
  });

  it("disables a visible discard prompt while a record is in flight", async () => {
    const pending = deferredRecord();
    const { user } = setupDialog({ onRecord: pending.onRecord });
    const { dialog } = await openRecordDialog(user);
    await previewBuy(user);
    await user.keyboard("{Escape}");
    const discard = screen.getByRole("button", { name: "Buang perubahan" });

    const confirm = await openConfirm(user);
    await user.click(
      within(confirm).getByRole("button", { name: "Simpan permanen" }),
    );

    expect(discard).toBeDisabled();
    await user.click(discard);
    await user.keyboard("{Escape}");
    expect(dialog).toHaveAttribute("open");

    await act(async () => {
      pending.finish();
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(dialog).not.toHaveAttribute("open");
    });
  });

  it("reopens clean with BUY after a successful record of another type", async () => {
    const { user, onRecord } = setupDialog();
    const { dialog } = await openRecordDialog(user);
    await chooseType(user, "DEPOSIT");
    await user.type(field(/^Jumlah/), "1000");
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Simpan" })).toBeEnabled();
    });
    const confirm = await openConfirm(user);
    await user.click(
      within(confirm).getByRole("button", { name: "Simpan permanen" }),
    );
    await waitFor(() => {
      expect(dialog).not.toHaveAttribute("open");
    });
    expect(onRecord).toHaveBeenCalledWith(
      expect.objectContaining({ event_type: "DEPOSIT" }),
    );

    await openRecordDialog(user);
    expectCleanBuyForm(dialog);
  });

  it("reopens clean after discarding a LOSS draft with a note", async () => {
    const { user } = setupDialog();
    const { dialog } = await openRecordDialog(user);
    await chooseType(user, "LOSS");
    await user.type(field(/^Catatan/), "salah catat");
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Buang perubahan" }));
    expect(dialog).not.toHaveAttribute("open");

    await openRecordDialog(user);
    expectCleanBuyForm(dialog);
    expect(field(/^Catatan/)).toHaveValue("");
    expect(field(/^Catatan/)).not.toBeRequired();
    expect(
      screen.queryByRole("button", { name: "Buang perubahan" }),
    ).toBeNull();
    expect(unsavedMessage(dialog)).toHaveClass("invisible");
  });

  it("keeps the outer dialog untouched when the save confirmation is cancelled", async () => {
    const { user, onRecord } = setupDialog();
    const { dialog } = await openRecordDialog(user);
    await previewBuy(user);

    for (const dismiss of [
      (confirm: HTMLElement) =>
        user.click(within(confirm).getByRole("button", { name: "Batal" })),
      () => user.keyboard("{Escape}"),
    ]) {
      const confirm = await openConfirm(user);
      await dismiss(confirm);

      expect(confirm).not.toHaveAttribute("open");
      expect(dialog).toHaveAttribute("open");
      expect(unsavedMessage(dialog)).toHaveClass("invisible");
      expect(field(/^Kuantitas/)).toHaveValue(quantity);
      expect(field(/^Aset/)).toHaveValue("AAA");
      expect(
        within(dialog).getByRole("region", { name: "Dampak pratinjau" }),
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Simpan" })).toBeEnabled();
    }
    expect(onRecord).not.toHaveBeenCalled();
  });

  it("keeps every value and the type after a failed record and allows a new preview", async () => {
    const { user, onPreview } = setupDialog({
      onRecord: () =>
        Promise.reject(
          Object.assign(new Error("rejected"), {
            kind: "rejected",
            reason: "insufficient_quantity",
            seq: 5,
            new_seq: 5,
          }),
        ),
    });
    const { dialog } = await openRecordDialog(user);
    await chooseType(user, "SELL");
    await fillBuy(user);
    await user.type(field(/^Catatan/), "rebalance");
    await user.selectOptions(field(/^Sumber/), "bybit");
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Simpan" })).toBeEnabled();
    });
    const confirm = await openConfirm(user);
    await user.click(
      within(confirm).getByRole("button", { name: "Simpan permanen" }),
    );

    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      i18next.t("events.reasons.insufficient_quantity"),
    );
    expect(dialog).toHaveAttribute("open");
    expect(typeSelect()).toHaveValue("SELL");
    expect(field(/^Aset/)).toHaveValue("AAA");
    expect(field(/^Kuantitas/)).toHaveValue(quantity);
    expect(field(/^Harga/)).toHaveValue("48.9");
    expect(field(/^Jumlah/)).toHaveTextContent("122.25 USD");
    expect(field(/^Biaya/)).toHaveValue("0.1");
    expect(field(/^Catatan/)).toHaveValue("rebalance");
    expect(field(/^Sumber/)).toHaveValue("bybit");
    expect(screen.getByRole("button", { name: "Simpan" })).toBeDisabled();

    await user.type(field(/^Catatan/), "!");
    await waitFor(() => {
      expect(onPreview).toHaveBeenLastCalledWith(
        expect.objectContaining({ event_type: "SELL", note: "rebalance!" }),
      );
    });
  });

  it("guards a dirty form against Escape and lets a clean one close", async () => {
    const { user } = setupDialog();
    const { dialog } = await openRecordDialog(user);

    await user.keyboard("{Escape}");
    expect(dialog).not.toHaveAttribute("open");

    await openRecordDialog(user);
    await user.type(field(/^Catatan/), "5");
    await user.clear(field(/^Catatan/));
    await user.keyboard("{Escape}");
    expect(dialog).not.toHaveAttribute("open");

    await openRecordDialog(user);
    await user.type(field(/^Catatan/), "5");
    await user.keyboard("{Escape}");
    expect(dialog).toHaveAttribute("open");
    expect(unsavedMessage(dialog)).not.toHaveClass("invisible");
    expect(
      screen.getByRole("button", { name: "Buang perubahan" }),
    ).toHaveFocus();

    await user.type(field(/^Catatan/), "0");
    expect(unsavedMessage(dialog)).toHaveClass("invisible");
    expect(
      screen.queryByRole("button", { name: "Buang perubahan" }),
    ).toBeNull();

    await user.keyboard("{Escape}");
    expect(dialog).toHaveAttribute("open");
    await user.keyboard("{Escape}");
    expect(dialog).not.toHaveAttribute("open");
  });

  it("keeps preview amounts out of the dialog while hidden", async () => {
    setAmountsHidden(true);
    const { user } = setupDialog();
    const { dialog } = await openRecordDialog(user);
    await previewBuy(user);

    const panel = within(dialog).getByRole("region", {
      name: "Dampak pratinjau",
    });
    for (const raw of [
      "377.65",
      "122.35",
      "162.35",
      "7.5",
      "3.5",
      "2.5",
      "0.000000000000000001",
      "0.01",
      "$500",
      "$40",
      "$30",
      "$20",
    ]) {
      expect(panel.outerHTML).not.toContain(raw);
    }
    expect(panel.textContent).toContain("••••");
  });
});

function makeEvent(overrides: Partial<EventDto> = {}): EventDto {
  return {
    seq: 4,
    event_id: null,
    event_type: "DEPOSIT",
    occurred_at: "2026-03-15T12:00:00Z",
    recorded_at: "2026-03-15T12:00:01Z",
    asset: null,
    quantity: null,
    price_usd: null,
    amount_usd: "500",
    fee_usd: "0",
    source: "manual",
    note: null,
    reverses_seq: null,
    reversed_by: null,
    leaf_hash: "aa".repeat(32),
    chain_hash: "bb".repeat(32),
    to_asset: null,
    to_quantity: null,
    hash_version: 1,
    ...overrides,
  };
}

function setupReverse(
  overrides: Partial<Parameters<typeof ReverseEvent>[0]> = {},
) {
  const onPreview = vi.fn(() => Promise.resolve(preview));
  const onReverse = vi.fn(() => Promise.resolve());
  const view = render(
    <ReverseEvent
      event={makeEvent()}
      onPreview={onPreview}
      onReverse={onReverse}
      {...overrides}
    />,
  );
  return { onPreview, onReverse, user: userEvent.setup(), ...view };
}

describe("ReverseEvent", () => {
  it("is offered only for events that can still be reversed", () => {
    const { rerender, onPreview, onReverse } = setupReverse();
    expect(
      screen.getByRole("button", { name: "Balik event ini" }),
    ).toBeInTheDocument();

    for (const event of [
      makeEvent({ event_type: "REVERSAL", reverses_seq: 2 }),
      makeEvent({ reversed_by: 7 }),
    ]) {
      rerender(
        <ReverseEvent
          event={event}
          onPreview={onPreview}
          onReverse={onReverse}
        />,
      );
      expect(
        screen.queryByRole("button", { name: "Balik event ini" }),
      ).toBeNull();
    }
  });

  it("requires a note before previewing", async () => {
    const { user, onPreview } = setupReverse();
    await user.click(screen.getByRole("button", { name: "Balik event ini" }));
    const dialog = screen.getByRole("dialog", { name: "Balik event #4" });
    const note = field(/^Alasan pembalikan/);

    expect(note).toBeRequired();
    expect(note).toHaveAttribute("maxlength", "500");
    await user.click(screen.getByRole("button", { name: "Pratinjau" }));

    expect(onPreview).not.toHaveBeenCalled();
    expect(note).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("Isi alasan pembalikan.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Balik" })).toBeDisabled();
    expect(dialog).toHaveAttribute("open");
  });

  it("treats a whitespace-only note as empty", async () => {
    const { user, onPreview } = setupReverse();
    await user.click(screen.getByRole("button", { name: "Balik event ini" }));
    const note = field(/^Alasan pembalikan/);

    await user.type(note, "   ");
    await user.click(screen.getByRole("button", { name: "Pratinjau" }));

    expect(onPreview).not.toHaveBeenCalled();
    expect(note).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("Isi alasan pembalikan.")).toBeVisible();
  });

  it("guards a dirty form against closing", async () => {
    const { user } = setupReverse();
    await user.click(screen.getByRole("button", { name: "Balik event ini" }));
    const dialog = screen.getByRole("dialog", { name: "Balik event #4" });
    const message = screen.getByText(/Isian belum disimpan/);
    expect(message).toHaveClass("invisible");

    await user.type(field(/^Alasan pembalikan/), "salah input");
    const cancel = new Event("cancel", { cancelable: true });
    act(() => {
      dialog.dispatchEvent(cancel);
    });

    expect(cancel.defaultPrevented).toBe(true);
    expect(dialog).toHaveAttribute("open");
    expect(message).not.toHaveClass("invisible");
    const discard = screen.getByRole("button", { name: "Buang perubahan" });
    expect(discard).toHaveFocus();
    expect(discard).toHaveAttribute("aria-describedby", message.id);

    await user.click(discard);
    expect(dialog).not.toHaveAttribute("open");

    await user.click(screen.getByRole("button", { name: "Balik event ini" }));
    expect(field(/^Alasan pembalikan/)).toHaveValue("");
    await user.click(screen.getByRole("button", { name: "Batal" }));
    expect(dialog).not.toHaveAttribute("open");
  });

  it("previews, confirms and reverses with the note and source", async () => {
    const { user, onPreview, onReverse } = setupReverse();
    await user.click(screen.getByRole("button", { name: "Balik event ini" }));
    await user.type(field(/^Alasan pembalikan/), "setoran ganda");
    await user.selectOptions(field(/^Sumber/), "legacy");
    await user.click(screen.getByRole("button", { name: "Pratinjau" }));

    expect(onPreview).toHaveBeenCalledWith(4, "setoran ganda");
    const reverse = screen.getByRole("button", { name: "Balik" });
    await waitFor(() => {
      expect(reverse).toBeEnabled();
    });

    await user.click(reverse);
    expect(
      screen.getByRole("dialog", { name: "Balik event #4?" }),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("button", { name: "Batal" }).at(-1),
    ).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Balik permanen" }));

    expect(onReverse).toHaveBeenCalledExactlyOnceWith(
      4,
      "setoran ganda",
      "legacy",
    );
    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Balik event #4" }),
      ).toBeNull();
    });
  });

  it("reverses once and disables both confirm buttons while saving", async () => {
    let finish: () => void = () => undefined;
    const onReverse = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const { user } = setupReverse({ onReverse });
    await user.click(screen.getByRole("button", { name: "Balik event ini" }));
    await user.type(field(/^Alasan pembalikan/), "setoran ganda");
    await user.click(screen.getByRole("button", { name: "Pratinjau" }));
    const reverse = screen.getByRole("button", { name: "Balik" });
    await waitFor(() => {
      expect(reverse).toBeEnabled();
    });
    await user.click(reverse);
    const confirm = screen.getByRole("button", { name: "Balik permanen" });
    await user.click(confirm);
    await user.click(confirm);

    expect(onReverse).toHaveBeenCalledOnce();
    expect(reverse).toBeDisabled();
    expect(confirm).toBeDisabled();
    act(() => {
      confirm.closest("dialog")?.showModal();
    });
    await user.click(confirm);
    expect(onReverse).toHaveBeenCalledOnce();

    await act(async () => {
      finish();
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Balik event #4" }),
      ).toBeNull();
    });
  });

  async function rejectReversal(seq: number, newSeq: number | null) {
    const { user } = setupReverse({
      onPreview: () =>
        Promise.reject(
          Object.assign(new Error("rejected"), {
            kind: "rejected",
            reason: "negative_cash",
            seq,
            new_seq: newSeq,
          }),
        ),
    });
    await user.click(screen.getByRole("button", { name: "Balik event ini" }));
    await user.type(field(/^Alasan pembalikan/), "salah");
    await user.click(screen.getByRole("button", { name: "Pratinjau" }));
    return (await screen.findByRole("alert")).textContent;
  }

  it("names the later event a reversal would break", async () => {
    expect(await rejectReversal(6, 8)).toBe(
      "Membalik event ini membuat event #6 tidak valid: Kas tidak cukup: saldo kas akan menjadi negatif.",
    );
  });

  it("shows the plain reason when the reversal itself is rejected", async () => {
    expect(await rejectReversal(8, 8)).toBe(
      "Kas tidak cukup: saldo kas akan menjadi negatif.",
    );
  });
});

describe("ledgerErrorMessage", () => {
  const t = i18next.t.bind(i18next) as TFunction;
  const rejection = (seq: unknown, newSeq: unknown) => ({
    kind: "rejected",
    message: "event violates ledger rules",
    reason: "already_reversed",
    seq,
    new_seq: newSeq,
  });
  const plain = () => t("events.reasons.already_reversed");
  const breaks = (seq: number) =>
    `${t("events.reasons.reversalBreaks", { seq })} ${plain()}`;

  it("blames an earlier event only when its seq is below the new seq", () => {
    expect(ledgerErrorMessage(t, rejection(1, 2), "reversal")).toBe(breaks(1));
    expect(ledgerErrorMessage(t, rejection(5, 9), "reversal")).toBe(breaks(5));
    for (const [seq, newSeq] of [
      [9, 9],
      [10, 9],
      [5, null],
      [5, undefined],
      [null, 9],
      ["5", 9],
      [5, "9"],
    ]) {
      expect(ledgerErrorMessage(t, rejection(seq, newSeq), "reversal")).toBe(
        plain(),
      );
    }
  });

  it("never blames another event for a rejected draft", () => {
    expect(ledgerErrorMessage(t, rejection(5, 5), "record")).toBe(plain());
    expect(ledgerErrorMessage(t, rejection(3, 5), "record")).toBe(plain());
  });

  it("falls back to the kind message for other errors", () => {
    expect(
      ledgerErrorMessage(t, { kind: "rejected", reason: "nope" }, "record"),
    ).toBe(t("errors.kind.rejected"));
    expect(
      ledgerErrorMessage(
        t,
        { kind: "db_unavailable", seq: 1, new_seq: 2 },
        "reversal",
      ),
    ).toBe(t("errors.kind.dbUnavailable"));
  });

  it("explains an invalid entry instead of calling it a filter", () => {
    for (const context of ["record", "reversal"] as const) {
      expect(
        ledgerErrorMessage(
          t,
          { kind: "invalid_query", message: "note contains a control" },
          context,
        ),
      ).toBe(t("events.invalidEntry"));
    }
  });
});

describe("PreviewPanel", () => {
  const cells = (label: string) =>
    within(
      screen.getByRole("rowheader", { name: label }).closest("tr") ??
        document.body,
    )
      .getAllByRole("cell")
      .map((cell) => cell.textContent);

  it("lists the assets the Rust delta names, including new and closed ones", async () => {
    await i18next.changeLanguage("en");
    render(<PreviewPanel preview={preview} />);

    expect(
      screen.getByRole("columnheader", { name: "Change" }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/BBB/)).toBeNull();
    expect(cells("Cash")).toEqual(["$500.00", "$377.65", "−$122.35"]);
    expect(cells("Capital")).toEqual(["$500.00", "$500.00", "$0.00"]);
    expect(cells("Realized PnL")).toEqual(["$0.00", "$0.00", "−$7.50"]);
    expect(cells("Events")).toEqual(["4", "5", ""]);
    expect(cells("AAA quantity")).toEqual(["1", "3.5", "+2.5"]);
    expect(cells("AAA cost basis")).toEqual(["$40.00", "$162.35", "+$122.35"]);
    expect(cells("CCC quantity")).toEqual(["2", "—", "−2"]);
    expect(cells("CCC cost basis")).toEqual(["$20.00", "—", "−$20.00"]);
    expect(cells("DDD quantity")[0]).toBe("—");
    expect(cells("DDD quantity")[2]).toBe("+0.000000000000000001");
    expect(cells("DDD cost basis")).toEqual(["—", "$0.01", "+$0.01"]);
  });

  it("colours the money deltas and leaves quantity deltas uncoloured", async () => {
    await i18next.changeLanguage("en");
    render(<PreviewPanel preview={preview} />);

    expect(screen.getByText("−$122.35")).toHaveClass("text-loss");
    expect(screen.getByText("+$122.35")).toHaveClass("text-gain");
    expect(screen.getByText("+2.5")).not.toHaveClass("text-gain", "text-loss");
    expect(screen.getByText("−2")).not.toHaveClass("text-gain", "text-loss");
  });

  it("shows the delta from Rust as is, without recomputing it", async () => {
    await i18next.changeLanguage("en");
    render(
      <PreviewPanel
        preview={{
          ...preview,
          delta: { ...preview.delta, cash: "-1", positions: [] },
        }}
      />,
    );

    expect(cells("Cash")).toEqual(["$500.00", "$377.65", "−$1.00"]);
    expect(screen.queryByText(/AAA/)).toBeNull();
  });

  it("formats the event count for the active language", async () => {
    const counted = {
      ...preview,
      before: { ...preview.before, event_count: 1234 },
      after: { ...preview.after, event_count: 1235 },
    };
    await i18next.changeLanguage("en");
    const { unmount } = render(<PreviewPanel preview={counted} />);
    expect(cells("Events")).toEqual(["1,234", "1,235", ""]);
    unmount();

    await i18next.changeLanguage("id");
    render(<PreviewPanel preview={counted} />);
    expect(cells("Jumlah event")).toEqual(["1.234", "1.235", ""]);
  });

  it("hides every before, after and delta amount on request", async () => {
    await i18next.changeLanguage("en");
    render(<PreviewPanel preview={preview} />);

    act(() => {
      setAmountsHidden(true);
    });

    const hidden = document.body.textContent;
    for (const raw of [
      "377.65",
      "$500",
      "3.5",
      "162.35",
      "$40",
      "122.35",
      "7.50",
      "2.5",
      "0.000000000000000001",
      "$0.01",
      "$20",
    ]) {
      expect(hidden).not.toContain(raw);
    }
    const masked = `••••${i18next.t("privacy.hidden")}`;
    expect(cells("Cash")).toEqual([masked, masked, masked]);
    expect(cells("Events")).toEqual(["4", "5", ""]);
  });
});

describe("RecordEventForm swap", () => {
  it("shows the six swap fields, hides price and computed amount, and never calls tradeAmount", async () => {
    const { user, onTradeAmount, onPreview } = setup();
    await chooseType(user, "SWAP");

    expect(field(/^Aset asal/)).toBeInTheDocument();
    expect(field(/^Jumlah keluar/)).toBeInTheDocument();
    expect(field(/^Aset tujuan/)).toBeInTheDocument();
    expect(field(/^Jumlah masuk/)).toBeInTheDocument();
    expect(field(/^Nilai pasar \(USD\)/)).toBeInTheDocument();
    expect(field(/^Biaya \(USD\)/)).toHaveValue("0");
    expect(screen.queryByLabelText(/^Harga/)).toBeNull();
    expect(screen.queryByRole("status", { name: /^Jumlah/ })).toBeNull();

    fireEvent.change(field(/^Waktu terjadi/), {
      target: { value: "2026-03-15T12:30" },
    });
    await user.type(field(/^Aset asal/), "eth");
    await user.type(field(/^Jumlah keluar/), "1.25");
    await user.type(field(/^Aset tujuan/), "btc");
    await user.type(field(/^Jumlah masuk/), "0.01996");
    await user.type(field(/^Nilai pasar \(USD\)/), "1200.5");
    await user.clear(field(/^Biaya \(USD\)/));
    await user.type(field(/^Biaya \(USD\)/), "2.4");

    await waitFor(() => {
      expect(onPreview).toHaveBeenLastCalledWith({
        event_type: "SWAP",
        asset: "ETH",
        quantity: "1.25",
        price_usd: null,
        amount_usd: "1200.5",
        fee_usd: "2.4",
        note: null,
        occurred_at: new Date(2026, 2, 15, 12, 30).toISOString(),
        source: "manual",
        to_asset: "BTC",
        to_quantity: "0.01996",
      });
    });
    expect(onTradeAmount).not.toHaveBeenCalled();
    expect(
      await screen.findByText("Swap tidak mengubah kas USDT maupun modal."),
    ).toBeInTheDocument();
  });

  it("readDraft returns swap legs with null price and omits swap keys for other types", () => {
    expect(fieldsOf("SWAP")).toEqual({
      position: false,
      fee: true,
      noteRequired: false,
      swap: true,
    });

    const swapForm = document.createElement("form");
    for (const [name, value] of [
      ["event_type", "SWAP"],
      ["occurred_at", "2026-03-15T12:30"],
      ["asset", " eth "],
      ["quantity", "1.5"],
      ["to_asset", " btc "],
      ["to_quantity", "0.02"],
      ["amount_usd", "1200"],
      ["fee_usd", "2.4"],
      ["source", "manual"],
    ]) {
      const input = document.createElement("input");
      input.name = name;
      input.value = value;
      swapForm.appendChild(input);
    }
    expect(readDraft(swapForm)).toEqual({
      event_type: "SWAP",
      asset: "ETH",
      quantity: "1.5",
      price_usd: null,
      amount_usd: "1200",
      fee_usd: "2.4",
      note: null,
      occurred_at: new Date(2026, 2, 15, 12, 30).toISOString(),
      source: "manual",
      to_asset: "BTC",
      to_quantity: "0.02",
    });

    const buyForm = document.createElement("form");
    for (const [name, value] of [
      ["event_type", "BUY"],
      ["occurred_at", "2026-03-15T12:30"],
      ["asset", "eth"],
      ["quantity", "1"],
      ["price_usd", "1000"],
      ["fee_usd", "0"],
      ["source", "manual"],
    ]) {
      const input = document.createElement("input");
      input.name = name;
      input.value = value;
      buyForm.appendChild(input);
    }
    const buy = readDraft(buyForm);
    expect(buy.to_asset).toBeUndefined();
    expect(buy.to_quantity).toBeUndefined();
  });

  it("validates USDT and same-asset rules only after blur and clears them when fixed", async () => {
    const { user } = setup();
    await chooseType(user, "SWAP");

    const fromAsset = field(/^Aset asal/);
    const toAsset = field(/^Aset tujuan/);

    await user.type(fromAsset, "usdt");
    expect(fromAsset).toHaveAttribute("aria-invalid", "false");

    await user.tab();
    expect(fromAsset).toHaveAttribute("aria-invalid", "true");
    expect(
      screen.getByText(
        "USDT adalah kas. Untuk menukar ke atau dari USDT, pakai Beli atau Jual.",
      ),
    ).toBeVisible();

    await user.clear(fromAsset);
    await user.type(fromAsset, "ETH");
    expect(fromAsset).toHaveAttribute("aria-invalid", "false");

    await user.type(toAsset, "eth");
    expect(toAsset).toHaveAttribute("aria-invalid", "false");

    await user.tab();
    expect(toAsset).toHaveAttribute("aria-invalid", "true");
    expect(
      screen.getByText("Aset tujuan harus berbeda dari aset asal."),
    ).toBeVisible();

    await user.clear(fromAsset);
    await user.type(fromAsset, "SOL");
    expect(toAsset).toHaveAttribute("aria-invalid", "false");

    await user.clear(toAsset);
    await user.type(toAsset, "USDT");
    expect(toAsset).toHaveAttribute("aria-invalid", "false");
    await user.tab();
    expect(toAsset).toHaveAttribute("aria-invalid", "true");
  });

  it("maps every swap rejection reason and marks fee invalid on swap_fee_not_below_amount", async () => {
    const t: TFunction = i18next.t.bind(i18next);
    const reasons = [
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
    ] as const;

    for (const [reason, expected] of reasons) {
      expect(
        ledgerErrorMessage(t, { kind: "rejected", reason }, "record"),
      ).toBe(expected);
    }

    const onPreview = vi.fn(() =>
      Promise.reject(
        Object.assign(new Error("rejected"), {
          kind: "rejected",
          reason: "swap_fee_not_below_amount",
        }),
      ),
    );
    const { user } = setup({ onPreview });
    await chooseType(user, "SWAP");
    await user.type(field(/^Aset asal/), "ETH");
    await user.type(field(/^Jumlah keluar/), "1");
    await user.type(field(/^Aset tujuan/), "BTC");
    await user.type(field(/^Jumlah masuk/), "0.02");
    await user.type(field(/^Nilai pasar \(USD\)/), "100");
    await user.clear(field(/^Biaya \(USD\)/));
    await user.type(field(/^Biaya \(USD\)/), "100");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Fee harus lebih kecil dari nilai pasar swap.",
    );
    expect(field(/^Biaya \(USD\)/)).toHaveAttribute("aria-invalid", "true");

    await user.clear(field(/^Biaya \(USD\)/));
    await user.type(field(/^Biaya \(USD\)/), "1");
    expect(field(/^Biaya \(USD\)/)).toHaveAttribute("aria-invalid", "false");
  });

  it("shows the swap pair in ReverseEvent dialog for a swap event", async () => {
    const swapEvent: EventDto = {
      seq: 9,
      event_id: null,
      event_type: "SWAP",
      occurred_at: "2026-03-15T12:00:00Z",
      recorded_at: "2026-03-15T12:00:01Z",
      asset: "ETH",
      quantity: "1",
      price_usd: null,
      amount_usd: "1200",
      fee_usd: "2",
      source: "manual",
      note: null,
      reverses_seq: null,
      reversed_by: null,
      leaf_hash: "aa".repeat(32),
      chain_hash: "bb".repeat(32),
      to_asset: "BTC",
      to_quantity: "0.02",
      hash_version: 2,
    };
    const user = userEvent.setup();
    render(
      <ReverseEvent
        event={swapEvent}
        onPreview={vi.fn(() => Promise.resolve(preview))}
        onReverse={vi.fn(() => Promise.resolve())}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Balik event ini" }));
    const dialog = screen.getByRole("dialog", { name: "Balik event #9" });
    expect(within(dialog).getByText("Swap")).toBeInTheDocument();
    expect(dialog).toHaveTextContent(/ETH.*BTC/);
  });

  it("carries asset, quantity and fee across BUY and SWAP switches without spurious empty preview", async () => {
    const { user, onPreview } = setup();
    await previewBuy(user);
    const callsBeforeSwitch = onPreview.mock.calls.length;

    await chooseType(user, "SWAP");
    expect(field(/^Aset asal/)).toHaveValue("AAA");
    expect(field(/^Jumlah keluar/)).toHaveValue(quantity);
    expect(field(/^Biaya \(USD\)/)).toHaveValue("0.1");

    await settled();
    expect(onPreview.mock.calls.length).toBe(callsBeforeSwitch);
  });
});
