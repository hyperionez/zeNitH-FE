import { act, screen } from "@testing-library/react";
import i18next from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setAmountsHidden } from "@/app/privacy";
import { EventDetail } from "@/features/events/EventDetail";
import { EventsTable } from "@/features/events/EventsTable";
import type { EventDto } from "@/features/events/types";
import { SummaryView } from "@/features/summary/SummaryView";
import type { SummaryDto } from "@/features/summary/types";
import { formatQuantity, formatSignedUsd, formatUsd } from "@/lib/format";
import { renderWithRouter } from "./render";

beforeEach(async () => {
  await i18next.changeLanguage("en");
});

afterEach(() => {
  setAmountsHidden(false);
  localStorage.clear();
});

const summary: SummaryDto = {
  cash: "48213.77",
  capital: "91357.13",
  realized_pnl: "-2468.35",
  positions: [
    {
      asset: "AAA",
      quantity: "3.1415926",
      cost: "7777.31",
      average_cost: "2475.62",
    },
  ],
  event_count: 7,
  head_seq: 7,
  head_chain_hash: "ab".repeat(32),
};

const event: EventDto = {
  seq: 7,
  event_id: null,
  event_type: "BUY",
  occurred_at: "2026-03-15T12:00:00Z",
  recorded_at: "2026-03-15T12:00:01Z",
  asset: "AAA",
  quantity: "0.8642",
  price_usd: "13579.24",
  amount_usd: "11735.31",
  fee_usd: "48.29",
  source: null,
  note: null,
  reverses_seq: null,
  reversed_by: null,
  leaf_hash: "cd".repeat(32),
  chain_hash: "ef".repeat(32),
};

const shown = [
  formatUsd(summary.cash),
  formatUsd(summary.capital),
  formatSignedUsd(summary.realized_pnl),
  formatQuantity("3.1415926"),
  formatUsd("7777.31"),
  formatUsd("2475.62"),
  formatQuantity("0.8642"),
  formatUsd("13579.24"),
  formatUsd("11735.31"),
  formatUsd("48.29"),
];

const raw = [
  "48213.77",
  "91357.13",
  "2468.35",
  "3.1415926",
  "7777.31",
  "2475.62",
  "0.8642",
  "13579.24",
  "11735.31",
  "48.29",
];

describe("hide amounts", () => {
  it("keeps every amount out of the summary, events table and event detail", async () => {
    renderWithRouter(
      <>
        <SummaryView
          summary={summary}
          isPending={false}
          error={undefined}
          verifying={false}
          onVerify={vi.fn()}
        />
        <EventsTable events={[event]} />
        <EventDetail event={event} />
      </>,
    );
    await screen.findByRole("region", { name: "Positions" });

    const visible = document.body.textContent;
    for (const text of shown) {
      expect(visible).toContain(text);
    }

    act(() => {
      setAmountsHidden(true);
    });

    const hidden = document.body.textContent;
    for (const text of [...shown, ...raw]) {
      expect(hidden).not.toContain(text);
    }
  });
});
