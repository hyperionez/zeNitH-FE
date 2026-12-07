import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EventDetail } from "@/features/events/EventDetail";
import { EventsTable } from "@/features/events/EventsTable";
import { EventTypeBadge } from "@/components/events/EventTypeBadge";
import { Pagination } from "@/components/events/Pagination";
import { typeIdentity } from "@/components/events/type-identity";
import { eventTypes, type EventDto } from "@/features/events/types";
import { commands } from "./commands";
import { renderAppAt, renderWithRouter } from "./render";

vi.mock("@/bindings", () => import("./commands"));

beforeEach(async () => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  await i18next.changeLanguage("id");
});

function makeEvent(overrides: Partial<EventDto>): EventDto {
  return {
    seq: 1,
    event_id: null,
    event_type: "BUY",
    occurred_at: "2026-03-15T12:00:00Z",
    recorded_at: "2026-03-15T12:00:01Z",
    asset: "AAA",
    quantity: "2",
    price_usd: "10",
    amount_usd: "20",
    fee_usd: "0.1",
    source: null,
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

describe("events route", () => {
  it("writes the filter to the URL search and resets the page", async () => {
    const router = renderAppAt("/events?page=3&size=50");
    const user = userEvent.setup();
    const trigger = await screen.findByRole("button", {
      name: "Jenis event Semua jenis",
    });
    const panel = document.getElementById(
      trigger.getAttribute("popovertarget") ?? "",
    );
    expect(panel).toHaveAttribute("popover", "auto");
    expect(trigger).not.toHaveAttribute("aria-haspopup");
    expect(trigger.closest("form")).toContainElement(panel);
    expect(panel?.querySelector("[role=menu]")).toBeNull();

    expect(screen.queryByRole("checkbox", { name: "Beli" })).toBeNull();
    await user.click(trigger);
    await user.click(screen.getByRole("checkbox", { name: "Beli" }));
    expect(trigger).toHaveAccessibleName("Jenis event 1 jenis dipilih");
    await user.click(screen.getByRole("checkbox", { name: "Jual" }));
    expect(trigger).toHaveAccessibleName("Jenis event 2 jenis dipilih");
    await user.click(screen.getByRole("checkbox", { name: "Jual" }));
    await user.type(screen.getByLabelText("Aset"), "AAA");
    await user.type(screen.getByLabelText("Cari di catatan"), "rebalance");
    await user.click(screen.getByRole("button", { name: "Terapkan" }));

    await waitFor(() => {
      expect(router.state.location.search).toEqual({
        types: ["BUY"],
        asset: "AAA",
        q: "rebalance",
        page: 1,
        size: 50,
      });
    });
    await user.click(
      screen.getByRole("button", { name: "Jenis event 1 jenis dipilih" }),
    );
    expect(screen.getByRole("checkbox", { name: "Beli" })).toBeChecked();
    expect(screen.getByLabelText("Aset")).toHaveValue("AAA");

    await user.click(screen.getByRole("button", { name: "Atur ulang" }));

    await waitFor(() => {
      expect(router.state.location.search).toEqual({
        page: 1,
        size: 50,
      });
    });
    expect(screen.getByLabelText("Aset")).toHaveValue("");
    await user.click(
      screen.getByRole("button", { name: "Jenis event Semua jenis" }),
    );
    expect(screen.getByRole("checkbox", { name: "Beli" })).not.toBeChecked();
  });

  it("reads a type selection from the URL into the trigger summary", async () => {
    renderAppAt("/events?types=%5B%22BUY%22%2C%22SELL%22%5D");
    const user = userEvent.setup();

    await user.click(
      await screen.findByRole("button", {
        name: "Jenis event 2 jenis dipilih",
      }),
    );
    expect(screen.getByRole("checkbox", { name: "Beli" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Jual" })).toBeChecked();
  });

  it("counts the checked types in the trigger summary", async () => {
    await i18next.changeLanguage("en");
    renderAppAt("/events");
    const user = userEvent.setup();
    const trigger = await screen.findByRole("button", { name: /^Event types/ });
    const summary = () => trigger.textContent;
    await user.click(trigger);
    const boxes = ["Buy", "Sell", "Deposit", "Withdraw", "Loss"].map((name) =>
      screen.getByRole("checkbox", { name }),
    );

    expect(summary()).toBe("All types");
    const seen = [];
    for (const box of boxes) {
      await user.click(box);
      seen.push(summary());
    }
    expect(seen).toEqual([
      "1 type selected",
      "2 types selected",
      "3 types selected",
      "4 types selected",
      "5 types selected",
    ]);
    for (const box of boxes) {
      await user.click(box);
    }
    expect(summary()).toBe("All types");

    await i18next.changeLanguage("id");
    await user.click(screen.getByRole("checkbox", { name: "Beli" }));
    expect(summary()).toBe("1 jenis dipilih");
    await user.click(screen.getByRole("checkbox", { name: "Beli" }));
    expect(summary()).toBe("Semua jenis");
  });

  it("leaves types out of the URL when none are selected", async () => {
    const router = renderAppAt("/events?types=%5B%22BUY%22%5D");
    const user = userEvent.setup();

    await user.click(
      await screen.findByRole("button", {
        name: "Jenis event 1 jenis dipilih",
      }),
    );
    await user.click(screen.getByRole("checkbox", { name: "Beli" }));
    await user.click(screen.getByRole("button", { name: "Terapkan" }));

    await waitFor(() => {
      expect(router.state.location.search).toEqual({ page: 1, size: 25 });
    });
    expect(router.state.location.href).not.toContain("types");
  });

  it("no longer has a record page", async () => {
    renderAppAt("/events/new");

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Halaman tidak ditemukan",
      }),
    ).toBeInTheDocument();
  });

  it("queries a typed asset trimmed and uppercased", async () => {
    renderAppAt("/events");
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText("Aset"), "  aaa ");
    await user.click(screen.getByRole("button", { name: "Terapkan" }));

    await waitFor(() => {
      expect(commands.listEvents).toHaveBeenLastCalledWith(
        expect.objectContaining({ asset: "AAA" }),
        1,
        25,
      );
    });
    expect(screen.getByLabelText("Aset")).toHaveValue("AAA");
  });

  it("keeps the search when returning from an event detail", async () => {
    const router = renderAppAt("/events/42?asset=%22AAA%22&page=2");
    const user = userEvent.setup();

    expect(
      await screen.findByRole("heading", { level: 1, name: "Detail event" }),
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole("link", { name: "Kembali ke daftar event" }),
    );

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/events");
    });
    expect(router.state.location.search).toMatchObject({
      asset: "AAA",
      page: 2,
    });
    expect(screen.getByLabelText("Aset")).toHaveValue("AAA");
  });

  it("treats a non-numeric seq as not found", async () => {
    renderAppAt("/events/abc");

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Halaman tidak ditemukan",
      }),
    ).toBeInTheDocument();
  });

  it("says not connected yet while the ledger cannot be reached", async () => {
    commands.listEvents.mockRejectedValue({
      kind: "db_unavailable",
      message: "made-up",
    });
    renderAppAt("/events");

    expect(
      await screen.findByText("Belum terkoneksi. Mencoba menghubungkan lagi…"),
    ).toHaveAttribute("role", "status");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("main")).not.toHaveTextContent(/database/i);
  });
});

