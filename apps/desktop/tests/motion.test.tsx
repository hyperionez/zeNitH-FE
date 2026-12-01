import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chartEntryDuration, useChartEntryMotion } from "@/lib/motion";

function preferReducedMotion(reduce: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: !reduce,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}

describe("useChartEntryMotion", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("animates only during the entry window so polled data does not replay it", () => {
    vi.useFakeTimers();
    preferReducedMotion(false);
    const { result } = renderHook(() => useChartEntryMotion());
    expect(result.current).toBe(true);
    act(() => {
      vi.advanceTimersByTime(chartEntryDuration);
    });
    expect(result.current).toBe(false);
  });

  it("never animates when reduced motion is preferred", () => {
    preferReducedMotion(true);
    const { result } = renderHook(() => useChartEntryMotion());
    expect(result.current).toBe(false);
  });
});
