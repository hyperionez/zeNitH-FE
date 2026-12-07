import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearAll } from "@/app/notifications";
import type { EventDto } from "@/features/events/types";
import { commands } from "./commands";
import { renderAppAt } from "./render";

vi.mock("@/bindings", () => import("./commands"));

const slow = { timeout: 10_000 };

const connected = { status: "connected" as const, detail: null };

const unreachable = Object.assign(new Error("unreachable"), {
  kind: "db_unavailable",
  message: "server rejected the connection (SQLSTATE 28P01)",
});

const toast = (text: string) =>
  within(screen.getByRole("region", { name: "Notifikasi" })).findByText(text);

const badgeName = "Mode demo aktif, buka Pengaturan";

function ledgerEvent(asset: string): EventDto {
  return {
    seq: 1,
    event_id: null,
    event_type: "BUY",
    occurred_at: "2026-03-15T12:00:00Z",
    recorded_at: "2026-03-15T12:00:01Z",
    asset,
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
    to_asset: null,
    to_quantity: null,
    hash_version: 1,
  };
}

function demoStatus(enabled: boolean, hasPassword: boolean) {
  commands.getDemoStatus.mockResolvedValue({
    enabled,
    has_password: hasPassword,
  });
}

beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  clearAll();
  await i18next.changeLanguage("id");
});

describe("demo mode", () => {
  it(
    "shows the demo badge and keeps backups away while it is on",
    slow,
    async () => {
      demoStatus(true, true);
      renderAppAt("/settings");

      expect(
        await screen.findByRole("link", {
          name: "Mode demo aktif, buka Pengaturan",
        }),
      ).toHaveAttribute("href", "/settings");
      expect(
        await screen.findByText(/Backup tidak tersedia selama mode demo/),
      ).toBeVisible();
      expect(screen.getByRole("switch", { name: "Mode demo" })).toBeChecked();
      expect(commands.ensureScheduledBackup).not.toHaveBeenCalled();
      expect(
        screen.getByText(/Koneksi ke data asli tidak bisa diubah/),
      ).toBeVisible();
      expect(screen.queryByLabelText(/^Host/)).toBeNull();
    },
  );

  it(
    "asks for the demo password the first time and clears it after sending",
    slow,
    async () => {
      const user = userEvent.setup();
      demoStatus(false, false);
      commands.setDemoMode.mockResolvedValue(connected);
      renderAppAt("/settings");

      await user.click(
        await screen.findByRole("switch", { name: "Mode demo" }),
      );
      expect(commands.setDemoMode).not.toHaveBeenCalled();
      const password = screen.getByLabelText("Password database demo");
      await user.type(password, "made-up-demo-pass");
      demoStatus(true, true);
      await user.click(
        screen.getByRole("button", { name: "Aktifkan mode demo" }),
      );

      expect(commands.setDemoMode).toHaveBeenCalledWith(
        true,
        "made-up-demo-pass",
      );
      expect(password).toHaveValue("");
      expect(await toast("Mode demo aktif")).toBeVisible();
      expect(commands.refreshMarket).toHaveBeenCalled();
    },
  );

  it("switches straight on when a demo password is stored", slow, async () => {
    const user = userEvent.setup();
    demoStatus(false, true);
    commands.setDemoMode.mockResolvedValue(connected);
    renderAppAt("/settings");

    await user.click(await screen.findByRole("switch", { name: "Mode demo" }));

    expect(commands.setDemoMode).toHaveBeenCalledWith(true, null);
    expect(screen.queryByLabelText("Password database demo")).toBeNull();
  });

  it(
    "keeps the password form open when the demo database refuses",
    slow,
    async () => {
      const user = userEvent.setup();
      demoStatus(false, true);
      commands.setDemoMode.mockRejectedValue(unreachable);
      renderAppAt("/settings");

      await user.click(
        await screen.findByRole("switch", { name: "Mode demo" }),
      );

      expect(await toast("Mode demo gagal diubah.")).toBeVisible();
      expect(screen.getByLabelText("Password database demo")).toBeVisible();
      expect(
        screen.getByRole("switch", { name: "Mode demo" }),
      ).not.toBeChecked();
    },
  );

  it("resets demo data only after confirmation", slow, async () => {
    const user = userEvent.setup();
    demoStatus(true, true);
    commands.resetDemoData.mockResolvedValue(connected);
    renderAppAt("/settings");

    const reset = await screen.findByRole("button", {
      name: "Reset data demo",
    });
    await user.click(reset);
    await user.click(screen.getByRole("button", { name: "Batal" }));
    expect(commands.resetDemoData).not.toHaveBeenCalled();

    await user.click(reset);
    await user.click(screen.getByRole("button", { name: "Reset" }));

    expect(commands.resetDemoData).toHaveBeenCalledOnce();
    expect(await toast("Data demo dimuat ulang")).toBeVisible();
  });

  it(
    "offers to turn demo mode off when its status cannot be read",
    slow,
    async () => {
      const user = userEvent.setup();
      commands.getDemoStatus.mockRejectedValue(
        Object.assign(new Error("bad file"), {
          kind: "invalid_settings",
          message: "demo file is not valid",
        }),
      );
      commands.setDemoMode.mockResolvedValue(connected);
      renderAppAt("/settings");

      await user.click(
        await screen.findByRole("button", { name: "Matikan mode demo" }),
      );

      expect(commands.setDemoMode).toHaveBeenCalledWith(false, null);
    },
  );

  it(
    "hides the badge and blocks event writes while the mode is switching",
    slow,
    async () => {
      const user = userEvent.setup();
      demoStatus(true, true);
      commands.setDemoMode.mockReturnValue(new Promise(() => undefined));
      const router = renderAppAt("/settings");

      await screen.findByRole("link", { name: badgeName });
      await user.click(screen.getByRole("switch", { name: "Mode demo" }));
      await waitFor(() => {
        expect(screen.queryByRole("link", { name: badgeName })).toBeNull();
      });
      await router.navigate({ to: "/events" });

      expect(
        await screen.findByRole("button", { name: "Catat event" }),
      ).toBeDisabled();
    },
  );

  it(
    "drops the previous ledger's cached rows after switching",
    slow,
    async () => {
      const user = userEvent.setup();
      demoStatus(false, true);
      commands.setDemoMode.mockResolvedValue(connected);
      commands.listEvents.mockResolvedValue({
        items: [ledgerEvent("OLDCOIN")],
        total: 1,
        page: 1,
        size: 25,
      });
      const router = renderAppAt("/events");
      expect(await screen.findByText("OLDCOIN")).toBeVisible();

      await router.navigate({ to: "/settings" });
      await user.click(
        await screen.findByRole("switch", { name: "Mode demo" }),
      );
      expect(await toast("Mode demo aktif")).toBeVisible();
      commands.listEvents.mockReturnValue(new Promise(() => undefined));
      await router.navigate({ to: "/events" });

      await screen.findByRole("button", { name: "Catat event" });
      expect(screen.queryByText("OLDCOIN")).toBeNull();
    },
  );
});
