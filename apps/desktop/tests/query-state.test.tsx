import { useState } from "react";
import { act, fireEvent, screen } from "@testing-library/react";
import i18next from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "@/app/router";
import { QueryState, settingsLinkDelay } from "@/components/StateCards";
import { renderWithRouter } from "./render";

beforeEach(async () => {
  await i18next.changeLanguage("id");
});

afterEach(() => {
  vi.useRealTimers();
});

const dbUnavailable = { kind: "db_unavailable", message: "x" };

function renderState(props: {
  data?: string;
  isPending?: boolean;
  error?: unknown;
  failureReason?: unknown;
  failureCount?: number;
}) {
  return renderWithRouter(
    <QueryState
      data={props.data}
      isPending={props.isPending ?? false}
      error={props.error}
      failureReason={props.failureReason}
      failureCount={props.failureCount}
      skeleton={<span data-testid="skeleton" />}
    >
      {(data) => <p>{data}</p>}
    </QueryState>,
  );
}

describe("QueryState", () => {
  it("shows the skeleton in a busy region with a hidden loading status", async () => {
    renderState({ isPending: true });

    const skeleton = await screen.findByTestId("skeleton");
    expect(skeleton.closest("[aria-busy]")).toHaveAttribute(
      "aria-busy",
      "true",
    );
    expect(screen.getByRole("status")).toHaveTextContent("Memuat…");
    expect(screen.getByRole("status")).toHaveClass("sr-only");
  });

  it("calls an unreachable connection not connected yet, without alarm", async () => {
    renderState({ isPending: true, failureReason: dbUnavailable });

    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent(
      "Belum terkoneksi. Mencoba menghubungkan lagi…",
    );
    expect(status).not.toHaveClass("sr-only");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByTestId("skeleton")).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/database/i);
  });

  it("keeps data through a single failed refetch", async () => {
    renderState({
      data: "loaded",
      failureReason: dbUnavailable,
      failureCount: 1,
    });

    expect(await screen.findByText("loaded")).toBeInTheDocument();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("swaps data for the reconnect line after two failed refetches", async () => {
    renderState({
      data: "loaded",
      failureReason: dbUnavailable,
      failureCount: 2,
    });

    expect(
      await screen.findByText("Belum terkoneksi. Mencoba menghubungkan lagi…"),
    ).toBeInTheDocument();
    expect(screen.queryByText("loaded")).toBeNull();
  });

  it("offers the connection settings only after 30 seconds", async () => {
    vi.useFakeTimers();
    renderState({ isPending: true, failureReason: dbUnavailable });
    const link = () =>
      screen.queryByRole("link", { name: "Buka pengaturan koneksi" });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByRole("status")).toHaveTextContent("Belum terkoneksi");
    expect(link()).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(settingsLinkDelay - 1);
    });
    expect(link()).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(link()).toHaveAttribute("href", "/settings");
  });

  it("keeps the setup card for an unconfigured connection", async () => {
    renderState({ error: { kind: "not_configured", message: "x" } });

    expect(
      await screen.findByRole("heading", { name: "Database belum terhubung" }),
    ).toBeInTheDocument();
  });

  it("keeps the error card for other errors", async () => {
    renderState({ error: { kind: "internal", message: "x" } });

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Gagal memuat data",
    );
  });
});

describe("createQueryClient", () => {
  const queries = () => createQueryClient().getDefaultOptions().queries;

  it("retries only an unreachable connection", () => {
    const retry = queries()?.retry as (
      count: number,
      error: unknown,
    ) => boolean;

    expect(retry(0, dbUnavailable)).toBe(true);
    expect(retry(500, dbUnavailable)).toBe(true);
    expect(retry(0, { kind: "not_configured", message: "x" })).toBe(false);
    expect(retry(0, { kind: "internal", message: "x" })).toBe(false);
    expect(retry(0, new Error("x"))).toBe(false);
  });

  it("backs off from one second to at most ten", () => {
    const delay = queries()?.retryDelay as (attempt: number) => number;

    expect([0, 1, 2, 3, 4, 10].map(delay)).toEqual([
      1000, 2000, 4000, 8000, 10_000, 10_000,
    ]);
  });
});

