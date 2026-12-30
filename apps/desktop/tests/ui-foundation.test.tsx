import { StrictMode, useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SegmentedChoice } from "@/components/charts";
import { useSpotlight } from "@/components/useSpotlight";
import css from "@/index.css?raw";

function SpotlightCard() {
  const onPointerMove = useSpotlight();
  return (
    <div
      data-testid="spotlight-card"
      className="zenith-card zenith-card--spotlight"
      onPointerMove={onPointerMove}
    />
  );
}

function stubSpotlightMedia(matches: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({
      matches,
      media: "(prefers-reduced-motion: no-preference) and (pointer: fine)",
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

function relativeLuminance(hex: string) {
  const channels = [1, 3, 5].map((offset) => {
    const channel = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.03928
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(firstHex: string, secondHex: string) {
  const first = relativeLuminance(firstHex);
  const second = relativeLuminance(secondHex);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

beforeEach(() => {
  vi.restoreAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("useSpotlight", () => {
  it("coalesces multiple pointermoves into one animation frame and applies relative offsets of the last pointer", () => {
    stubSpotlightMedia(true);
    const queued: FrameRequestCallback[] = [];
    const requestFrame = vi.fn((callback: FrameRequestCallback) => {
      queued.push(callback);
      return queued.length;
    });
    const cancelFrame = vi.fn();
    vi.stubGlobal("requestAnimationFrame", requestFrame);
    vi.stubGlobal("cancelAnimationFrame", cancelFrame);

    render(<SpotlightCard />);
    const card = screen.getByTestId("spotlight-card");
    vi.spyOn(card, "getBoundingClientRect").mockReturnValue(
      DOMRect.fromRect({ x: 100, y: 50, width: 300, height: 200 }),
    );

    fireEvent.pointerMove(card, {
      clientX: 120,
      clientY: 70,
      pointerType: "mouse",
    });
    fireEvent.pointerMove(card, {
      clientX: 185,
      clientY: 140,
      pointerType: "mouse",
    });

    expect(requestFrame).toHaveBeenCalledTimes(1);
    expect(card.style.getPropertyValue("--mx")).toBe("");

    act(() => {
      queued[0]?.(16);
    });

    expect(card.style.getPropertyValue("--mx")).toBe("85px");
    expect(card.style.getPropertyValue("--my")).toBe("90px");
  });

  it("ignores touch pointers and disabled media queries", () => {
    const requestFrame = vi.fn(() => 1);
    vi.stubGlobal("requestAnimationFrame", requestFrame);
    stubSpotlightMedia(true);

    const { rerender } = render(<SpotlightCard />);
    const card = screen.getByTestId("spotlight-card");

    fireEvent.pointerMove(card, {
      clientX: 140,
      clientY: 90,
      pointerType: "touch",
    });
    expect(requestFrame).not.toHaveBeenCalled();

    stubSpotlightMedia(false);
    rerender(<SpotlightCard />);
    fireEvent.pointerMove(card, {
      clientX: 140,
      clientY: 90,
      pointerType: "mouse",
    });
    expect(requestFrame).not.toHaveBeenCalled();
  });

  it("cancels a pending animation frame on unmount", () => {
    stubSpotlightMedia(true);
    const requestFrame = vi.fn(() => 42);
    const cancelFrame = vi.fn();
    vi.stubGlobal("requestAnimationFrame", requestFrame);
    vi.stubGlobal("cancelAnimationFrame", cancelFrame);

    const { unmount } = render(<SpotlightCard />);
    const card = screen.getByTestId("spotlight-card");
    fireEvent.pointerMove(card, {
      clientX: 120,
      clientY: 80,
      pointerType: "mouse",
    });

    unmount();

    expect(cancelFrame).toHaveBeenCalledWith(42);
  });

  it("keeps working after React StrictMode double mount", () => {
    stubSpotlightMedia(true);
    const queued: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      queued.push(callback);
      return queued.length;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());

    render(
      <StrictMode>
        <SpotlightCard />
      </StrictMode>,
    );
    const card = screen.getByTestId("spotlight-card");
    vi.spyOn(card, "getBoundingClientRect").mockReturnValue(
      DOMRect.fromRect({ x: 10, y: 20, width: 200, height: 100 }),
    );

    fireEvent.pointerMove(card, {
      clientX: 55,
      clientY: 60,
      pointerType: "mouse",
    });
    act(() => {
      queued.at(-1)?.(16);
    });

    expect(card.style.getPropertyValue("--mx")).toBe("45px");
    expect(card.style.getPropertyValue("--my")).toBe("40px");
  });
});

describe("SegmentedChoice", () => {
  function PeriodPicker() {
    const [selected, setSelected] = useState("day");
    return (
      <SegmentedChoice
        legend="Time period"
        value={selected}
        onChange={setSelected}
        options={[
          { value: "day", label: "24H" },
          { value: "week", label: "7D" },
          { value: "month", label: "30D" },
          { value: "quarter", label: "90D" },
          { value: "ytd", label: "YTD" },
          { value: "year", label: "1Y" },
          { value: "all", label: "All" },
        ]}
      />
    );
  }

  it("supports radio semantics, arrow keys, onChange, legend, and seven options inside .seg-control", async () => {
    const user = userEvent.setup();
    render(<PeriodPicker />);

    const group = screen.getByRole("group", { name: "Time period" });
    expect(group.querySelector(".seg-control")).not.toBeNull();
    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(7);
    expect(screen.getByRole("radio", { name: "24H" })).toBeChecked();

    await user.click(screen.getByRole("radio", { name: "30D" }));
    expect(screen.getByRole("radio", { name: "30D" })).toBeChecked();

    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("radio", { name: "90D" })).toBeChecked();

    await user.keyboard("{ArrowLeft}");
    expect(screen.getByRole("radio", { name: "30D" })).toBeChecked();
  });
});

describe("foundation CSS contracts and contrast", () => {
  it("preserves natural masonry Tab order without grid-auto-flow dense and allows overriding --masonry-cols", () => {
    const masonryGridBlock = /\.masonry-grid \{([\s\S]*?)\n {2}\}/.exec(css);
    expect(masonryGridBlock).not.toBeNull();
    expect(masonryGridBlock?.[1]).toContain(
      "repeat(var(--masonry-cols, 1), minmax(0, 1fr))",
    );
    expect(masonryGridBlock?.[1]).not.toContain("dense");
    expect(css).not.toContain("grid-auto-flow: dense");
    expect(css).toContain("columns: var(--masonry-cols);");
  });

  it("uses anchor positioning with @supports fallback and forced-colors for .seg-control", () => {
    expect(css).toContain("anchor-scope: --seg-active;");
    expect(css).toContain("position-anchor: --seg-active;");
    expect(css).toContain("inset-inline-start: anchor(self-start);");
    expect(css).toContain("inset-inline-end: anchor(self-end);");
    expect(css).toContain("@supports not (position-anchor: --seg-active)");
    expect(css).toContain("border: 2px solid CanvasText;");
  });

  it("meets WCAG AA contrast for core text and accent tokens in both light and dark themes", () => {
    expect(contrastRatio("#030504", "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#030504", "#f4f7f6")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#525d5a", "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#525d5a", "#f4f7f6")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#02766e", "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#02766e", "#f4f7f6")).toBeGreaterThanOrEqual(4.5);

    expect(contrastRatio("#f4f7f6", "#111315")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#f4f7f6", "#030504")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#8a9491", "#111315")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#8a9491", "#030504")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#01e6d7", "#111315")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#01e6d7", "#030504")).toBeGreaterThanOrEqual(4.5);
  });
});
