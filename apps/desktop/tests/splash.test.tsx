import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SplashGate } from "@/app/splash/splash";

const reducedMotionQuery = "(prefers-reduced-motion: reduce)";

type MotionListener = (event: { matches: boolean }) => void;

let motionListeners: MotionListener[] = [];
let runningAnimations: { finished: Promise<unknown> }[] = [];
const animate = vi.fn(() => ({
  cancel: vi.fn(),
  finished: Promise.resolve(),
}));

function preferReducedMotion(reduce: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: reduce && query === reducedMotionQuery,
      media: query,
      addEventListener: (_type: string, listener: MotionListener) => {
        motionListeners.push(listener);
      },
      removeEventListener: vi.fn(),
    })),
  );
}

function renderGate() {
  render(
    <SplashGate>
      <button type="button">Isi aplikasi</button>
    </SplashGate>,
  );
}

function splash() {
  return document.querySelector("[data-splash]");
}

function appIsInert() {
  return screen.getByText("Isi aplikasi").closest("[inert]") !== null;
}

function advance(milliseconds: number) {
  act(() => {
    vi.advanceTimersByTime(milliseconds);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  motionListeners = [];
  runningAnimations = [];
  Object.assign(Element.prototype, {
    animate,
    getAnimations: () => runningAnimations,
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  animate.mockClear();
  Reflect.deleteProperty(Element.prototype, "animate");
  Reflect.deleteProperty(Element.prototype, "getAnimations");
});

describe("launch splash", () => {
  it("covers an inert app, then removes itself after the intro", () => {
    preferReducedMotion(false);
    renderGate();

    expect(splash()).not.toBeNull();
    expect(screen.getByText("zenith")).toBeInTheDocument();
    expect(appIsInert()).toBe(true);
    expect(animate).toHaveBeenCalled();

    advance(4199);
    expect(splash()).not.toBeNull();

    advance(1);
    expect(splash()).toBeNull();
    expect(appIsInert()).toBe(false);
  });

  it("keeps the mark without WebGL and fades out at the end", () => {
    preferReducedMotion(false);
    vi.stubGlobal(
      "Image",
      class extends EventTarget {
        set src(_value: string) {
          this.dispatchEvent(new Event("load"));
        }
      },
    );
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
      DOMRect.fromRect({ x: 100, y: 100, width: 120, height: 120 }),
    );
    const fakeContext2d = new Proxy(
      {},
      {
        get: (_target, property) =>
          property === "createLinearGradient"
            ? () => ({ addColorStop: vi.fn() })
            : vi.fn(),
        set: () => true,
      },
    );
    const getContext = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockImplementation(((contextId: string) =>
        contextId === "2d" ? fakeContext2d : null) as never);
    renderGate();

    advance(1800);
    expect(getContext).toHaveBeenCalledWith("webgl2", expect.anything());
    expect(splash()).not.toHaveAttribute("data-phase");

    advance(2399);
    expect(splash()).not.toBeNull();
    expect(splash()).not.toHaveAttribute("data-phase");

    advance(1);
    expect(splash()).toBeNull();
    expect(appIsInert()).toBe(false);
  });

  it("skips on a key press after the exit fade settles", async () => {
    preferReducedMotion(false);
    renderGate();
    advance(500);
    let settleFade: (value?: unknown) => void = () => undefined;
    runningAnimations = [
      {
        finished: new Promise((resolve) => {
          settleFade = resolve;
        }),
      },
    ];

    fireEvent.keyDown(window, { key: "Escape" });
    expect(splash()).toHaveAttribute("data-exiting");
    expect(appIsInert()).toBe(true);

    await act(async () => {
      settleFade();
      await Promise.resolve();
    });
    expect(splash()).toBeNull();
    expect(appIsInert()).toBe(false);
  });

  it("skips immediately on a click when nothing is animating", () => {
    preferReducedMotion(false);
    renderGate();

    fireEvent.click(window);

    expect(splash()).toBeNull();
    expect(appIsInert()).toBe(false);
  });

  it("shows only the static mark under reduced motion", () => {
    preferReducedMotion(true);
    renderGate();

    expect(splash()).toHaveAttribute("data-motion", "reduced");
    expect(screen.queryByText("zenith")).toBeNull();
    expect(animate).not.toHaveBeenCalled();

    advance(449);
    expect(splash()).not.toBeNull();

    advance(1);
    expect(splash()).toBeNull();
    expect(appIsInert()).toBe(false);
  });

  it("ends early when reduced motion is turned on mid-intro", () => {
    preferReducedMotion(false);
    renderGate();
    advance(800);

    act(() => {
      motionListeners.forEach((listener) => {
        listener({ matches: true });
      });
    });

    expect(splash()).toBeNull();
  });
});
