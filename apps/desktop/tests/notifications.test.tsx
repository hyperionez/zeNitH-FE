import { useState } from "react";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  announce,
  clearAll,
  dismissToast,
  markAllRead,
  notify,
  releasePendingToasts,
  useNotifications,
  useUnreadCount,
} from "@/app/notifications";
import { NotificationPanel } from "@/components/NotificationPanel";
import { Toaster } from "@/components/Toaster";
import "./dialog";

beforeEach(async () => {
  await i18next.changeLanguage("en");
});

afterEach(() => {
  clearAll();
  Reflect.deleteProperty(document, "ariaNotify");
});

function StoreProbe() {
  const entries = useNotifications();
  const unread = useUnreadCount();
  return (
    <p data-testid="probe">
      {unread}|{entries.map((entry) => entry.title).join(",")}
    </p>
  );
}

function StateProbe() {
  const entries = useNotifications();
  return (
    <p data-testid="state">
      {entries
        .map(
          (entry) =>
            `${entry.title}:${entry.toast}:${entry.read ? "read" : "unread"}`,
        )
        .join(",")}
    </p>
  );
}

const probe = () => screen.getByTestId("probe").textContent;
const state = () => screen.getByTestId("state").textContent;
const toastRegion = () => screen.getByRole("region", { name: "Notifications" });
const politeRegion = () => document.getElementById("announcer-polite");
const assertiveRegion = () => document.getElementById("announcer-assertive");
const neverModal = () => false;

describe("notifications store", () => {
  it("keeps the 50 newest entries, newest first, and counts unread", () => {
    render(<StoreProbe />);

    act(() => {
      for (let index = 1; index <= 52; index += 1) {
        notify({ tone: "info", title: `n${String(index)}` });
      }
    });

    const [unread, titles] = probe().split("|");
    expect(unread).toBe("50");
    const list = titles.split(",");
    expect(list).toHaveLength(50);
    expect(list[0]).toBe("n52");
    expect(list.at(-1)).toBe("n3");

    act(() => {
      markAllRead();
    });
    expect(probe().startsWith("0|")).toBe(true);
  });

  it("clears everything and restores it on undo", () => {
    render(<StoreProbe />);
    act(() => {
      notify({ tone: "info", title: "first" });
      notify({ tone: "error", title: "second" });
    });

    let undo: () => void = () => undefined;
    act(() => {
      undo = clearAll();
    });
    expect(probe()).toBe("0|");

    act(() => {
      undo();
    });
    expect(probe()).toBe("2|second,first");
  });

  it("releases pending toasts oldest first and only once", () => {
    notify({ tone: "info", title: "a" });
    notify({ tone: "info", title: "b" });

    expect(releasePendingToasts().map((entry) => entry.title)).toEqual([
      "a",
      "b",
    ]);
    expect(releasePendingToasts()).toEqual([]);
  });

  it("restores shown toasts as dismissed, keeps pending ones and read state", () => {
    render(<StateProbe />);
    act(() => {
      notify({ tone: "info", title: "seen" });
      releasePendingToasts();
      markAllRead();
      notify({ tone: "info", title: "waiting" });
    });
    expect(state()).toBe("waiting:pending:unread,seen:shown:read");

    let undo: () => void = () => undefined;
    act(() => {
      undo = clearAll();
      notify({ tone: "success", title: "later" });
    });
    act(() => {
      undo();
    });

    expect(state()).toBe(
      "later:pending:unread,waiting:pending:unread,seen:dismissed:read",
    );

    act(() => {
      undo();
    });
    expect(state()).toBe(
      "later:pending:unread,waiting:pending:unread,seen:dismissed:read",
    );
  });

  it("keeps the 50 cap on undo and drops evicted pending toasts quietly", () => {
    render(
      <>
        <StoreProbe />
        <Toaster isModalOpen={() => true} />
      </>,
    );
    let undo: () => void = () => undefined;
    act(() => {
      notify({ tone: "info", title: "old-pending" });
      undo = clearAll();
      for (let index = 1; index <= 50; index += 1) {
        notify({ tone: "info", title: `new${String(index)}` });
      }
    });

    expect(() => {
      act(() => {
        undo();
      });
    }).not.toThrow();

    const titles = probe().split("|")[1].split(",");
    expect(titles).toHaveLength(50);
    expect(titles).not.toContain("old-pending");
    expect(within(toastRegion()).queryByText("old-pending")).toBeNull();
  });
});

