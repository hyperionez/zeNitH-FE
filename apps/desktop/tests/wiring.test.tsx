import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CommandErrorKind } from "@/app/api";
import { conversationTurns, startTurn } from "@/app/conversation";
import { clearAll, useNotifications } from "@/app/notifications";
import { createQueryClient } from "@/app/router";
import { highlightDuration } from "@/features/events/EventsPage";
import { previewDelay } from "@/components/events/RecordEventForm";
import type { EventDto } from "@/features/events/types";
import type { SummaryDto } from "@/features/summary/types";
import { commands } from "./commands";
import { marketValuation } from "./market-fixtures";
import { renderAppAt } from "./render";
import "./dialog";

vi.mock("@/bindings", () => import("./commands"));

const slow = { timeout: 10_000 };

const summary: SummaryDto = {
  cash: "100.5",
  capital: "1000",
  realized_pnl: "-12.25",
  positions: [{ asset: "AAA", quantity: "2", cost: "50", average_cost: "25" }],
  event_count: 7,
  head_seq: 7,
  head_chain_hash: "0123456789abcdef".repeat(4),
};

function makeEvent(seq: number): EventDto {
  return {
    seq,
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
  };
}

beforeEach(async () => {
  vi.resetAllMocks();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  await i18next.changeLanguage("en");
  clearAll();
});

describe("summary route", () => {
  it("shows KPIs and verifies the ledger once per session", async () => {
    commands.getSummary.mockResolvedValue(summary);
    commands.verifyLedger.mockResolvedValue({
      status: "ok",
      head_seq: 7,
      head_chain_hash: summary.head_chain_hash,
      checked_at: "2026-03-15T12:00:00Z",
      tampered_seq: null,
      reason: null,
    });
    commands.getValuation.mockResolvedValue({
      ...marketValuation,
      realized_pnl: "-12.25",
    });
    const router = renderAppAt("/summary");
    const user = userEvent.setup();

    expect(
      await screen.findByText("−$12.25", undefined, slow),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("Verified", undefined, slow),
    ).toBeInTheDocument();
    expect(screen.getByText("#7")).toBeInTheDocument();
    expect(commands.verifyLedger).toHaveBeenCalledOnce();

    await router.navigate({ to: "/risk" });
    await router.navigate({ to: "/summary" });
    expect(
      await screen.findByText("Verified", undefined, slow),
    ).toBeInTheDocument();
    expect(commands.verifyLedger).toHaveBeenCalledOnce();

    await user.click(screen.getByRole("button", { name: "Verify again" }));
    await waitFor(() => {
      expect(commands.verifyLedger).toHaveBeenCalledTimes(2);
    }, slow);
  });

  it("shows the setup card for an unconfigured connection", async () => {
    renderAppAt("/summary");

    expect(
      await screen.findByRole(
        "heading",
        { name: "Database not connected" },
        slow,
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open Settings" })).toHaveAttribute(
      "href",
      "/settings",
    );
    expect(commands.verifyLedger).not.toHaveBeenCalled();
  });
});

describe("events routes", () => {
  it("pages with the validated search in the key and keeps the old page", async () => {
    const queryClient = createQueryClient();
    let resolveSecond: (
      value: Awaited<ReturnType<typeof commands.listEvents>>,
    ) => void = () => undefined;
    commands.listEvents
      .mockResolvedValueOnce({
        items: [makeEvent(60)],
        total: 60,
        page: 1,
        size: 25,
      })
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveSecond = resolve;
        }),
      );
    renderAppAt("/events?asset=%22AAA%22", queryClient);
    const user = userEvent.setup();

    expect(
      await screen.findByRole("link", { name: "#60" }, slow),
    ).toBeVisible();
    expect(commands.listEvents).toHaveBeenLastCalledWith(
      expect.objectContaining({ asset: "AAA", event_types: [] }),
      1,
      25,
    );

    await user.click(screen.getByRole("button", { name: "Next page" }));

    await waitFor(() => {
      expect(commands.listEvents).toHaveBeenLastCalledWith(
        expect.objectContaining({ asset: "AAA" }),
        2,
        25,
      );
    }, slow);
    expect(screen.getByRole("link", { name: "#60" })).toBeVisible();
    expect(screen.queryByText("Loading…")).toBeNull();

    resolveSecond({ items: [makeEvent(35)], total: 60, page: 2, size: 25 });
    expect(
      await screen.findByRole("link", { name: "#35" }, slow),
    ).toBeVisible();
    expect(
      queryClient
        .getQueryCache()
        .findAll({ queryKey: ["events", "list"] })
        .map((query) => query.queryKey[2]),
    ).toEqual([
      expect.objectContaining({ asset: "AAA", page: 1, size: 25, types: [] }),
      expect.objectContaining({ asset: "AAA", page: 2, size: 25, types: [] }),
    ]);
  });

  it("renders an event detail by its seq", async () => {
    commands.getEvent.mockResolvedValue(makeEvent(42));
    renderAppAt("/events/42");

    expect(
      await screen.findByRole("heading", { name: "Event #42" }, slow),
    ).toBeInTheDocument();
    expect(commands.getEvent).toHaveBeenCalledWith(42);
  });

  it("shows the not-found card for a missing event", async () => {
    commands.getEvent.mockRejectedValue({ kind: "not_found", message: "x" });
    renderAppAt("/events/41");

    expect(
      await screen.findByRole("heading", { name: "Page not found" }, slow),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Back to Summary" }),
    ).toBeInTheDocument();
  });
});

