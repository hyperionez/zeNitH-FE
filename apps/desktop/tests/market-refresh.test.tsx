import type { ReactNode } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "@/app/router";
import type { MarketRefreshDto } from "@/features/summary/types";
import {
  currentRefreshSlot,
  nextRefreshAt,
  resetMarketRefreshState,
  useMarketRefresh,
} from "@/features/summary/useMarketRefresh";
import { commands } from "./commands";
import { emptyRefresh } from "./market-fixtures";

vi.mock("@/bindings", () => import("./commands"));

const minute = 60_000;
const hour = 60 * minute;

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });
  document.dispatchEvent(new Event("visibilitychange"));
}

function renderRefresh(enabled = true) {
  const queryClient = createQueryClient();
  return renderHook(() => useMarketRefresh(enabled), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });
}

async function advance(ms: number) {
  await act(() => vi.advanceTimersByTimeAsync(ms));
}

beforeEach(() => {
  vi.resetAllMocks();
  resetMarketRefreshState();
  commands.refreshMarket.mockResolvedValue(emptyRefresh);
  vi.useFakeTimers({ now: Date.parse("2026-11-26T10:30:00Z") });
  setVisibility("visible");
});

afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(document, "visibilityState");
});

describe("refresh slots", () => {
  it("names the hh:02 slot a moment belongs to and the one after it", () => {
    expect(currentRefreshSlot(Date.parse("2026-11-26T10:30:00Z"))).toBe(
      Date.parse("2026-11-26T10:02:00Z"),
    );
    expect(currentRefreshSlot(Date.parse("2026-11-26T10:01:59Z"))).toBe(
      Date.parse("2026-11-26T09:02:00Z"),
    );
    expect(currentRefreshSlot(Date.parse("2026-11-26T10:02:00Z"))).toBe(
      Date.parse("2026-11-26T10:02:00Z"),
    );
    expect(nextRefreshAt(Date.parse("2026-11-26T10:30:00Z"))).toBe(
      Date.parse("2026-11-26T11:02:00Z"),
    );
    expect(nextRefreshAt(Date.parse("2026-11-26T10:01:00Z"))).toBe(
      Date.parse("2026-11-26T10:02:00Z"),
    );
    expect(nextRefreshAt(Date.parse("2026-11-26T10:02:00Z"))).toBe(
      Date.parse("2026-11-26T11:02:00Z"),
    );
  });
});

describe("background market refresh", () => {
  it("refreshes on mount only while the current slot is stale", async () => {
    const first = renderRefresh();
    await advance(0);
    expect(commands.refreshMarket).toHaveBeenCalledTimes(1);
    expect(first.result.current.report).toEqual(emptyRefresh);

    first.unmount();
    await advance(10 * minute);
    const second = renderRefresh();
    await advance(0);
    expect(commands.refreshMarket).toHaveBeenCalledTimes(1);
    expect(second.result.current.report).toEqual(emptyRefresh);

    await advance(22 * minute - 1);
    expect(commands.refreshMarket).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(commands.refreshMarket).toHaveBeenCalledTimes(2);
  });

  it("does nothing while disabled", async () => {
    renderRefresh(false);
    await advance(3 * hour);
    expect(commands.refreshMarket).not.toHaveBeenCalled();
  });

  it("ignores a timer that fires before its slot", async () => {
    renderRefresh();
    await advance(0);
    vi.setSystemTime(Date.now() - 10);

    await advance(32 * minute);
    expect(Date.now()).toBe(Date.parse("2026-11-26T11:01:59.990Z"));
    expect(commands.refreshMarket).toHaveBeenCalledTimes(1);

    await advance(10);
    expect(commands.refreshMarket).toHaveBeenCalledTimes(2);
  });

  it("keeps the schedule after a rejected refresh and retries a failed slot on remount", async () => {
    commands.refreshMarket.mockRejectedValueOnce({ kind: "price_source" });
    const first = renderRefresh();
    await advance(0);
    expect(commands.refreshMarket).toHaveBeenCalledTimes(1);
    expect(first.result.current.report).toBeUndefined();

    first.unmount();
    const second = renderRefresh();
    await advance(0);
    expect(commands.refreshMarket).toHaveBeenCalledTimes(2);
    expect(second.result.current.report).toEqual(emptyRefresh);

    commands.refreshMarket.mockRejectedValueOnce({ kind: "price_source" });
    await advance(32 * minute);
    expect(commands.refreshMarket).toHaveBeenCalledTimes(3);
    await advance(hour);
    expect(commands.refreshMarket).toHaveBeenCalledTimes(4);
  });

  it("pauses while hidden and catches up once when shown again", async () => {
    renderRefresh();
    await advance(0);
    act(() => {
      setVisibility("hidden");
    });
    await advance(2 * hour);
    expect(commands.refreshMarket).toHaveBeenCalledTimes(1);

    act(() => {
      setVisibility("visible");
      setVisibility("hidden");
      setVisibility("visible");
    });
    await advance(0);
    expect(commands.refreshMarket).toHaveBeenCalledTimes(2);

    act(() => {
      setVisibility("hidden");
      setVisibility("visible");
    });
    await advance(0);
    expect(commands.refreshMarket).toHaveBeenCalledTimes(2);
  });

  it("waits for the next slot when shown again before it", async () => {
    renderRefresh();
    await advance(0);
    act(() => {
      setVisibility("hidden");
    });
    await advance(10 * minute);
    act(() => {
      setVisibility("visible");
    });
    await advance(0);
    expect(commands.refreshMarket).toHaveBeenCalledTimes(1);

    await advance(22 * minute);
    expect(commands.refreshMarket).toHaveBeenCalledTimes(2);
  });

  it("never runs two refreshes at once and runs a queued request afterwards", async () => {
    let finish: (report: MarketRefreshDto) => void = () => undefined;
    commands.refreshMarket.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const view = renderRefresh();
    await advance(0);

    act(() => {
      view.result.current.requestRefresh();
      view.result.current.requestRefresh();
    });
    await advance(0);
    expect(commands.refreshMarket).toHaveBeenCalledTimes(1);

    await act(async () => {
      finish(emptyRefresh);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(commands.refreshMarket).toHaveBeenCalledTimes(2);
  });

  it("does not start the same slot again while a remounted page waits for it", async () => {
    let finish: (report: MarketRefreshDto) => void = () => undefined;
    commands.refreshMarket.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const first = renderRefresh();
    await advance(0);
    first.unmount();
    const second = renderRefresh();
    await advance(0);
    expect(commands.refreshMarket).toHaveBeenCalledTimes(1);

    await act(async () => {
      finish(emptyRefresh);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(second.result.current.report).toEqual(emptyRefresh);
    expect(commands.refreshMarket).toHaveBeenCalledTimes(1);
  });
});
