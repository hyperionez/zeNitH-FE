import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SummaryView } from "@/features/summary/SummaryView";
import type { SummaryDto } from "@/features/summary/types";
import { renderWithRouter } from "./render";

beforeEach(async () => {
  await i18next.changeLanguage("en");
});

const summary: SummaryDto = {
  cash: "100.5",
  capital: "1000",
  realized_pnl: "-12.25",
  positions: [
    {
      asset: "AAA",
      quantity: "1.123456789012345678",
      cost: "50",
      average_cost: "44.5",
    },
    { asset: "BBB", quantity: "0", cost: "0", average_cost: null },
  ],
  event_count: 7,
  head_seq: 7,
  head_chain_hash: "0123456789abcdef".repeat(4),
};

const base = {
  isPending: false,
  error: undefined,
  verifying: false,
  onVerify: vi.fn(),
};

describe("SummaryView", () => {
  it("asks for a connection when there is no data", async () => {
    renderWithRouter(<SummaryView {...base} />);

    expect(
      await screen.findByRole("heading", { name: "Database not connected" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open Settings" })).toHaveAttribute(
      "href",
      "/settings",
    );
  });

  it("shows the empty state for a ledger without events", async () => {
    renderWithRouter(
      <SummaryView
        {...base}
        summary={{ ...summary, event_count: 0, positions: [] }}
      />,
    );

    expect(
      await screen.findByRole("heading", { name: "The ledger is empty" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Open Settings" }),
    ).toBeInTheDocument();
  });

  it("announces a load error", async () => {
    renderWithRouter(
      <SummaryView
        {...base}
        error={{ kind: "db_unavailable", message: "x" }}
      />,
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The database cannot be reached.",
    );
  });

  it("renders KPIs, positions and the integrity line", async () => {
    const onVerify = vi.fn();
    const user = userEvent.setup();
    renderWithRouter(
      <SummaryView
        {...base}
        onVerify={onVerify}
        summary={summary}
        verification={{
          status: "tampered",
          head_seq: 7,
          head_chain_hash: summary.head_chain_hash,
          checked_at: "2026-03-15T12:00:00Z",
          tampered_seq: 5,
          reason: "chain mismatch",
        }}
      />,
    );

    expect(await screen.findByText("−$12.25")).toHaveClass("text-loss");
    const region = screen.getByRole("region", { name: "Positions" });
    const rows = within(region).getAllByRole("row");
    expect(within(rows[1]).getByText("1.12345679")).toBeInTheDocument();
    expect(within(rows[2]).getByText("—")).toBeInTheDocument();
    expect(screen.getByText("#7")).toBeInTheDocument();
    expect(screen.getByText("012345…cdef")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Chain broken at #5");

    await user.click(screen.getByRole("button", { name: "Verify again" }));
    expect(onVerify).toHaveBeenCalledOnce();
  });

  it("shows a failed verification with a retry instead of checking forever", async () => {
    const onVerify = vi.fn();
    const user = userEvent.setup();
    renderWithRouter(
      <SummaryView
        {...base}
        onVerify={onVerify}
        summary={summary}
        verificationError={{ kind: "db_unavailable", message: "x" }}
      />,
    );

    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent(
      "Verification failed. The database cannot be reached.",
    );
    expect(status).not.toHaveTextContent("Checking…");

    await user.click(screen.getByRole("button", { name: "Verify again" }));
    expect(onVerify).toHaveBeenCalledOnce();
  });
});