describe("settings route", () => {
  it("saves, invalidates ledger data and reports the health result", async () => {
    const queryClient = createQueryClient();
    queryClient.setQueryData(["summary"], summary);
    queryClient.setQueryData(["verification"], { status: "ok" });
    queryClient.setQueryData(["events", "list", { page: 1 }], { total: 0 });
    commands.healthCheck.mockResolvedValue({
      status: "not_configured",
      detail: null,
    });
    renderAppAt("/settings", queryClient);
    const user = userEvent.setup();

    commands.saveConnectionSettings.mockResolvedValue({
      status: "connected",
      detail: "made-up detail",
    });
    await user.type(
      await screen.findByLabelText("Password", undefined, slow),
      "made-up-secret",
    );
    await user.click(screen.getByRole("button", { name: "Save & connect" }));

    const form = screen.getByRole("form", { name: "Connection" });
    expect(
      await within(form).findByText(
        "Connection status: Connected",
        undefined,
        slow,
      ),
    ).toBeVisible();
    expect(within(form).queryByRole("status")).toBeNull();
    expect(commands.saveConnectionSettings).toHaveBeenCalledWith(
      {
        host: "127.0.0.1",
        port: 5432,
        database: "ledger",
        user: "postgres",
        allow_remote: false,
      },
      "made-up-secret",
    );
    const toasts = screen.getByRole("region", { name: "Notifications" });
    expect(
      await within(toasts).findByText("Connection settings saved."),
    ).toBeInTheDocument();
    expect(toasts).toHaveTextContent("Connection status: Connected");
    for (const queryKey of [
      ["summary"],
      ["verification"],
      ["events", "list", { page: 1 }],
    ]) {
      expect(queryClient.getQueryState(queryKey)?.isInvalidated).toBe(true);
    }
    const cached = JSON.stringify([
      queryClient
        .getQueryCache()
        .getAll()
        .map((query) => query.state),
      queryClient
        .getMutationCache()
        .getAll()
        .map((mutation) => mutation.state),
    ]);
    expect(cached).not.toContain("made-up-secret");
  });

  it("forgets the assistant conversation when the connection changes", async () => {
    commands.healthCheck.mockResolvedValue({
      status: "not_configured",
      detail: null,
    });
    startTurn("Made-up question about another database", null);
    renderAppAt("/settings");
    const user = userEvent.setup();

    commands.saveConnectionSettings.mockResolvedValue({
      status: "connected",
      detail: "made-up detail",
    });
    await user.type(
      await screen.findByLabelText("Password", undefined, slow),
      "made-up-secret",
    );
    await user.click(screen.getByRole("button", { name: "Save & connect" }));

    await waitFor(() => {
      expect(commands.saveConnectionSettings).toHaveBeenCalled();
    }, slow);
    await waitFor(() => {
      expect(conversationTurns()).toHaveLength(0);
    }, slow);
  });
});

