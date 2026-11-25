import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EventsTable } from "@/features/events/EventsTable";
import { Pagination } from "@/features/events/Pagination";
import type { EventDto } from "@/features/events/types";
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
    ...overrides,
  };
}

describe("events route", () => {
  it("writes the filter to the URL search and resets the page", async () => {
    const router = renderAppAt("/events?page=3&size=50");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("checkbox", { name: "Beli" }));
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
    expect(screen.getByRole("checkbox", { name: "Beli" })).toBeChecked();
    expect(screen.getByLabelText("Aset")).toHaveValue("AAA");

    await user.click(screen.getByRole("button", { name: "Atur ulang" }));

    await waitFor(() => {
      expect(router.state.location.search).toEqual({
        types: [],
        page: 1,
        size: 50,
      });
    });
    expect(screen.getByLabelText("Aset")).toHaveValue("");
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
  });
});
