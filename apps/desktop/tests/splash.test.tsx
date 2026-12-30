import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "@/app/router";
import {
  readAutoSkipSplash,
  readSplashStyle,
  requestColdBootSplash,
  writeAutoSkipSplash,
  writeSplashStyle,
} from "@/app/splash/preferences";
import "./dialog";
import { renderAppAt } from "./render";

vi.mock("@/bindings", () => import("./commands"));

const reducedMotionQuery = "(prefers-reduced-motion: reduce)";

function stubMatchMedia(reducedMotion: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: reducedMotion && query === reducedMotionQuery,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

function splashElement() {
  return document.querySelector(".splash-overlay");
}

function advance(milliseconds: number) {
  act(() => {
    vi.advanceTimersByTime(milliseconds);
  });
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason?: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

beforeEach(async () => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  stubMatchMedia(false);
  await i18next.changeLanguage("en");
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

describe("splash preferences", () => {
  it("defaults to toon and false, and persists minimal and auto-skip", () => {
    expect(readSplashStyle()).toBe("toon");
    expect(readAutoSkipSplash()).toBe(false);

    writeSplashStyle("minimal");
    writeAutoSkipSplash(true);
    expect(localStorage.getItem("zenith.splashStyle")).toBe("minimal");
    expect(localStorage.getItem("zenith.autoSkipSplash")).toBe("true");
    expect(readSplashStyle()).toBe("minimal");
    expect(readAutoSkipSplash()).toBe(true);

    writeSplashStyle("toon");
    writeAutoSkipSplash(false);
    expect(localStorage.getItem("zenith.splashStyle")).toBeNull();
    expect(localStorage.getItem("zenith.autoSkipSplash")).toBeNull();
  });

  it("ignores invalid stored values", () => {
    localStorage.setItem("zenith.splashStyle", "sparkly");
    localStorage.setItem("zenith.autoSkipSplash", "yes");

    expect(readSplashStyle()).toBe("toon");
    expect(readAutoSkipSplash()).toBe(false);
  });
});

describe("cold boot splash", () => {
  it("runs once per session with zero visible text, releases inert, and focuses #content", async () => {
    vi.useFakeTimers();
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    });
    requestColdBootSplash();
    const router = renderAppAt("/risk");

    await act(async () => {
      await router.load();
    });

    const overlay = splashElement();
    expect(overlay).not.toBeNull();
    expect(overlay).toHaveAttribute("role", "status");
    expect(overlay).toHaveAttribute("aria-label", "Opening the app");
    expect(overlay?.textContent).toBe("");
    expect(overlay).toHaveClass("style-toon");
    expect(document.querySelector("[inert]")).not.toBeNull();

    advance(616);
    expect(splashElement()).toHaveAttribute("data-phase", "hero");

    advance(220);
    expect(splashElement()).toHaveAttribute("data-phase", "morph");

    advance(110);
    expect(splashElement()).toHaveAttribute("data-dissolving");

    advance(135);
    expect(splashElement()).toBeNull();
    expect(document.querySelector("[inert]")).toBeNull();
    expect(sessionStorage.getItem("zenith_app_entered")).toBe("1");

    act(() => {
      frames.forEach((callback) => {
        callback(performance.now());
      });
    });
    expect(document.getElementById("content")).toHaveFocus();
  });

  it("skips cold boot once zenith_app_entered is already set", async () => {
    sessionStorage.setItem("zenith_app_entered", "1");
    requestColdBootSplash();
    renderAppAt("/risk");

    await screen.findByRole("heading", { level: 1, name: "Risk" });
    expect(splashElement()).toBeNull();
  });

  it("skips cold boot when autoSkipSplash or reduced motion is enabled", async () => {
    writeAutoSkipSplash(true);
    requestColdBootSplash();
    const first = renderAppAt("/risk");
    await screen.findByRole("heading", { level: 1, name: "Risk" });
    expect(splashElement()).toBeNull();
    expect(sessionStorage.getItem("zenith_app_entered")).toBe("1");

    sessionStorage.clear();
    writeAutoSkipSplash(false);
    stubMatchMedia(true);
    requestColdBootSplash();
    await first.navigate({ to: "/verify" });
    expect(splashElement()).toBeNull();
  });

  it("skips immediately on Escape, releases inert, and focuses #content", async () => {
    vi.useFakeTimers();
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    });
    requestColdBootSplash();
    renderAppAt("/risk");

    await act(async () => {
      await Promise.resolve();
    });
    expect(splashElement()).not.toBeNull();
    expect(document.querySelector("[inert]")).not.toBeNull();

    fireEvent.keyDown(document, { key: "Escape" });

    expect(splashElement()).toBeNull();
    expect(document.querySelector("[inert]")).toBeNull();
    expect(sessionStorage.getItem("zenith_app_entered")).toBe("1");
    act(() => {
      frames.forEach((callback) => {
        callback(performance.now());
      });
    });
    expect(document.getElementById("content")).toHaveFocus();
  });
});