describe("settings load failure", () => {
  it("warns above a still usable form with the defaults", async () => {
    commands.getConnectionSettings.mockRejectedValue({
      kind: "invalid_settings",
      message: "config file is not valid",
    });
    commands.healthCheck.mockResolvedValue({
      status: "not_configured",
      detail: null,
    });
    renderAppAt("/settings");

    expect(await screen.findByRole("alert", undefined, slow)).toHaveTextContent(
      "The saved connection settings could not be loaded. The form shows the defaults.",
    );
    const host = screen.getByRole("textbox", { name: /Host/ });
    expect(host).toHaveValue("127.0.0.1");
    expect(host).toBeEnabled();
  });
});

const preview = {
  before: summary,
  after: { ...summary, cash: "80.4", event_count: 8, head_seq: null },
  delta: { cash: "-20.1", capital: "0", realized_pnl: "0", positions: [] },
};

const schemaOutdated = {
  kind: "schema_outdated",
  message: "database schema is outdated; run ledger-migrate",
  reason: null,
  seq: null,
  new_seq: null,
};

async function previewBuy(user: ReturnType<typeof userEvent.setup>) {
  const dialog = within(
    await screen.findByRole("dialog", { name: "Record event" }),
  );
  fireEvent.change(dialog.getByLabelText(/^Occurred at/), {
    target: { value: "2026-03-15T12:30" },
  });
  await user.type(dialog.getByLabelText(/^Asset/), " aaa ");
  await user.type(dialog.getByLabelText(/^Quantity/), "2");
  await user.type(dialog.getByLabelText(/^Price/), "10");
}

async function openEventsWithSeven(queryClient = createQueryClient()) {
  commands.listEvents
    .mockResolvedValueOnce({
      items: [makeEvent(7)],
      total: 7,
      page: 1,
      size: 25,
    })
    .mockResolvedValue({
      items: [makeEvent(8), makeEvent(7)],
      total: 8,
      page: 1,
      size: 25,
    });
  commands.previewEvent.mockResolvedValue(preview);
  commands.tradeAmount.mockResolvedValue("20");
  renderAppAt("/events", queryClient);
  expect(await screen.findByRole("link", { name: "#7" }, slow)).toBeVisible();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
}

function fillBuy(dialog: HTMLElement) {
  const form = within(dialog);
  fireEvent.change(form.getByLabelText(/^Occurred at/), {
    target: { value: "2026-03-15T12:30" },
  });
  for (const [label, value] of [
    [/^Asset/, " aaa "],
    [/^Quantity/, "2"],
    [/^Price/, "10"],
  ] as const) {
    fireEvent.input(form.getByLabelText(label), { target: { value } });
  }
}

const realSetImmediate = (
  globalThis as unknown as { setImmediate: (callback: () => void) => unknown }
).setImmediate;

async function flushUntil(condition: () => boolean) {
  for (let round = 0; round < 50; round += 1) {
    if (condition()) {
      return;
    }
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
      await new Promise<void>((resolve) => {
        realSetImmediate(resolve);
      });
    });
  }
  if (!condition()) {
    throw new Error("flushUntil: the condition never became true");
  }
}

