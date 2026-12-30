import { fireEvent, render, screen } from "@testing-library/react";
import i18next from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MarketRegimeDto, RegimeSnapshotDto } from "@/features/risk/api";
import { MarketRegimePanel } from "@/features/risk/MarketRegimePanel";
import {
  addUtcDays,
  buildRegimeEpisodes,
  buildRegimeWindow,
  regimeHistoryDays,
} from "@/features/risk/regime";

function makeSnapshot(
  asOfDate: string,
  stateLabel: RegimeSnapshotDto["state_label"],
  stressProb: string,
  stateCount = 2,
): RegimeSnapshotDto {
  return {
    as_of_date: asOfDate,
    asset: "BTC",
    method: stateCount === 3 ? "jump_model_k3" : "jump_model_k2",
    state_count: stateCount,
    state_label: stateLabel,
    stress_prob: stressProb,
    jump_penalty: "10",
  };
}

beforeEach(async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-20T12:00:00Z"));
  await i18next.changeLanguage("en");
});

afterEach(() => {
  vi.useRealTimers();
});

describe("regime logic and MarketRegimePanel", () => {
  it("computes 90 slots, streaks, transitions, staleness, missing slots, and episodes", () => {
    const current = makeSnapshot("2026-12-20", "stress", "0.92");
    const history: RegimeSnapshotDto[] = [
      makeSnapshot("2026-12-15", "calm", "0.10"),
      makeSnapshot("2026-12-16", "calm", "0.18"),
      makeSnapshot("2026-12-18", "stress", "0.75"),
      makeSnapshot("2026-12-19", "stress", "0.88"),
      current,
    ];
    const regime: MarketRegimeDto = {
      generated_at: "2026-12-20T12:00:00Z",
      current,
      history,
    };

    const window = buildRegimeWindow(regime, "2026-12-20");
    expect(window.slots).toHaveLength(regimeHistoryDays);
    expect(window.isStale).toBe(false);
    expect(window.ageDays).toBe(0);
    expect(window.counts.recorded).toBe(5);
    expect(window.counts.missing).toBe(85);
    expect(window.counts.calm).toBe(2);
    expect(window.counts.stress).toBe(3);
    expect(window.currentStreak).toBe(3);
    expect(window.transitions).toBe(1);
    expect(window.showBull).toBe(false);

    const episodes = buildRegimeEpisodes(window.slots);
    expect(episodes[0]).toEqual({
      state: "stress",
      startDay: "2026-12-18",
      endDay: "2026-12-20",
      days: 3,
      peakStressProb: "0.92",
    });
    expect(episodes[1]).toEqual({
      state: "missing",
      startDay: "2026-12-17",
      endDay: "2026-12-17",
      days: 1,
      peakStressProb: null,
    });
    expect(episodes[2]).toEqual({
      state: "calm",
      startDay: "2026-12-15",
      endDay: "2026-12-16",
      days: 2,
      peakStressProb: "0.18",
    });

    const stale = buildRegimeWindow(
      {
        generated_at: "2026-12-20T12:00:00Z",
        current: makeSnapshot("2026-12-17", "bull", "0.25", 3),
        history: [makeSnapshot("2026-12-17", "bull", "0.25", 3)],
      },
      "2026-12-20",
    );
    expect(stale.ageDays).toBe(3);
    expect(stale.isStale).toBe(true);
    expect(stale.showBull).toBe(true);
    expect(addUtcDays("2026-12-20", -1)).toBe("2026-12-19");
  });

  it("renders empty card when regime is null", () => {
    render(<MarketRegimePanel regime={null} />);
    expect(
      screen.getByText(/No BTC market regime snapshot yet/i),
    ).toBeInTheDocument();
  });

  it("renders active regime, stale warning, keyboard strip navigation, and disclosure episodes", () => {
    const current = makeSnapshot("2026-12-17", "stress", "0.91");
    const regime: MarketRegimeDto = {
      generated_at: "2026-12-20T12:00:00Z",
      current,
      history: [makeSnapshot("2026-12-16", "calm", "0.14"), current],
    };

    render(<MarketRegimePanel regime={regime} />);

    expect(screen.getByText("Market regime (BTC)")).toBeInTheDocument();
    expect(screen.getAllByText("91.0%").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/3 days ago/i)).toBeInTheDocument();

    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(90);

    const currentOption = options.find((el) =>
      el.classList.contains("regime-slot-current"),
    );
    expect(currentOption).toBeDefined();
    if (currentOption) {
      fireEvent.focus(currentOption);
    }
    expect(screen.getByText(/Stress probability 91\.0%/i)).toBeInTheDocument();

    if (currentOption) {
      fireEvent.keyDown(currentOption, { key: "ArrowLeft" });
    }
    expect(screen.getByText(/Stress probability 14\.0%/i)).toBeInTheDocument();

    if (currentOption) {
      fireEvent.keyDown(currentOption, { key: "Escape" });
    }
    expect(screen.getByText(/Last 90 days:/i)).toBeInTheDocument();

    expect(
      screen.getByText(/Statistical Jump Model \(2-state\)/i),
    ).toBeInTheDocument();
  });
});