describe("splash transitions and hydration gate", () => {
  it("does not run when switching tabs inside the app", async () => {
    const user = userEvent.setup();
    renderAppAt("/risk");
    await screen.findByRole("heading", { level: 1, name: "Risk" });

    await user.click(screen.getByRole("link", { name: "Events" }));

    await screen.findByRole("heading", { level: 1, name: "Events" });
    expect(splashElement()).toBeNull();
  });

  it("holds at the waiting gate while a query has no data or error and releases when data arrives", async () => {
    vi.useFakeTimers();
    const queryClient = createQueryClient();
    const pending = deferred<string>();
    const activeFetch = queryClient.query({
      queryKey: ["slow-splash-gate"],
      queryFn: () => pending.promise,
    });
    requestColdBootSplash();
    renderAppAt("/risk", queryClient);

    await act(async () => {
      await Promise.resolve();
    });
    expect(splashElement()).toHaveAttribute("data-phase", "hero");

    advance(616);
    expect(splashElement()).toHaveAttribute("data-phase", "waiting");

    advance(500);
    expect(splashElement()).toHaveAttribute("data-phase", "waiting");

    await act(async () => {
      pending.resolve("ready");
      await activeFetch;
    });

    advance(100);
    expect(splashElement()).toHaveAttribute("data-phase", "hero");

    advance(220);
    expect(splashElement()).toHaveAttribute("data-phase", "morph");

    advance(250);
    expect(splashElement()).toBeNull();
  });

  it("releases the waiting gate when the pending query settles with an error", async () => {
    vi.useFakeTimers();
    const queryClient = createQueryClient();
    const pending = deferred<string>();
    const activeFetch = queryClient
      .query({
        queryKey: ["failing-splash-gate"],
        queryFn: () => pending.promise,
        retry: false,
      })
      .catch(() => undefined);
    requestColdBootSplash();
    renderAppAt("/risk", queryClient);

    await act(async () => {
      await Promise.resolve();
    });

    advance(616);
    expect(splashElement()).toHaveAttribute("data-phase", "waiting");

    await act(async () => {
      pending.reject(new Error("failed"));
      await activeFetch;
    });

    advance(100);
    expect(splashElement()).toHaveAttribute("data-phase", "hero");
  });

  it("caps waiting at 6000ms even if a query never finishes", async () => {
    vi.useFakeTimers();
    const queryClient = createQueryClient();
    const never = deferred<string>();
    void queryClient.query({
      queryKey: ["hung-splash-gate"],
      queryFn: () => never.promise,
    });
    requestColdBootSplash();
    renderAppAt("/risk", queryClient);

    await act(async () => {
      await Promise.resolve();
    });

    advance(616);
    expect(splashElement()).toHaveAttribute("data-phase", "waiting");

    advance(5300);
    expect(splashElement()).toHaveAttribute("data-phase", "waiting");

    advance(100);
    expect(splashElement()).toHaveAttribute("data-phase", "hero");
  });

  it("plays the splash with minimal style when launching from /landing", async () => {
    writeSplashStyle("minimal");
    renderAppAt("/landing");
    const openSummary = await screen.findByRole("button", {
      name: "Open Overview",
    });

    fireEvent.click(openSummary);

    await waitFor(() => {
      expect(splashElement()).not.toBeNull();
    });
    expect(splashElement()).toHaveClass("style-minimal");
    expect(splashElement()?.textContent).toBe("");

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => {
      expect(splashElement()).toBeNull();
    });
  });

  it("bypasses the splash from /landing when autoSkipSplash is true", async () => {
    writeAutoSkipSplash(true);
    const user = userEvent.setup();
    renderAppAt("/landing");

    await user.click(
      await screen.findByRole("button", { name: "Explore Risk" }),
    );

    await screen.findByRole("heading", { level: 1, name: "Risk" });
    expect(splashElement()).toBeNull();
  });

  it("updates style, auto-skip, and replays the splash from Settings", async () => {
    const user = userEvent.setup();
    renderAppAt("/settings");

    await user.click(await screen.findByRole("radio", { name: "Minimal" }));
    expect(localStorage.getItem("zenith.splashStyle")).toBe("minimal");

    const skipSwitch = screen.getByRole("switch", {
      name: "Skip the entry animation",
    });
    await user.click(skipSwitch);
    expect(skipSwitch).toHaveAttribute("aria-checked", "true");
    expect(localStorage.getItem("zenith.autoSkipSplash")).toBe("true");

    await user.click(
      screen.getByRole("button", { name: "Replay the entry animation" }),
    );
    expect(splashElement()).not.toBeNull();
    expect(splashElement()).toHaveClass("style-minimal");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(splashElement()).toBeNull();
  });

  it("disables the Replay button with a written reason when reduced motion is active", async () => {
    stubMatchMedia(true);
    renderAppAt("/settings");

    const replayButton = await screen.findByRole(
      "button",
      {
        name: "Replay the entry animation",
      },
      { timeout: 10_000 },
    );
    expect(replayButton).toBeDisabled();
    expect(replayButton).toHaveAccessibleDescription();
  });
});