async function elapse(ms: number) {
  await act(() => vi.advanceTimersByTimeAsync(ms));
}

function enabledButton(container: HTMLElement, name: string) {
  const button = Array.from(container.querySelectorAll("button")).find(
    (candidate) => candidate.textContent === name,
  );
  return button !== undefined && !button.disabled ? button : null;
}

async function recordBuy() {
  fireEvent.click(screen.getByRole("button", { name: "Record event" }));
  const dialog = screen.getByRole("dialog", { name: "Record event" });
  fillBuy(dialog);
  await elapse(previewDelay);
  await flushUntil(() => enabledButton(dialog, "Save") !== null);
  fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
  await flushUntil(
    () => enabledButton(document.body, "Save permanently") !== null,
  );
  fireEvent.click(screen.getByRole("button", { name: "Save permanently" }));
  return dialog;
}

function highlightedRow(seq: number) {
  return (
    screen.queryByRole("link", { name: `#${String(seq)}` })?.closest("tr") ??
    null
  );
}

function isHighlighted(seq: number) {
  return highlightedRow(seq)?.hasAttribute("data-highlight") === true;
}

async function recordAndAwaitHighlight(seq: number) {
  const dialog = await recordBuy();
  await flushUntil(() => !dialog.hasAttribute("open") && isHighlighted(seq));
  return dialog;
}

