import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearAll } from "@/app/notifications";
import type { ExchangeStatusDto } from "@/app/types";
import { commands } from "./commands";
import "./dialog";
import { renderAppAt } from "./render";

vi.mock("@/bindings", () => import("./commands"));

function makeStatus(
  overrides: Partial<ExchangeStatusDto> = {},
): ExchangeStatusDto {
  return {
    bybit_configured: false,
    demo_blocked: false,
    sync_in_progress: false,
    sync_started_at: null,
    sync_progress: null,
    key_info: null,
    cursors: [],
    last_sync_at: null,
    wallet_snapshot_at: null,
    ...overrides,
  };
}

function makeConnectedStatus(
  overrides: Partial<ExchangeStatusDto> = {},
): ExchangeStatusDto {
  return makeStatus({
    bybit_configured: true,
    key_info: {
      read_only: true,
      is_unified_account: true,
      expires_at: "2027-03-01T00:00:00Z",
      expires_soon: false,
      has_ip_restriction: true,
      verified_at: "2026-12-08T08:00:00Z",
    },
    ...overrides,
  });
}

beforeEach(async () => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  Element.prototype.scrollIntoView = vi.fn();
  await i18next.changeLanguage("id");
  localStorage.clear();
  clearAll();
  vi.clearAllMocks();
  commands.appVersion.mockResolvedValue("0.1.0");
  commands.getConnectionSettings.mockResolvedValue({
    host: "127.0.0.1",
    port: 5432,
    database: "ledger",
    user: "ledger_runtime",
    allow_remote: false,
    has_password: true,
  });
  commands.getDemoStatus.mockResolvedValue({
    enabled: false,
    has_password: false,
  });
  commands.getMarketSettings.mockResolvedValue({
    risk_free_rate_percent: "4",
    target_allocation: {},
    benchmark_asset: "BTC",
    coin_ids: {},
  });
  commands.getAiSettings.mockResolvedValue({
    provider: "gemini",
    billing_tier: "free",
    model: "gemini-4-hydrogen",
    fast_model: "gemini-3.5-flash-lite",
    default_model: "gemini-4-hydrogen",
    default_fast_model: "gemini-3.5-flash-lite",
    rpm_saver: false,
    has_api_key: false,
    database_class: "real",
    allowed_on_active_db: false,
    privacy_block_reason: "free_tier_on_real_database",
  });
  commands.getMcpLaunchInfo.mockResolvedValue({ executable_path: null });
  commands.ensureScheduledBackup.mockResolvedValue({
    folder: null,
    has_passphrase: false,
    last_backup_at: null,
    attention: null,
    problem: null,
  });
  commands.countPendingProposalBatches.mockResolvedValue(0);
  commands.countOpenReconciliationFindings.mockResolvedValue(0);
  commands.getExchangeStatus.mockResolvedValue(makeStatus());
});

afterEach(() => {
  clearAll();
});

async function exchangeRegion() {
  const heading = await screen.findByRole("heading", {
    level: 2,
    name: "Exchange",
  });
  const section = heading.closest("section");
  if (section === null) {
    throw new Error("exchange section not found");
  }
  return within(section);
}

