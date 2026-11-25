import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setAmountsHidden } from "@/app/privacy";
import { EventDetail } from "@/features/events/EventDetail";
import { EventsTable } from "@/features/events/EventsTable";
import type { EventDto } from "@/features/events/types";
import { SummaryView } from "@/features/summary/SummaryView";
import type { SummaryDto } from "@/features/summary/types";
import { formatQuantity, formatSignedUsd, formatUsd } from "@/lib/format";
import { commands } from "./commands";
import { renderAppAt, renderWithRouter } from "./render";

vi.mock("@/bindings", () => import("./commands"));

beforeEach(async () => {
  await i18next.changeLanguage("en");
});

afterEach(() => {
  setAmountsHidden(false);
  localStorage.removeItem("hide-amounts");
  localStorage.clear();
  vi.unstubAllGlobals();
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

describe("hide amounts toggle", () => {
  const summaryAmounts = [
    formatUsd(summary.cash),
    formatUsd(summary.capital),
    formatSignedUsd(summary.realized_pnl),
    "48213.77",
    "91357.13",
    "2468.35",
    "48,213.77",
    "91,357.13",
    "2,468.35",
  ];

  function expectNoAmountAnywhere() {
    const html = document.body.innerHTML;
    for (const text of summaryAmounts) {
      expect(html).not.toContain(text);
    }
    for (const element of document.body.querySelectorAll("*")) {
      for (const attribute of element.attributes) {
        for (const text of summaryAmounts) {
          expect(attribute.value).not.toContain(text);
        }
      }
    }
  }

  function stubMatchMedia() {
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
  }

  const announcers = () =>
    `${document.getElementById("announcer-polite")?.textContent ?? ""} ${
      document.getElementById("announcer-assertive")?.textContent ?? ""
    }`;

  afterEach(() => {
    commands.getSummary.mockReset();
  });

  it("turns the capital tiles into one pressed button that hides every amount", async () => {
    const user = userEvent.setup();
    renderWithRouter(
      <SummaryView
        summary={summary}
        isPending={false}
        error={undefined}
        verifying={false}
        onVerify={vi.fn()}
      />,
    );

    const tiles = await screen.findByRole("button", {
      name: /^Hide amounts Cash \$48,213\.77 Capital/,
    });
    expect(tiles).toHaveAttribute("aria-pressed", "false");

    await user.click(tiles);

    expect(
      screen.getByRole("button", {
        name: "Hide amounts Cash Amount hidden Capital Amount hidden Realized PnL Amount hidden",
      }),
    ).toBe(tiles);
    expect(tiles).toHaveAttribute("aria-pressed", "true");
    expect(within(tiles).getAllByText("Amount hidden")).toHaveLength(3);
    expectNoAmountAnywhere();
  });

  it("toggles with Ctrl+H and announces the state without any amount", async () => {
    stubMatchMedia();
    commands.getSummary.mockResolvedValue(summary);
    renderAppAt("/summary");
    await screen.findByText(formatUsd(summary.cash));

    const shortcut = fireEvent.keyDown(document, { key: "h", ctrlKey: true });

    expect(shortcut).toBe(false);
    expect(localStorage.getItem("hide-amounts")).toBe("true");
    await waitFor(() => {
      expect(document.getElementById("announcer-polite")).toHaveTextContent(
        "Amounts hidden",
      );
    });
    expectNoAmountAnywhere();
    for (const text of summaryAmounts) {
      expect(announcers()).not.toContain(text);
    }

    fireEvent.keyDown(document, { key: "h", ctrlKey: true, repeat: true });
    fireEvent.keyDown(document, { key: "h", ctrlKey: true, isComposing: true });
    expect(localStorage.getItem("hide-amounts")).toBe("true");

    fireEvent.keyDown(document, { key: "H", ctrlKey: true });
    expect(localStorage.getItem("hide-amounts")).toBeNull();
    await waitFor(() => {
      expect(document.getElementById("announcer-polite")).toHaveTextContent(
        "Amounts shown",
      );
    });
  });

  it.each([
    { key: "h", ctrlKey: true, shiftKey: true },
    { key: "h", ctrlKey: true, altKey: true },
    { key: "h", metaKey: true },
    { key: "h" },
  ])("ignores %o", async (init) => {
    stubMatchMedia();
    renderAppAt("/risk");
    await screen.findByRole("heading", { level: 1, name: "Risk" });

    expect(fireEvent.keyDown(document, init)).toBe(true);
    expect(localStorage.getItem("hide-amounts")).toBeNull();
  });

  it("toggles from a focused input as well", async () => {
    stubMatchMedia();
    renderAppAt("/settings");
    const host = await screen.findByRole("textbox", { name: /Host/ });
    host.focus();

    expect(fireEvent.keyDown(host, { key: "h", ctrlKey: true })).toBe(false);
    expect(localStorage.getItem("hide-amounts")).toBe("true");
  });

  it("stops listening once the layout unmounts", async () => {
    stubMatchMedia();
    renderAppAt("/risk");
    await screen.findByRole("heading", { level: 1, name: "Risk" });

    cleanup();

    expect(fireEvent.keyDown(document, { key: "h", ctrlKey: true })).toBe(true);
    expect(localStorage.getItem("hide-amounts")).toBeNull();
  });

  it("offers the same state as a switch in Settings", async () => {
    stubMatchMedia();
    const user = userEvent.setup();
    renderAppAt("/settings");

    const toggle = await screen.findByRole("switch", { name: "Hide amounts" });
    expect(toggle).toHaveAttribute("aria-checked", "false");
    expect(toggle).toHaveAccessibleDescription(/Ctrl\+H/);

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-checked", "true");
    expect(localStorage.getItem("hide-amounts")).toBe("true");

    act(() => {
      setAmountsHidden(false);
    });
    expect(toggle).toHaveAttribute("aria-checked", "false");
  });
});
