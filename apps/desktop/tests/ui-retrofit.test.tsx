import { screen, waitFor, within } from "@testing-library/react";
import i18next from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearAll } from "@/app/notifications";
import type { EventDto } from "@/features/events/types";
import type { ProposalBatchDto } from "@/features/proposals/api";
import { commands } from "./commands";
import "./dialog";
import { renderAppAt } from "./render";

vi.mock("@/bindings", () => import("./commands"));

const slow = { timeout: 10_000 };
const scrollIntoView = vi.fn();

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const sampleEvent: EventDto = {
  seq: 7,
  event_id: null,
  event_type: "BUY",
  occurred_at: "2026-03-15T12:00:00Z",
  recorded_at: "2026-03-15T12:00:01Z",
  asset: "AAA",
  quantity: "1",
  price_usd: "100",
  amount_usd: "100",
  fee_usd: "0",
  source: null,
  note: null,
  reverses_seq: null,
  reversed_by: null,
  leaf_hash: "aa".repeat(32),
  chain_hash: "bb".repeat(32),
  to_asset: null,
  to_quantity: null,
  hash_version: 1,
};

function makeBatch(index: number): ProposalBatchDto {
  return {
    batch_id: `0b5f3c1e-0000-4000-8000-00000000000${String(index)}`,
    source: "import:csv",
    status: "pending",
    created_at: `2026-03-1${String(index)}T12:00:00Z`,
    updated_at: `2026-03-1${String(index)}T12:00:00Z`,
    decided_at: null,
    rationale: `Batch note ${String(index)}`,
    item_count: 1,
    warning_count: 0,
    items: [
      {
        id: `0b5f3c1e-0000-4000-8000-000000000a0${String(index)}`,
        batch_ord: 0,
        status: "pending",
        event_type: "BUY",
        asset: "AAA",
        quantity: "1",
        price_usd: "10",
        amount_usd: "10",
        fee_usd: "0",
        note: null,
        reverses_seq: null,
        occurred_at: "2026-03-15T12:00:00Z",
        warnings: [],
        resulting_seq: null,
        to_asset: null,
        to_quantity: null,
        updated_at: "2026-03-15T12:00:00Z",
      },
    ],
  };
}

beforeEach(async () => {
  vi.resetAllMocks();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  Element.prototype.scrollIntoView = scrollIntoView;
  clearAll();
  await i18next.changeLanguage("en");
  commands.getConnectionSettings.mockResolvedValue({
    host: "127.0.0.1",
    port: 5432,
    database: "ledger",
    user: "ledger_app",
    allow_remote: false,
    has_password: true,
  });
  commands.getDemoStatus.mockResolvedValue({
    enabled: false,
    has_password: false,
  });
  commands.ensureScheduledAnchor.mockResolvedValue({
    settings: null,
    signer: { state: "not_set", env_file: null, address: null },
    ledger_head_seq: 7,
    anchored_to_seq: 0,
    unanchored_events: 7,
    oldest_unanchored_at: null,
    last_batch: null,
    due: null,
    next_due_at: null,
    running: false,
    last_run: null,
    alarm: null,
    demo: false,
  });
});

afterEach(() => {
  scrollIntoView.mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("EventDetailPage aside gating", () => {
  it("mounts the blockchain proof aside only after the event finishes loading", async () => {
    const pendingEvent = deferred<EventDto>();
    commands.getEvent.mockReturnValue(pendingEvent.promise);
    renderAppAt("/events/7");

    await screen.findByRole("link", { name: "Back to event list" }, slow);
    expect(
      screen.queryByRole("heading", { name: "Blockchain proof" }),
    ).toBeNull();
    expect(document.querySelector(".event-layout")).toBeNull();

    pendingEvent.resolve(sampleEvent);

    expect(
      await screen.findByRole("heading", { name: "Blockchain proof" }, slow),
    ).toBeInTheDocument();
    expect(document.querySelector(".event-layout")).not.toBeNull();
  });
});

describe("SettingsPage layout, section order, search params, and demo mode", () => {
  it("renders all 11 sections in the updated order inside .settings-grid with wide vs compact cards", async () => {
    renderAppAt("/settings");

    await screen.findByRole("heading", { level: 2, name: "Connection" }, slow);
    const grid = document.querySelector<HTMLElement>(".settings-grid");
    if (grid === null) {
      throw new Error("settings grid is missing");
    }
    expect(grid).not.toBeNull();
    const sections = Array.from(grid.children).filter(
      (element) => element.tagName === "SECTION",
    );
    const titles = sections.map(
      (section) =>
        within(section as HTMLElement).getAllByRole("heading", { level: 2 })[0]
          ?.textContent,
    );
    expect(titles).toEqual([
      "Connection",
      "Demo mode",
      "Appearance",
      "Analysis",
      "Privacy",
      "AI assistant",
      "Local MCP client access",
      "Exchange",
      "Backup",
      "Blockchain anchoring",
      "About",
    ]);

    const wideFlags = sections.map((section) =>
      section.classList.contains("settings-card-wide"),
    );
    expect(wideFlags).toEqual([
      true,
      false,
      false,
      false,
      false,
      true,
      true,
      true,
      true,
      true,
      true,
    ]);
  });

  it.each([
    ["ai", "AI assistant"],
    ["mcp", "Local MCP client access"],
    ["exchange", "Exchange"],
    ["demo", "Demo mode"],
    ["anchor", "Blockchain anchoring"],
  ])("focuses and scrolls to ?section=%s", async (section, headingName) => {
    renderAppAt(`/settings?section=${section}`);

    const heading = await screen.findByRole(
      "heading",
      { level: 2, name: headingName },
      slow,
    );
    await waitFor(() => {
      expect(heading).toHaveFocus();
    });
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" });
  });

  it("hides connection and backup forms when demo mode is enabled", async () => {
    commands.getDemoStatus.mockResolvedValue({
      enabled: true,
      has_password: true,
    });
    renderAppAt("/settings");

    expect(
      await screen.findByText(
        "The connection to your real data cannot be changed while demo mode is on. Turn demo mode off first.",
        {},
        slow,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Backups are not available in demo mode. Turn demo mode off to set up and run backups.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: /Host/ })).toBeNull();
  });
});

describe("ProposalsPage masonry layout", () => {
  it("keeps the Load more button outside .masonry-columns and preserves natural card order", async () => {
    commands.countPendingProposalBatches.mockResolvedValue(2);
    commands.listProposals.mockResolvedValue({
      batches: [makeBatch(1), makeBatch(2)],
      next_cursor: {
        sort_at: "2026-03-11T12:00:00Z",
        batch_id: "0b5f3c1e-0000-4000-8000-000000000002",
      },
    });
    renderAppAt("/proposals");

    const loadMore = await screen.findByRole(
      "button",
      { name: "Load more" },
      slow,
    );
    const masonry = document.querySelector<HTMLElement>(
      ".masonry-columns.proposal-columns",
    );
    if (masonry === null) {
      throw new Error("proposal masonry is missing");
    }
    expect(masonry).not.toBeNull();
    expect(masonry.contains(loadMore)).toBe(false);

    const cards = within(masonry).getAllByRole("article");
    expect(cards).toHaveLength(2);
    expect(cards[0]).toHaveTextContent("Batch note 1");
    expect(cards[1]).toHaveTextContent("Batch note 2");
    const links = within(masonry).getAllByRole("link", { name: "Review" });
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/proposals/0b5f3c1e-0000-4000-8000-000000000001",
      "/proposals/0b5f3c1e-0000-4000-8000-000000000002",
    ]);
  });
});
