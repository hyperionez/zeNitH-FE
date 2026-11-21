import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { healthQueryOptions } from "@/app/api";
import { createQueryClient } from "@/app/router";
import type { EventDto } from "@/features/events/types";
import type { SummaryDto } from "@/features/summary/types";
import { commands } from "./commands";
import { renderAppAt } from "./render";

vi.mock("@/bindings", () => import("./commands"));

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
    const router = renderAppAt("/summary");
    const user = userEvent.setup();

    expect(await screen.findByText("−$12.25")).toBeInTheDocument();
    expect(await screen.findByText("Verified")).toBeInTheDocument();
    expect(screen.getByText("#7")).toBeInTheDocument();
    expect(commands.verifyLedger).toHaveBeenCalledOnce();

    await router.navigate({ to: "/risk" });
    await router.navigate({ to: "/summary" });
    expect(await screen.findByText("Verified")).toBeInTheDocument();
    expect(commands.verifyLedger).toHaveBeenCalledOnce();

    await user.click(screen.getByRole("button", { name: "Verify again" }));
    await waitFor(() => {
      expect(commands.verifyLedger).toHaveBeenCalledTimes(2);
    });
  });

  it("shows the setup card for an unconfigured connection", async () => {
    renderAppAt("/summary");

    expect(
      await screen.findByRole("heading", { name: "Database not connected" }),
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

    expect(await screen.findByRole("link", { name: "#60" })).toBeVisible();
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
    });
    expect(screen.getByRole("link", { name: "#60" })).toBeVisible();
    expect(screen.queryByText("Loading…")).toBeNull();

    resolveSecond({ items: [makeEvent(35)], total: 60, page: 2, size: 25 });
    expect(await screen.findByRole("link", { name: "#35" })).toBeVisible();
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
      await screen.findByRole("heading", { name: "Event #42" }),
    ).toBeInTheDocument();
    expect(commands.getEvent).toHaveBeenCalledWith(42);
  });

  it("shows the not-found card for a missing event", async () => {
    commands.getEvent.mockRejectedValue({ kind: "not_found", message: "x" });
    renderAppAt("/events/41");

    expect(
      await screen.findByRole("heading", { name: "Page not found" }),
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

    expect(
      await screen.findByRole("link", { name: "Database: Not configured" }),
    ).toBeInTheDocument();

    commands.healthCheck.mockResolvedValue({
      status: "connected",
      detail: null,
    });
    commands.saveConnectionSettings.mockResolvedValue({
      status: "connected",
      detail: "made-up detail",
    });
    await user.type(screen.getByLabelText("Password"), "made-up-secret");
    await user.click(screen.getByRole("button", { name: "Save & connect" }));

    const form = screen.getByRole("form", { name: "Database connection" });
    expect(await within(form).findByRole("status")).toHaveTextContent(
      "Connection status: Connected",
    );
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
    expect(
      await screen.findByRole("link", { name: "Database: Connected" }),
    ).toBeInTheDocument();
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

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The saved connection settings could not be loaded. The form shows the defaults.",
    );
    const host = screen.getByRole("textbox", { name: /Host/ });
    expect(host).toHaveValue("127.0.0.1");
    expect(host).toBeEnabled();
  });
});

describe("database badge", () => {
  it("reflects the health check", async () => {
    commands.healthCheck.mockResolvedValue({
      status: "unreachable",
      detail: null,
    });
    renderAppAt("/risk");

    expect(
      await screen.findByRole("link", { name: "Database: Unreachable" }),
    ).toHaveAttribute("href", "/settings");
  });

  it("polls only while not connected", () => {
    const interval = healthQueryOptions.refetchInterval as (query: {
      state: { data?: { status: string } };
    }) => number | false;

    expect(interval({ state: { data: { status: "connected" } } })).toBe(false);
    expect(interval({ state: { data: { status: "unreachable" } } })).toBe(
      30_000,
    );
    expect(interval({ state: {} })).toBe(30_000);
  });
});