describe("settings exchange section", () => {
  it("shows a loading skeleton while exchange status is pending", async () => {
    commands.getExchangeStatus.mockReturnValue(new Promise(vi.fn()));
    renderAppAt("/settings?section=exchange");

    const region = await exchangeRegion();
    expect(
      region.getByText("Memuat…", { selector: ".sr-only" }),
    ).toBeInTheDocument();
  });

  it("renders demo-blocked copy with and without a saved key", async () => {
    commands.getExchangeStatus.mockResolvedValue(
      makeStatus({ demo_blocked: true, bybit_configured: true }),
    );
    renderAppAt("/settings?section=exchange");

    const region = await exchangeRegion();
    expect(
      await region.findByText(
        /Kunci Bybit dan sinkronisasi tidak tersedia di mode demo/,
      ),
    ).toBeInTheDocument();
    expect(
      region.getByText(/Kunci yang tersimpan tetap aman dan aktif lagi/),
    ).toBeInTheDocument();
    expect(
      region.getByRole("link", { name: "Buka Rekonsiliasi" }),
    ).toBeInTheDocument();
    expect(region.queryByLabelText("API Key")).toBeNull();
  });

  it("verifies and saves credentials with verifying state and clears inputs", async () => {
    let finishSave!: (status: ExchangeStatusDto) => void;
    commands.saveBybitCredentials.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishSave = resolve;
        }),
    );

    renderAppAt("/settings?section=exchange");
    const user = userEvent.setup();
    const region = await exchangeRegion();

    expect(await region.findByText("Belum tersambung")).toBeInTheDocument();
    expect(
      region.getByText("Panduan membuat kunci hanya-baca"),
    ).toBeInTheDocument();

    const keyInput = region.getByLabelText("API Key");
    const secretInput = region.getByLabelText("API Secret");
    await user.type(keyInput, "  demo-key-abc  ");
    await user.type(secretInput, "  demo-secret-xyz  ");

    const toggleSecret = region.getByRole("button", {
      name: "Tampilkan API Secret",
    });
    expect(toggleSecret).toHaveAttribute("aria-pressed", "false");
    await user.click(toggleSecret);
    expect(toggleSecret).toHaveAttribute("aria-pressed", "true");
    expect(secretInput).toHaveAttribute("type", "text");

    await user.click(
      region.getByRole("button", { name: "Verifikasi & simpan" }),
    );

    expect(commands.saveBybitCredentials).toHaveBeenCalledWith(
      "demo-key-abc",
      "demo-secret-xyz",
    );
    expect(keyInput).toHaveValue("");
    expect(secretInput).toHaveValue("");
    expect(secretInput).toHaveAttribute("type", "password");
    expect(
      region.getByRole("button", { name: "Memverifikasi…" }),
    ).toBeDisabled();
    expect(region.getByRole("status")).toHaveTextContent(
      "Memverifikasi kunci ke Bybit",
    );

    const connected = makeConnectedStatus();
    commands.getExchangeStatus.mockResolvedValue(connected);
    finishSave(connected);

    expect(
      await region.findByText("Terhubung · hanya-baca"),
    ).toBeInTheDocument();
    expect(region.getByText("Aktif")).toBeInTheDocument();
    expect(region.getByText("Unified Trading Account")).toBeInTheDocument();
    expect(
      (
        await screen.findAllByText(
          "Kunci Bybit tersimpan dan terverifikasi hanya-baca.",
        )
      ).length,
    ).toBeGreaterThan(0);
  });

  it("shows expiry caution banner when expires_soon is true and supports no-expiry metadata", async () => {
    commands.getExchangeStatus.mockResolvedValue(
      makeConnectedStatus({
        key_info: {
          read_only: true,
          is_unified_account: true,
          expires_at: "2026-12-18T00:00:00Z",
          expires_soon: true,
          has_ip_restriction: false,
          verified_at: "2026-12-08T08:00:00Z",
        },
      }),
    );

    renderAppAt("/settings?section=exchange");
    const region = await exchangeRegion();

    expect(
      await region.findByText("Terhubung · hanya-baca"),
    ).toBeInTheDocument();
    expect(region.getByText("Tidak aktif")).toBeInTheDocument();
    expect(region.getByText(/Kunci kedaluwarsa pada/)).toBeInTheDocument();
  });

  it("shows specific rejection and auth error messages for every exchange_reason", async () => {
    const cases = [
      {
        error: {
          kind: "exchange_key_rejected",
          message: "raw",
          exchange_reason: "not_read_only",
        },
        text: /Kunci ini punya izin selain baca/,
      },
      {
        error: {
          kind: "exchange_key_rejected",
          message: "raw",
          exchange_reason: "withdraw_permission",
        },
        text: /izin penarikan atau transfer sub-akun/,
      },
      {
        error: {
          kind: "exchange_key_rejected",
          message: "raw",
          exchange_reason: "expired",
        },
        text: /Kunci ini sudah kedaluwarsa/,
      },
      {
        error: {
          kind: "exchange_key_rejected",
          message: "raw",
          exchange_reason: "not_unified",
        },
        text: /Akun ini bukan Unified Trading Account/,
      },
      {
        error: {
          kind: "exchange_auth",
          message: "raw",
          exchange_reason: "clock_skew",
        },
        text: /Jam perangkat berbeda dengan server Bybit/,
      },
      {
        error: {
          kind: "exchange_rate_limited",
          message: "raw",
          retry_after_seconds: 25,
          exchange_reason: null,
        },
        text: /Coba lagi dalam 25 detik/,
      },
    ];

    renderAppAt("/settings?section=exchange");
    const user = userEvent.setup();
    const region = await exchangeRegion();
    await region.findByText("Belum tersambung");

    for (const entry of cases) {
      commands.saveBybitCredentials.mockRejectedValueOnce(entry.error);
      await user.type(region.getByLabelText("API Key"), "k1");
      await user.type(region.getByLabelText("API Secret"), "s1");
      await user.click(
        region.getByRole("button", { name: "Verifikasi & simpan" }),
      );
      const alert = await region.findByRole("alert");
      expect(alert).toHaveTextContent(entry.text);
    }
  });

  it("deletes a saved key through confirmation dialog and switches back to disconnected", async () => {
    commands.getExchangeStatus.mockResolvedValue(
      makeConnectedStatus({
        key_info: {
          read_only: true,
          is_unified_account: true,
          expires_at: null,
          expires_soon: false,
          has_ip_restriction: true,
          verified_at: "2026-12-08T08:00:00Z",
        },
      }),
    );
    commands.deleteBybitCredentials.mockResolvedValue(makeStatus());

    renderAppAt("/settings?section=exchange");
    const user = userEvent.setup();
    const region = await exchangeRegion();

    expect(
      await region.findByText("Tanpa tanggal kedaluwarsa"),
    ).toBeInTheDocument();

    await user.click(region.getByRole("button", { name: "Ganti kunci" }));
    expect(
      region.getByRole("button", { name: "Batal ganti" }),
    ).toBeInTheDocument();
    await user.click(region.getByRole("button", { name: "Batal ganti" }));

    commands.getExchangeStatus.mockResolvedValue(makeStatus());
    await user.click(region.getByRole("button", { name: "Hapus kunci" }));
    const dialog = screen.getByRole("dialog", { name: "Hapus kunci Bybit?" });
    await user.click(
      within(dialog).getByRole("button", { name: "Hapus kunci" }),
    );

    await waitFor(() => {
      expect(commands.deleteBybitCredentials).toHaveBeenCalledTimes(1);
    });
    expect(await region.findByText("Belum tersambung")).toBeInTheDocument();
    expect(
      (await screen.findAllByText("Kunci Bybit dihapus.")).length,
    ).toBeGreaterThan(0);
  });
});