describe("Toaster", () => {
  it("shows a persistent error toast without moving focus and closes it", async () => {
    const user = userEvent.setup();
    render(
      <>
        <button type="button">Elsewhere</button>
        <Toaster isModalOpen={neverModal} />
      </>,
    );
    const region = toastRegion();
    const elsewhere = screen.getByRole("button", { name: "Elsewhere" });
    elsewhere.focus();

    act(() => {
      notify({
        tone: "error",
        title: "Save failed",
        description: "The server refused.",
      });
    });

    const toast = within(region).getByText("Save failed").closest("[popover]");
    expect(toast).toHaveAttribute("popover", "manual");
    expect(toast).toHaveAttribute("data-tone", "error");
    expect(toast).toHaveAttribute("data-popover-open");
    expect(elsewhere).toHaveFocus();
    await waitFor(() => {
      expect(assertiveRegion()).toHaveTextContent(
        "Save failed. The server refused.",
      );
    });

    await user.click(
      within(region).getByRole("button", { name: "Close notification" }),
    );

    await waitFor(() => {
      expect(within(region).queryByText("Save failed")).toBeNull();
    });
  });

  it("moves focus to the next toast, then back to where it came from", async () => {
    const user = userEvent.setup();
    render(
      <>
        <button type="button">Origin</button>
        <Toaster isModalOpen={neverModal} />
      </>,
    );
    act(() => {
      notify({ tone: "info", title: "one" });
      notify({ tone: "success", title: "two" });
    });
    const origin = screen.getByRole("button", { name: "Origin" });
    const [first, second] = screen.getAllByRole("button", {
      name: "Close notification",
    });
    origin.focus();
    await user.tab();
    expect(first).toHaveFocus();

    await user.keyboard("{Enter}");
    expect(second).toHaveFocus();
    await waitFor(() => {
      expect(screen.queryByText("one")).toBeNull();
    });

    await user.keyboard("{Enter}");
    expect(origin).toHaveFocus();
  });

  it("moves focus on when a focused toast is dismissed from the store", async () => {
    const user = userEvent.setup();
    render(
      <>
        <button type="button">Origin</button>
        <Toaster isModalOpen={neverModal} />
      </>,
    );
    let firstId = "";
    act(() => {
      firstId = notify({ tone: "info", title: "one" });
      notify({ tone: "info", title: "two" });
    });
    const [first, second] = screen.getAllByRole("button", {
      name: "Close notification",
    });
    screen.getByRole("button", { name: "Origin" }).focus();
    await user.tab();
    expect(first).toHaveFocus();

    act(() => {
      dismissToast(firstId);
    });

    expect(second).toHaveFocus();
  });

  it("falls back to the main heading when the origin is gone", async () => {
    const user = userEvent.setup();
    function Page() {
      const [originShown, setOriginShown] = useState(true);
      return (
        <>
          <h1 id="content" tabIndex={-1}>
            Page
          </h1>
          {originShown ? (
            <button
              type="button"
              onBlur={() => {
                setOriginShown(false);
              }}
            >
              Origin
            </button>
          ) : null}
          <Toaster isModalOpen={neverModal} />
        </>
      );
    }
    render(<Page />);
    act(() => {
      notify({ tone: "info", title: "only" });
    });
    screen.getByRole("button", { name: "Origin" }).focus();
    await user.tab();
    expect(screen.queryByRole("button", { name: "Origin" })).toBeNull();

    await user.keyboard("{Enter}");

    expect(screen.getByRole("heading", { name: "Page" })).toHaveFocus();
  });

  it("shows at most the four newest toasts and keeps the rest in history", async () => {
    const user = userEvent.setup();
    render(
      <>
        <button type="button">Elsewhere</button>
        <StoreProbe />
        <Toaster isModalOpen={neverModal} />
      </>,
    );
    const elsewhere = screen.getByRole("button", { name: "Elsewhere" });
    elsewhere.focus();

    act(() => {
      for (let index = 1; index <= 6; index += 1) {
        notify({ tone: "info", title: `t${String(index)}` });
      }
    });

    const shown = () =>
      within(toastRegion())
        .queryAllByText(/^t\d$/)
        .map((node) => node.textContent);
    expect(shown()).toEqual(["t3", "t4", "t5", "t6"]);
    expect(probe()).toBe("6|t6,t5,t4,t3,t2,t1");
    expect(elsewhere).toHaveFocus();

    await user.tab();
    const [oldest, next] = screen.getAllByRole("button", {
      name: "Close notification",
    });
    expect(oldest).toHaveFocus();

    act(() => {
      notify({ tone: "info", title: "t7" });
    });

    expect(shown()).toEqual(["t4", "t5", "t6", "t7"]);
    expect(next).toHaveFocus();
  });

  it("holds new toasts while a modal dialog is open and shows them after it closes", async () => {
    let modalOpen = true;
    render(<Toaster isModalOpen={() => modalOpen} />);

    act(() => {
      notify({ tone: "info", title: "Deferred" });
    });
    expect(within(toastRegion()).queryByText("Deferred")).toBeNull();

    modalOpen = false;
    act(() => {
      document.body.dispatchEvent(new Event("close"));
    });

    expect(
      await within(toastRegion()).findByText("Deferred"),
    ).toBeInTheDocument();
  });

  it("defers behind the real notification panel with the default check", async () => {
    const user = userEvent.setup();
    render(
      <>
        <NotificationPanel />
        <Toaster />
      </>,
    );
    await user.click(screen.getByRole("button", { name: "Notifications" }));
    const panel = screen.getByRole("dialog", { name: "Notifications" });

    act(() => {
      notify({ tone: "success", title: "Saved meanwhile" });
    });
    expect(within(toastRegion()).queryByText("Saved meanwhile")).toBeNull();
    expect(within(panel).getByText("Saved meanwhile")).toBeInTheDocument();

    await user.click(
      within(panel).getByRole("button", { name: "Close notifications panel" }),
    );

    expect(
      await within(toastRegion()).findByText("Saved meanwhile"),
    ).toBeInTheDocument();
  });

  it("never shows a toast dismissed while it was waiting", () => {
    let modalOpen = true;
    render(<Toaster isModalOpen={() => modalOpen} />);
    act(() => {
      dismissToast(notify({ tone: "info", title: "Gone" }));
    });

    modalOpen = false;
    act(() => {
      document.body.dispatchEvent(new Event("close"));
    });

    expect(within(toastRegion()).queryByText("Gone")).toBeNull();
  });

  it("announces through ariaNotify with the tone's priority only", async () => {
    const ariaNotify = vi.fn();
    Object.assign(document, { ariaNotify });
    render(<Toaster isModalOpen={neverModal} />);

    act(() => {
      notify({ tone: "error", title: "Broke", description: "Details." });
      notify({ tone: "info", title: "Heads up" });
    });

    expect(ariaNotify).toHaveBeenCalledWith("Broke. Details.", {
      priority: "high",
    });
    expect(ariaNotify).toHaveBeenCalledWith("Heads up", {
      priority: "normal",
    });
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(politeRegion()).toBeEmptyDOMElement();
    expect(assertiveRegion()).toBeEmptyDOMElement();
  });

  it("falls back to the polite region for info and re-announces a repeat", async () => {
    render(<Toaster isModalOpen={neverModal} />);

    act(() => {
      notify({ tone: "info", title: "Same text" });
    });
    await waitFor(() => {
      expect(politeRegion()).toHaveTextContent("Same text");
    });
    expect(assertiveRegion()).toBeEmptyDOMElement();

    announce("Same text");
    expect(politeRegion()).toBeEmptyDOMElement();
    await waitFor(() => {
      expect(politeRegion()).toHaveTextContent("Same text");
    });
  });
});

