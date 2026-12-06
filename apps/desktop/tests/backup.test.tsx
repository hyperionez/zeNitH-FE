import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearAll } from "@/app/notifications";
import type { BackupStatusDto } from "@/app/types";
import { commands } from "./commands";
import { renderAppAt } from "./render";

vi.mock("@/bindings", () => import("./commands"));

const slow = { timeout: 10_000 };

const healthy: BackupStatusDto = {
  folder: "C:\\made-up\\backups",
  has_passphrase: true,
  last_backup_at: "2026-03-04T05:06:07.000000Z",
  problem: null,
  attention: null,
};

const wrongPassphrase = Object.assign(new Error("wrong"), {
  kind: "backup",
  message: "wrong passphrase or damaged file",
});

const toast = (text: string) =>
  within(screen.getByRole("region", { name: "Notifikasi" })).findByText(text);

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

describe("backup attention in the header", () => {
  it("links to settings when backup needs attention", slow, async () => {
    commands.ensureScheduledBackup.mockResolvedValue({
      ...healthy,
      attention: "overdue",
    });
    renderAppAt("/summary");

    const link = await screen.findByRole(
      "link",
      { name: "Backup terlambat" },
      { timeout: 5000 },
    );
    expect(link).toHaveAttribute("href", "/settings");
  });

  it("stays hidden when backup is healthy", slow, async () => {
    commands.ensureScheduledBackup.mockResolvedValue(healthy);
    renderAppAt("/summary");

    await vi.waitFor(() => {
      expect(commands.ensureScheduledBackup).toHaveBeenCalled();
    });
    expect(screen.queryByRole("link", { name: /Backup/ })).toBeNull();
  });
});

describe("backup settings", () => {
  it("shows the status and backs up on demand", slow, async () => {
    const user = userEvent.setup();
    commands.ensureScheduledBackup.mockResolvedValue(healthy);
    commands.runBackupNow.mockResolvedValue(healthy);
    renderAppAt("/settings");

    expect(
      await screen.findByText("C:\\made-up\\backups", {}, { timeout: 5000 }),
    ).toBeVisible();
    expect(
      screen.getByText("Tersimpan di Windows Credential Manager"),
    ).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Backup sekarang" }));

    expect(commands.runBackupNow).toHaveBeenCalledOnce();
    expect(await toast("Backup dibuat")).toBeVisible();
  });

  it("asks for a folder before the passphrase", slow, async () => {
    commands.ensureScheduledBackup.mockResolvedValue({
      ...healthy,
      folder: null,
      has_passphrase: false,
      last_backup_at: null,
      attention: "not_configured",
    });
    renderAppAt("/settings");

    expect(
      await screen.findByRole("button", { name: "Setel passphrase" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Backup sekarang" }),
    ).toBeDisabled();
    expect(
      screen.getByText(
        "Backup belum aktif. Pilih folder lalu setel passphrase.",
      ),
    ).toBeVisible();
  });

  it("rates the passphrase and sends it once confirmed", slow, async () => {
    const user = userEvent.setup();
    commands.ensureScheduledBackup.mockResolvedValue({
      ...healthy,
      has_passphrase: false,
      last_backup_at: null,
      attention: "not_configured",
    });
    commands.setBackupPassphrase.mockResolvedValue(healthy);
    renderAppAt("/settings");

    await user.click(
      await screen.findByRole("button", { name: "Setel passphrase" }),
    );
    const dialog = screen.getByRole("dialog", { name: "Setel passphrase" });
    const field = within(dialog).getByLabelText("Passphrase baru");
    expect(field).toHaveAttribute("autocomplete", "new-password");

    await user.type(field, "kuda laut");
    expect(
      within(dialog).getByText("Terlalu pendek (9 karakter)"),
    ).toBeVisible();
    await user.type(field, " ungu empat dua");
    expect(within(dialog).getByText("Kuat (24 karakter)")).toBeVisible();

    await user.click(within(dialog).getByRole("checkbox"));
    await user.click(
      within(dialog).getByRole("button", { name: "Simpan dan buat backup" }),
    );

    expect(commands.setBackupPassphrase).toHaveBeenCalledWith(
      "kuda laut ungu empat dua",
    );
    expect(
      await toast("Passphrase disimpan dan backup pertama dibuat"),
    ).toBeVisible();
    expect(field).toHaveValue("");
  });

  it("checks a file and retries with another passphrase", slow, async () => {
    const user = userEvent.setup();
    commands.ensureScheduledBackup.mockResolvedValue(healthy);
    commands.chooseBackupFile.mockResolvedValue(
      "zenith-backup-20260304T050607Z.zbk",
    );
    commands.verifyBackupFile
      .mockRejectedValueOnce(wrongPassphrase)
      .mockResolvedValueOnce({
        file_name: "zenith-backup-20260304T050607Z.zbk",
        created_at: "2026-03-04T05:06:07.000000Z",
        event_count: 3,
        head_seq: 3,
        head_hash: "ab".repeat(32),
      });
    renderAppAt("/settings");

    await user.click(
      await screen.findByRole("button", { name: "Cek file backup" }),
    );
    const dialog = screen.getByRole("dialog", { name: "Cek file backup" });
    expect(
      await within(dialog).findByText("Passphrase salah atau file rusak."),
    ).toBeVisible();
    expect(commands.verifyBackupFile).toHaveBeenLastCalledWith(null);

    await user.type(
      within(dialog).getByLabelText("Coba passphrase lain"),
      "made-up-old-phrase",
    );
    await user.click(within(dialog).getByRole("button", { name: "Coba" }));

    expect(commands.verifyBackupFile).toHaveBeenLastCalledWith(
      "made-up-old-phrase",
    );
    expect(
      await within(dialog).findByText(
        "Backup bisa dibuka dan rantai hash-nya utuh.",
      ),
    ).toBeVisible();
    expect(within(dialog).getByText(`#3 ${"ab".repeat(32)}`)).toBeVisible();
  });
});