describe("event type identity", () => {
  it("gives every event type an icon and a group", () => {
    expect(Object.keys(typeIdentity).sort()).toEqual([...eventTypes].sort());
    for (const type of eventTypes) {
      expect(typeIdentity[type].icon).toBeDefined();
      expect(["trade", "cash", "correction", "other"]).toContain(
        typeIdentity[type].group,
      );
    }
  });

  it("badges every type with its label, group and a decorative icon", () => {
    for (const type of eventTypes) {
      const { container, unmount } = render(<EventTypeBadge type={type} />);
      const badge = container.firstElementChild;
      expect(badge).toHaveAttribute("data-group", typeIdentity[type].group);
      expect(badge).toHaveTextContent(i18next.t(`events.types.${type}`));
      expect(badge?.querySelector("svg")).toHaveAttribute(
        "aria-hidden",
        "true",
      );
      unmount();
    }
  });

  it("shows an unknown type as plain text in the other group", () => {
    const { container } = render(<EventTypeBadge type="MYSTERY" />);
    const badge = container.firstElementChild;
    expect(badge).toHaveAttribute("data-group", "other");
    expect(badge).toHaveTextContent("MYSTERY");
    expect(badge?.querySelector("svg")).toBeNull();
  });
});

describe("Pagination", () => {
  it("disables the buttons that lead nowhere and reports the position", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(
      <Pagination page={1} size={25} total={95} onChange={onChange} />,
    );

    expect(screen.getByText("Halaman 1 dari 4")).toBeInTheDocument();
    expect(screen.getByText("95 event")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Halaman pertama" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Halaman sebelumnya" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Halaman berikutnya" }),
    ).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "Halaman terakhir" }));
    expect(onChange).toHaveBeenLastCalledWith({ page: 4, size: 25 });

    rerender(<Pagination page={4} size={25} total={95} onChange={onChange} />);
    expect(
      screen.getByRole("button", { name: "Halaman berikutnya" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Halaman terakhir" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Halaman pertama" }),
    ).toBeEnabled();
  });

  it("returns to the first page when the size changes", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<Pagination page={3} size={25} total={95} onChange={onChange} />);

    await user.selectOptions(
      screen.getByRole("combobox", { name: "Baris per halaman" }),
      "50",
    );

    expect(onChange).toHaveBeenLastCalledWith({ page: 1, size: 50 });
  });
});