describe("NotificationPanel", () => {
  it("names the unread count, lists newest first and marks read only on close", async () => {
    const user = userEvent.setup();
    render(<NotificationPanel />);
    act(() => {
      notify({ tone: "info", title: "older" });
      notify({ tone: "error", title: "newer", description: "details" });
    });

    const bell = screen.getByRole("button", {
      name: "Notifications, 2 unread",
    });
    expect(bell).toHaveAttribute("aria-expanded", "false");

    await user.click(bell);

    const panel = screen.getByRole("dialog", { name: "Notifications" });
    expect(bell).toHaveAttribute("aria-expanded", "true");
    expect(bell).toHaveAccessibleName("Notifications, 2 unread");
    expect(bell).toHaveAttribute("aria-controls", panel.id);
    const items = within(panel).getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("unread: newer");
    expect(items[0]).toHaveTextContent("details");
    expect(items[1]).toHaveTextContent("unread: older");
    expect(within(items[0]).getByText(/now|second/)).toBeInTheDocument();

    await user.click(
      within(panel).getByRole("button", { name: "Close notifications panel" }),
    );

    expect(bell).toHaveAttribute("aria-expanded", "false");
    expect(bell).toHaveAccessibleName("Notifications");
  });

  it("marks read when closed through a close request", async () => {
    const user = userEvent.setup();
    render(<NotificationPanel />);
    act(() => {
      notify({ tone: "info", title: "pending read" });
    });
    const bell = screen.getByRole("button", {
      name: "Notifications, 1 unread",
    });
    await user.click(bell);
    const panel = screen.getByRole<HTMLDialogElement>("dialog");
    expect(within(panel).getByText(/unread/)).toBeInTheDocument();

    act(() => {
      panel.requestClose();
    });

    expect(bell).toHaveAttribute("aria-expanded", "false");
    expect(bell).toHaveAccessibleName("Notifications");
  });

  it("clears all with an undo in the same spot", async () => {
    const user = userEvent.setup();
    render(<NotificationPanel />);
    act(() => {
      notify({ tone: "info", title: "alpha" });
      notify({ tone: "info", title: "beta" });
    });
    await user.click(screen.getByRole("button", { name: /Notifications/ }));
    const panel = screen.getByRole("dialog");

    await user.click(within(panel).getByRole("button", { name: "Clear all" }));

    expect(within(panel).queryByRole("listitem")).toBeNull();
    expect(within(panel).getByRole("status")).toHaveTextContent("2 cleared.");
    const undo = within(panel).getByRole("button", { name: "Undo" });
    expect(undo).toHaveFocus();

    await user.click(undo);

    expect(within(panel).getAllByRole("listitem")).toHaveLength(2);
    expect(
      within(panel).getByRole("button", { name: "Clear all" }),
    ).toHaveFocus();
  });

  it("shows an empty state", async () => {
    const user = userEvent.setup();
    render(<NotificationPanel />);

    await user.click(screen.getByRole("button", { name: "Notifications" }));

    expect(
      screen.getByText("No notifications. You're all caught up."),
    ).toBeInTheDocument();
  });
});