interface HarnessState {
  data?: string;
  isPending: boolean;
  failureReason?: unknown;
  failureCount: number;
}

const harnessStates = {
  pending: { isPending: true, failureCount: 0 },
  lost: { isPending: true, failureReason: dbUnavailable, failureCount: 1 },
  loaded: { data: "loaded", isPending: false, failureCount: 0 },
  lostAgain: {
    data: "loaded",
    isPending: false,
    failureReason: dbUnavailable,
    failureCount: 2,
  },
} satisfies Record<string, HarnessState>;

function Harness({ initial }: { initial: keyof typeof harnessStates }) {
  const [current, setCurrent] = useState<HarnessState>(harnessStates[initial]);
  return (
    <>
      {Object.entries(harnessStates).map(([name, next]) => (
        <button
          key={name}
          type="button"
          onClick={() => {
            setCurrent(next);
          }}
        >
          {`to-${name}`}
        </button>
      ))}
      <QueryState
        data={current.data}
        isPending={current.isPending}
        error={null}
        failureReason={current.failureReason}
        failureCount={current.failureCount}
        skeleton={<span data-testid="skeleton" />}
      >
        {(data) => <p>{data}</p>}
      </QueryState>
    </>
  );
}

async function advance(milliseconds: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(milliseconds);
  });
}

const settingsLink = () =>
  screen.queryByRole("link", { name: "Buka pengaturan koneksi" });

describe("QueryState episodes", () => {
  it("restarts the 30 second wait after a recovery", async () => {
    vi.useFakeTimers();
    renderWithRouter(<Harness initial="lost" />);
    await advance(0);

    await advance(settingsLinkDelay - 1_000);
    expect(settingsLink()).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "to-loaded" }));
    expect(screen.getByText("loaded")).toBeInTheDocument();
    expect(screen.queryByText(/Belum terkoneksi/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "to-lostAgain" }));
    await advance(settingsLinkDelay - 1_000);
    expect(settingsLink()).toBeNull();

    await advance(1_000);
    expect(settingsLink()).toHaveAttribute("href", "/settings");

    fireEvent.click(screen.getByRole("button", { name: "to-loaded" }));
    expect(settingsLink()).toBeNull();
    expect(screen.getByText("loaded")).toBeInTheDocument();
  });

  it("drops the busy region once data arrives", async () => {
    renderWithRouter(<Harness initial="pending" />);
    const skeleton = await screen.findByTestId("skeleton");
    expect(skeleton.closest("[aria-busy]")).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "to-loaded" }));

    expect(screen.getByText("loaded")).toBeInTheDocument();
    expect(document.querySelector("[aria-busy]")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("keeps data for repeated failures that are not about the connection", async () => {
    renderState({
      data: "loaded",
      failureReason: { kind: "internal", message: "x" },
      failureCount: 5,
    });

    expect(await screen.findByText("loaded")).toBeInTheDocument();
    expect(document.querySelector("[aria-busy]")).toBeNull();
  });
});

describe("createQueryClient with a real fetcher", () => {
  it("keeps retrying an unreachable connection and stops other errors at once", async () => {
    vi.useFakeTimers();
    const client = createQueryClient();
    const brokenError = Object.assign(new Error("x"), { kind: "internal" });
    const unreachable = vi.fn(() =>
      Promise.reject(Object.assign(new Error("x"), dbUnavailable)),
    );
    const broken = vi.fn(() => Promise.reject(brokenError));

    void client
      .query({ queryKey: ["unreachable"], queryFn: unreachable })
      .catch(() => undefined);
    const brokenResult = client
      .query({ queryKey: ["broken"], queryFn: broken })
      .catch((error: unknown) => error);

    await vi.advanceTimersByTimeAsync(40_000);

    expect(unreachable.mock.calls.length).toBeGreaterThan(3);
    expect(broken).toHaveBeenCalledOnce();
    expect(await brokenResult).toBe(brokenError);
    const delay = client.getDefaultOptions().queries?.retryDelay as (
      attempt: number,
      error: unknown,
    ) => number;
    expect(delay(50, dbUnavailable)).toBe(10_000);
    client.clear();
  });
});