describe("EventsTable", () => {
  it("strikes reversed rows, names the reversal and links each seq", async () => {
    renderWithRouter(
      <EventsTable
        events={[
          makeEvent({ seq: 1, reversed_by: 3 }),
          makeEvent({ seq: 2, event_type: "DEPOSIT", asset: null }),
          makeEvent({ seq: 3, event_type: "REVERSAL", reverses_seq: 1 }),
        ]}
      />,
    );

    const region = await screen.findByRole("region", { name: "Daftar event" });
    expect(region).toHaveAttribute("tabindex", "0");
    expect(within(region).getAllByRole("columnheader")).toHaveLength(9);

    const reversedLink = screen.getByRole("link", { name: "#1" });
    expect(reversedLink).toHaveAttribute("href", "/events/1");
    const reversedRow = reversedLink.closest("tr");
    expect(reversedRow).not.toBeNull();
    const row = within(reversedRow as HTMLElement);
    expect(row.getByText("Dibalik oleh #3")).toBeInTheDocument();
    expect(reversedLink.closest("th")).toHaveClass("line-through");
    expect(row.getByText("Beli").closest("td")).toHaveClass("line-through");

    const reversalRow = screen.getByRole("link", { name: "#3" }).closest("tr");
    expect(
      within(reversalRow as HTMLElement).getByText("Membalik #1"),
    ).toBeInTheDocument();
    expect(reversalRow?.querySelector(".line-through")).toBeNull();
    expect(screen.getByRole("link", { name: "#2" })).toHaveAttribute(
      "href",
      "/events/2",
    );
    expect(document.querySelector("tr[data-highlight]")).toBeNull();
  });

  it("marks only the highlighted seq", async () => {
    renderWithRouter(
      <EventsTable
        events={[makeEvent({ seq: 1 }), makeEvent({ seq: 2 })]}
        highlightSeq={2}
      />,
    );

    const row = (await screen.findByRole("link", { name: "#2" })).closest("tr");
    expect(row).toHaveAttribute("data-highlight");
    expect(
      screen.getByRole("link", { name: "#1" }).closest("tr"),
    ).not.toHaveAttribute("data-highlight");
  });

  it("renders swap legs, sr labels, price dash and strikes reversed swap rows", async () => {
    renderWithRouter(
      <EventsTable
        events={[
          makeEvent({
            seq: 10,
            event_type: "SWAP",
            asset: "ETH",
            quantity: "1.5",
            price_usd: null,
            amount_usd: "1200",
            fee_usd: "2.4",
            to_asset: "BTC",
            to_quantity: "0.02",
            hash_version: 2,
          }),
          makeEvent({
            seq: 11,
            event_type: "SWAP",
            asset: "SOL",
            quantity: "10",
            price_usd: null,
            amount_usd: "500",
            fee_usd: "1",
            to_asset: "ADA",
            to_quantity: "400",
            reversed_by: 12,
            hash_version: 2,
          }),
        ]}
      />,
    );

    const activeRow = (
      await screen.findByRole("link", { name: "#10" })
    ).closest("tr") as HTMLElement;
    expect(within(activeRow).getByText("Swap")).toBeInTheDocument();
    expect(activeRow).toHaveTextContent("ETH");
    expect(activeRow).toHaveTextContent("BTC");
    expect(within(activeRow).getByText("ke")).toHaveClass("sr-only");
    expect(within(activeRow).getByText("keluar")).toHaveClass("sr-only");
    expect(within(activeRow).getByText("masuk")).toHaveClass("sr-only");
    expect(within(activeRow).getByText("tidak berlaku untuk swap")).toHaveClass(
      "sr-only",
    );
    expect(activeRow.querySelector(".line-through")).toBeNull();

    const reversedRow = screen
      .getByRole("link", { name: "#11" })
      .closest("tr") as HTMLElement;
    expect(reversedRow).toHaveAttribute("data-reversed", "true");
    expect(within(reversedRow).getByText("Swap").closest("td")).toHaveClass(
      "line-through",
    );
    for (const cell of within(reversedRow).getAllByText(/SOL/)) {
      expect(cell.closest("td")).toHaveClass("line-through");
    }
  });
});

describe("EventDetail", () => {
  it("renders swap legs, market value and hash version without a price row", async () => {
    renderWithRouter(
      <EventDetail
        event={makeEvent({
          seq: 15,
          event_type: "SWAP",
          asset: "ETH",
          quantity: "1.5",
          price_usd: null,
          amount_usd: "1200",
          fee_usd: "2.4",
          to_asset: "BTC",
          to_quantity: "0.02",
          hash_version: 2,
        })}
      />,
    );

    expect(
      await screen.findByRole("heading", { name: "Event #15" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Dari")).toBeInTheDocument();
    expect(screen.getByText("Ke")).toBeInTheDocument();
    expect(screen.getByText("Nilai pasar (USD)")).toBeInTheDocument();
    expect(screen.queryByText("Harga (USD)")).toBeNull();
    expect(screen.getByText("Versi hash")).toBeInTheDocument();
    expect(screen.getByText("v2")).toBeInTheDocument();
  });

  it("renders hash version v1 for legacy non-swap events", async () => {
    renderWithRouter(
      <EventDetail event={makeEvent({ seq: 3, hash_version: 1 })} />,
    );

    expect(
      await screen.findByRole("heading", { name: "Event #3" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Versi hash")).toBeInTheDocument();
    expect(screen.getByText("v1")).toBeInTheDocument();
  });
});