describe("record and reverse routes", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("records the previewed draft in a dialog, refreshes ledger data and notifies once", async () => {
    const queryClient = createQueryClient();
    queryClient.setQueryData(["summary"], summary);
    queryClient.setQueryData(["connection-settings"], { host: "made-up" });
    await openEventsWithSeven(queryClient);
    commands.recordEvent.mockResolvedValue(makeEvent(8));

    const dialog = await recordAndAwaitHighlight(8);

    expect(dialog).not.toHaveAttribute("open");
    expect(highlightedRow(8)).toHaveAttribute("data-highlight");
    await flushUntil(
      () => within(toastRegion()).queryByText("Event #8 recorded") !== null,
    );
    const toasts = within(toastRegion()).getAllByText(/^Event #\d+ recorded$/);
    expect(toasts.map((toast) => toast.textContent)).toEqual([
      "Event #8 recorded",
    ]);
    expect(toasts[0]?.closest("[popover]")).toHaveAttribute(
      "data-tone",
      "success",
    );
    const draft = {
      event_type: "BUY",
      asset: "AAA",
      quantity: "2",
      price_usd: "10",
      amount_usd: "20",
      fee_usd: "0",
      note: null,
      occurred_at: new Date(2026, 2, 15, 12, 30).toISOString(),
      source: "manual",
    };
    expect(commands.previewEvent).toHaveBeenCalledExactlyOnceWith(draft);
    expect(commands.recordEvent).toHaveBeenCalledExactlyOnceWith(draft);
    expect(queryClient.getQueryState(["summary"])?.isInvalidated).toBe(true);
    expect(
      queryClient.getQueryState(["connection-settings"])?.isInvalidated,
    ).toBe(false);
  });

  it("highlights the new row for exactly the highlight duration", async () => {
    await openEventsWithSeven();
    commands.recordEvent.mockResolvedValue(makeEvent(8));

    await recordAndAwaitHighlight(8);

    await elapse(highlightDuration - 1);
    expect(highlightedRow(8)).toHaveAttribute("data-highlight");
    await elapse(1);
    expect(highlightedRow(8)).not.toHaveAttribute("data-highlight");
  });

  it("moves the highlight to a second record made within the duration", async () => {
    await openEventsWithSeven();
    commands.recordEvent
      .mockResolvedValueOnce(makeEvent(8))
      .mockResolvedValueOnce(makeEvent(9));

    await recordAndAwaitHighlight(8);
    await elapse(highlightDuration / 2);

    commands.listEvents.mockResolvedValue({
      items: [makeEvent(9), makeEvent(8), makeEvent(7)],
      total: 9,
      page: 1,
      size: 25,
    });
    await recordAndAwaitHighlight(9);

    expect(highlightedRow(8)).not.toHaveAttribute("data-highlight");
    await elapse(highlightDuration - 1);
    expect(highlightedRow(9)).toHaveAttribute("data-highlight");
    await elapse(1);
    expect(document.querySelector("tr[data-highlight]")).toBeNull();
  });

  it("clears the highlight timer when the page unmounts", async () => {
    await openEventsWithSeven();
    commands.recordEvent.mockResolvedValue(makeEvent(8));
    const setTimer = vi.spyOn(window, "setTimeout");
    const clearTimer = vi.spyOn(window, "clearTimeout");

    await recordAndAwaitHighlight(8);
    const index = setTimer.mock.calls.findIndex(
      ([, delay]) => delay === highlightDuration,
    );
    const timer: unknown = setTimer.mock.results[index]?.value;
    expect(timer).toBeDefined();

    const errors = vi.spyOn(console, "error");
    cleanup();
    expect(clearTimer).toHaveBeenCalledWith(timer);
    await elapse(highlightDuration);
    expect(errors).not.toHaveBeenCalled();
  });

  it.each([
    [
      "rejected",
      {
        kind: "rejected",
        message: "event violates ledger rules",
        reason: "negative_cash",
        seq: 8,
        new_seq: 8,
      },
      "Not enough cash: the cash balance would go negative.",
    ],
    [
      "db_unavailable",
      {
        kind: "db_unavailable",
        message: "database request failed",
        reason: null,
        seq: null,
        new_seq: null,
      },
      "The database cannot be reached.",
    ],
  ])(
    "keeps the dialog open, ledger data and no notification when recording fails (%s)",
    async (_kind, failure, text) => {
      const queryClient = createQueryClient();
      queryClient.setQueryData(["summary"], summary);
      queryClient.setQueryData(["verification"], { status: "ok" });
      commands.listEvents.mockResolvedValue({
        items: [makeEvent(7)],
        total: 7,
        page: 1,
        size: 25,
      });
      commands.previewEvent.mockResolvedValue(preview);
      commands.tradeAmount.mockResolvedValue("20");
      commands.recordEvent.mockRejectedValue(failure);
      renderAppAt("/events", queryClient);
      const user = userEvent.setup();

      await user.click(
        await screen.findByRole("button", { name: "Record event" }, slow),
      );
      const dialog = screen.getByRole("dialog", { name: "Record event" });
      await previewBuy(user);
      const save = within(dialog).getByRole("button", { name: "Save" });
      await waitFor(() => {
        expect(save).toBeEnabled();
      }, slow);
      await user.click(save);
      await user.click(
        screen.getByRole("button", { name: "Save permanently" }),
      );

      expect(
        (await within(dialog).findByRole("alert", undefined, slow)).textContent,
      ).toBe(text);
      expect(dialog).toHaveAttribute("open");
      expect(commands.recordEvent).toHaveBeenCalledOnce();
      expect(toastRegion()).toBeEmptyDOMElement();
      expect(document.querySelector("tr[data-highlight]")).toBeNull();
      for (const queryKey of [["summary"], ["verification"]]) {
        expect(queryClient.getQueryState(queryKey)?.isInvalidated).toBe(false);
      }
    },
  );

  describe("after the browser force-closes the dialog mid-record", () => {
    async function startRecordThenForceClose() {
      let settle: {
        resolve: (event: EventDto) => void;
        reject: (reason: unknown) => void;
      } = { resolve: () => undefined, reject: () => undefined };
      commands.listEvents
        .mockResolvedValueOnce({
          items: [makeEvent(7)],
          total: 7,
          page: 1,
          size: 25,
        })
        .mockResolvedValue({
          items: [makeEvent(8), makeEvent(7)],
          total: 8,
          page: 1,
          size: 25,
        });
      commands.previewEvent.mockResolvedValue(preview);
      commands.tradeAmount.mockResolvedValue("20");
      commands.recordEvent.mockReturnValue(
        new Promise((resolve, reject) => {
          settle = { resolve, reject };
        }),
      );
      const probe = render(<NotificationProbe />, {
        container: document.createElement("div"),
      });
      renderAppAt("/events");
      const user = userEvent.setup();
      await screen.findByRole("link", { name: "#7" }, slow);
      await user.click(
        await screen.findByRole("button", { name: "Record event" }, slow),
      );
      const dialog = await screen.findByRole<HTMLDialogElement>(
        "dialog",
        {
          name: "Record event",
        },
        slow,
      );
      fillBuy(dialog);
      const save = await within(dialog).findByRole(
        "button",
        { name: "Save" },
        slow,
      );
      await waitFor(() => {
        expect(save).toBeEnabled();
      }, slow);
      await user.click(save);
      await user.click(
        await screen.findByRole("button", { name: "Save permanently" }),
      );
      await waitFor(() => {
        expect(commands.recordEvent).toHaveBeenCalledOnce();
      });

      act(() => {
        dialog.close();
      });
      expect(dialog).not.toHaveAttribute("open");

      const notifications = () =>
        JSON.parse(probe.container.textContent) as {
          tone: string;
          title: string;
          description?: string;
        }[];
      return { user, dialog, settle, notifications };
    }

    it("reports a failed record as an error toast", async () => {
      const { settle, notifications } = await startRecordThenForceClose();

      await act(async () => {
        settle.reject({
          kind: "rejected",
          message: "event violates ledger rules",
          reason: "negative_cash",
          seq: 8,
          new_seq: 8,
        });
        await Promise.resolve();
      });

      const title = await within(toastRegion()).findByText(
        "The event could not be recorded.",
      );
      expect(title.closest("[popover]")).toHaveAttribute("data-tone", "error");
      expect(toastRegion()).toHaveTextContent(
        "Not enough cash: the cash balance would go negative.",
      );
      expect(notifications()).toEqual([
        expect.objectContaining({
          tone: "error",
          title: "The event could not be recorded.",
          description: "Not enough cash: the cash balance would go negative.",
        }),
      ]);
      expect(document.querySelector("tr[data-highlight]")).toBeNull();
    });

    it("keeps a reopened dialog open when the earlier record succeeds", async () => {
      const { user, dialog, settle, notifications } =
        await startRecordThenForceClose();
      await user.click(
        await screen.findByRole("button", { name: "Record event" }),
      );
      const asset = await within(dialog).findByLabelText(/^Asset/);
      fireEvent.input(asset, { target: { value: "bbb" } });

      await act(async () => {
        settle.resolve(makeEvent(8));
        await Promise.resolve();
      });

      await waitFor(() => {
        expect(
          screen.getByRole("link", { name: "#8" }).closest("tr"),
        ).toHaveAttribute("data-highlight");
      });
      expect(dialog).toHaveAttribute("open");
      expect(asset).toHaveValue("bbb");
      expect(within(dialog).queryByRole("alert")).toBeNull();
      expect(notifications()).toEqual([
        expect.objectContaining({
          tone: "success",
          title: "Event #8 recorded",
        }),
      ]);
    });
  });

  it("reverses an event and opens the reversal", async () => {
    const reversal = {
      ...makeEvent(9),
      event_type: "REVERSAL",
      reverses_seq: 4,
    };
    commands.getEvent.mockImplementation((seq) =>
      Promise.resolve(seq === 9 ? reversal : makeEvent(seq)),
    );
    commands.previewReversal.mockResolvedValue(preview);
    commands.reverseEvent.mockResolvedValue(reversal);
    const router = renderAppAt("/events/4");
    const user = userEvent.setup();

    await user.click(
      await screen.findByRole("button", { name: "Reverse this event" }, slow),
    );
    await user.type(
      screen.getByLabelText(/^Reason for the reversal/),
      "made-up duplicate",
    );
    await user.click(screen.getByRole("button", { name: "Preview" }));
    const reverse = screen.getByRole("button", { name: "Reverse" });
    await waitFor(() => {
      expect(reverse).toBeEnabled();
    }, slow);
    await user.click(reverse);
    await user.click(
      screen.getByRole("button", { name: "Reverse permanently" }),
    );

    expect(
      await screen.findByRole("heading", { name: "Event #9" }, slow),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/events/9");
    expect(commands.previewReversal).toHaveBeenCalledWith(
      4,
      "made-up duplicate",
    );
    expect(commands.reverseEvent).toHaveBeenCalledExactlyOnceWith(
      4,
      "made-up duplicate",
      "manual",
    );
  });

  it("translates a typed rejection reason", async () => {
    commands.tradeAmount.mockResolvedValue("20");
    commands.previewEvent.mockRejectedValue({
      kind: "rejected",
      message: "event violates ledger rules",
      reason: "insufficient_quantity",
      seq: 5,
      new_seq: 5,
    });
    renderAppAt("/events");
    const user = userEvent.setup();

    await user.click(
      await screen.findByRole("button", { name: "Record event" }, slow),
    );
    await previewBuy(user);

    expect(
      (await screen.findByRole("alert", undefined, slow)).textContent,
    ).toBe("Not enough of the asset to sell or remove.");
    expect(commands.recordEvent).not.toHaveBeenCalled();
  });

  it("shows an outdated schema as an error, not as setup", async () => {
    commands.healthCheck.mockRejectedValue(schemaOutdated);
    commands.getSummary.mockRejectedValue(schemaOutdated);
    commands.listEvents.mockRejectedValue(schemaOutdated);
    commands.saveConnectionSettings.mockRejectedValue(schemaOutdated);
    const router = renderAppAt("/summary");
    const user = userEvent.setup();
    const text =
      "The database schema is out of date. Run ledger-migrate, then try again.";

    expect(await screen.findByRole("alert", undefined, slow)).toHaveTextContent(
      text,
    );
    expect(screen.queryByText("Database not connected")).toBeNull();

    await router.navigate({ to: "/events", search: true });
    expect(await screen.findByRole("alert", undefined, slow)).toHaveTextContent(
      text,
    );
    expect(screen.queryByText("Database not connected")).toBeNull();

    await router.navigate({ to: "/settings" });
    await user.type(
      await screen.findByLabelText("Password", undefined, slow),
      "made-up",
    );
    await user.click(screen.getByRole("button", { name: "Save & connect" }));
    const toasts = screen.getByRole("region", { name: "Notifications" });
    expect(
      await within(toasts).findByText(
        "Connection settings could not be saved.",
      ),
    ).toBeInTheDocument();
    expect(toasts).toHaveTextContent(text);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

const storedConnection = {
  host: "127.0.0.1",
  port: 5432,
  database: "ledger",
  user: "postgres",
  allow_remote: false,
  has_password: false,
};

const secret = "made-up-secret";

function NotificationProbe() {
  const entries = useNotifications();
  return <output>{JSON.stringify(entries)}</output>;
}

async function saveWithSecret() {
  const probe = render(<NotificationProbe />, {
    container: document.createElement("div"),
  });
  renderAppAt("/settings");
  const user = userEvent.setup();
  await user.type(
    await screen.findByLabelText("Password", undefined, slow),
    secret,
  );
  await user.click(screen.getByRole("button", { name: "Save & connect" }));
  return { user, notifications: () => probe.container.textContent };
}

function expectSecretNowhere(notifications: string) {
  expect(document.body.textContent).not.toContain(secret);
  expect(notifications).not.toContain(secret);
}

const toastRegion = () => screen.getByRole("region", { name: "Notifications" });

const failedTitle = "Connection settings could not be saved.";

describe("settings save routing", () => {
  beforeEach(() => {
    commands.getConnectionSettings.mockResolvedValue(storedConnection);
  });

  it("confirms a save with a success toast", async () => {
    commands.saveConnectionSettings.mockResolvedValue({
      status: "connected",
      detail: null,
    });
    const { notifications } = await saveWithSecret();

    const title = await within(toastRegion()).findByText(
      "Connection settings saved.",
    );
    expect(title.closest("[popover]")).toHaveAttribute("data-tone", "success");
    expectSecretNowhere(notifications());
  });

  it.each([
    ["not_configured", "The database connection is not configured."],
    ["db_unavailable", "The database cannot be reached."],
    ["not_found", "The data was not found."],
    ["invalid_query", "The filter is not valid."],
    ["invalid_settings", "The connection settings are not valid."],
    ["tampered", "Ledger verification failed: the hash chain does not match."],
    ["credential", "The password could not be read or stored."],
    ["internal", "An internal error occurred."],
    ["rejected", "The ledger rejected this event."],
    [
      "schema_outdated",
      "The database schema is out of date. Run ledger-migrate, then try again.",
    ],
    ["unknown_kind", "An unknown error occurred."],
  ] satisfies [CommandErrorKind | "unknown_kind", string][])(
    "reports %s as an error toast",
    async (kind, message) => {
      commands.saveConnectionSettings.mockRejectedValue({
        kind,
        message: `failed for ${secret}`,
      });
      const { notifications } = await saveWithSecret();

      const title = await within(toastRegion()).findByText(failedTitle);
      expect(title.closest("[popover]")).toHaveAttribute("data-tone", "error");
      expect(toastRegion()).toHaveTextContent(message);
      expect(screen.queryByRole("alert")).toBeNull();
      expectSecretNowhere(notifications());
    },
  );

  it("reports a plain Error as an unknown error toast", async () => {
    commands.saveConnectionSettings.mockRejectedValue(
      new Error(`connection string with ${secret}`),
    );
    const { notifications } = await saveWithSecret();

    await within(toastRegion()).findByText(failedTitle);
    expect(toastRegion()).toHaveTextContent("An unknown error occurred.");
    expectSecretNowhere(notifications());
  });

  it.each([
    [
      "password required when connection target changes",
      "Password",
      "Enter the password because the connection target changed.",
    ],
    [
      "remote host requires allow_remote",
      "Allow remote server (TLS required)",
      "This host is not a local server.",
    ],
  ])("shows %s inline at its field", async (backendMessage, label, text) => {
    commands.saveConnectionSettings.mockRejectedValue({
      kind: "invalid_settings",
      message: backendMessage,
    });
    const { notifications } = await saveWithSecret();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(text);
    const control = screen.getByLabelText(label);
    expect(control).toHaveAttribute("aria-invalid", "true");
    expect(control.getAttribute("aria-describedby")).toContain(alert.id);
    expect(within(toastRegion()).queryByText(failedTitle)).toBeNull();
    expectSecretNowhere(notifications());
  });

  it("clears an inline error once the field is fixed and saved again", async () => {
    commands.saveConnectionSettings.mockRejectedValueOnce({
      kind: "invalid_settings",
      message: "password required when connection target changes",
    });
    commands.saveConnectionSettings.mockResolvedValueOnce({
      status: "connected",
      detail: null,
    });
    const { user } = await saveWithSecret();
    await screen.findByRole("alert");

    const password = screen.getByLabelText("Password");
    await user.clear(password);
    await user.type(password, "another-made-up-secret");
    await user.click(screen.getByRole("button", { name: "Save & connect" }));

    await within(toastRegion()).findByText("Connection settings saved.");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(password).toHaveAttribute("aria-invalid", "false");
  });
});
