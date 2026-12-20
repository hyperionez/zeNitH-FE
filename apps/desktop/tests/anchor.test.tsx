import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AnchorBatchDto, AnchorStatusDto, EventProofDto } from "@/app/api";
import { errorKind, errorMessageKey } from "@/app/errors";
import { createQueryClient } from "@/app/router";
import { eventQueryOptions } from "@/features/events/api";
import type { EventDto } from "@/features/events/types";
import enCommon from "@/locales/en/common.json";
import idCommon from "@/locales/id/common.json";
import { commands } from "./commands";
import "./dialog";
import { renderAppAt } from "./render";

vi.mock("@/bindings", () => import("./commands"));

const testContract = "0x1111111111111111111111111111111111111111";
const testSigner = "0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266";
const testTxHash =
  "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const testExplorerUrl = `https://testnet.purrsec.com/tx/${testTxHash}`;
const testMerkleRoot =
  "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

function makeBatch(overrides: Partial<AnchorBatchDto> = {}): AnchorBatchDto {
  return {
    batch_id: 1,
    from_seq: 1,
    to_seq: 5,
    status: "confirmed",
    merkle_root: testMerkleRoot,
    tx_hash: testTxHash,
    explorer_url: testExplorerUrl,
    block_number: 12345,
    block_time: "2026-06-10T10:00:00Z",
    created_at: "2026-06-10T09:59:00Z",
    failure: null,
    ...overrides,
  };
}

function makeStatus(overrides: Partial<AnchorStatusDto> = {}): AnchorStatusDto {
  return {
    settings: {
      rpc_url: "https://rpc.hyperliquid-testnet.xyz/evm",
      chain_id: 998,
      contract: testContract,
      perp_indices: [0, 3],
    },
    signer: {
      env_file: "D:\\keys\\testnet.env",
      state: "found",
      address: testSigner,
    },
    demo: false,
    running: false,
    ledger_head_seq: 7,
    anchored_to_seq: 5,
    unanchored_events: 2,
    oldest_unanchored_at: "2026-06-10T11:00:00Z",
    next_due_at: "2026-06-11T11:00:00Z",
    due: null,
    last_batch: makeBatch(),
    last_run: null,
    alarm: null,
    ...overrides,
  };
}

function makeEvent(seq: number): EventDto {
  return {
    seq,
    event_id: `00000000-0000-0000-0000-${String(seq).padStart(12, "0")}`,
    event_type: "DEPOSIT",
    asset: null,
    quantity: null,
    price_usd: null,
    amount_usd: "100.00",
    fee_usd: "0.00",
    note: `Test event ${String(seq)}`,
    reverses_seq: null,
    occurred_at: "2026-06-10T09:00:00Z",
    recorded_at: "2026-06-10T09:01:00Z",
    source: "manual",
    to_asset: null,
    to_quantity: null,
    reversed_by: null,
    leaf_hash: testMerkleRoot,
    chain_hash: testMerkleRoot,
    hash_version: 2,
  };
}

function makeProof(overrides: Partial<EventProofDto> = {}): EventProofDto {
  return {
    seq: 1,
    batch_id: 1,
    chain_id: 998,
    tx_hash: testTxHash,
    explorer_url: testExplorerUrl,
    block_number: 12345,
    block_time: "2026-06-10T10:00:00Z",
    leaf_matches: true,
    root_matches: true,
    on_chain: true,
    ...overrides,
  };
}

function resolveKey(bundle: Record<string, unknown>, key: string): unknown {
  return key.split(".").reduce<unknown>((current, part) => {
    if (typeof current !== "object" || current === null || !(part in current)) {
      return undefined;
    }
    return (current as Record<string, unknown>)[part];
  }, bundle);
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
  commands.ensureScheduledAnchor.mockReset();
  commands.runAnchorNow.mockReset();
  commands.listAnchorBatches.mockReset();
  commands.saveAnchorSettings.mockReset();
  commands.chooseAnchorEnvFile.mockReset();
  commands.readAnchorDeployment.mockReset();
  commands.getSignerBalance.mockReset();
  commands.verifyEventAnchor.mockReset();
  commands.exportEventProof.mockReset();
  commands.openAnchorExplorer.mockReset();
  commands.getEvent.mockReset();

  commands.ensureScheduledAnchor.mockResolvedValue(makeStatus());
  commands.listAnchorBatches.mockResolvedValue([makeBatch()]);
  commands.getSignerBalance.mockResolvedValue("1.250000000000000000");
  commands.openAnchorExplorer.mockResolvedValue(null);
});

describe("anchor error mapping", () => {
  it("maps every anchor command error message and kind to existing en and id locale keys", () => {
    const cases: [string, string][] = [
      ["anchoring is not configured", "errors.anchor.notConfigured"],
      ["anchoring settings are not valid", "errors.anchor.invalidConfig"],
      ["another anchor cycle is running", "errors.anchor.busy"],
      ["event is not anchored yet", "errors.anchor.notAnchored"],
      ["proof package is not valid", "errors.anchor.invalidProof"],
      ["blockchain RPC is unreachable", "errors.anchor.network"],
      ["blockchain RPC is rate limiting requests", "errors.anchor.rateLimited"],
      ["anchor transaction was reverted", "errors.anchor.reverted"],
      ["RPC is on a different chain", "errors.anchor.wrongChain"],
      ["signer key is missing or invalid", "errors.anchor.signerInvalid"],
      ["blockchain RPC returned unexpected data", "errors.anchor.malformed"],
      ["signer key file is not set", "errors.anchor.keyFileNotSet"],
      ["signer key file cannot be read", "errors.anchor.keyFileUnreadable"],
      [
        "DEPLOYER_PRIVATE_KEY is missing in the key file",
        "errors.anchor.keyMissing",
      ],
      ["deployment file is not valid", "errors.anchor.deploymentInvalid"],
    ];

    for (const [message, expectedKey] of cases) {
      const error = { kind: "anchor", message };
      expect(errorKind(error)).toBe("anchor");
      expect(errorMessageKey(error)).toBe(expectedKey);
      expect(typeof resolveKey(enCommon, expectedKey)).toBe("string");
      expect(typeof resolveKey(idCommon, expectedKey)).toBe("string");
    }

    expect(errorMessageKey({ kind: "anchor", message: "unmapped" })).toBe(
      "errors.kind.anchor",
    );
    expect(typeof resolveKey(enCommon, "errors.kind.anchor")).toBe("string");
    expect(typeof resolveKey(idCommon, "errors.kind.anchor")).toBe("string");

    const alarm = { kind: "anchor_alarm", message: "pre-anchor check failed" };
    expect(errorKind(alarm)).toBe("anchor_alarm");
    expect(errorMessageKey(alarm)).toBe("errors.kind.anchorAlarm");
    expect(typeof resolveKey(enCommon, "errors.kind.anchorAlarm")).toBe(
      "string",
    );
    expect(typeof resolveKey(idCommon, "errors.kind.anchorAlarm")).toBe(
      "string",
    );
  });
});

describe("verify page", () => {
  it("renders unconfigured status with settings link and disabled anchor button", async () => {
    commands.ensureScheduledAnchor.mockResolvedValue(
      makeStatus({
        settings: null,
        signer: { env_file: null, state: "not_set", address: null },
        anchored_to_seq: 0,
        unanchored_events: 3,
        next_due_at: null,
        last_batch: null,
      }),
    );
    commands.listAnchorBatches.mockResolvedValue([]);

    renderAppAt("/verify");

    expect(await screen.findByText("Anchoring belum diatur.")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Anchor sekarang" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("link", { name: "Atur anchoring" }),
    ).toHaveAttribute("href", "/settings?section=anchor");
    expect(await screen.findByText("Belum ada batch.")).toBeVisible();
  });

  it("renders summary, demo hint, batches, explorer link, and triggers manual anchor", async () => {
    const confirmedStatus = makeStatus({
      demo: true,
      due: "event_count",
      last_run: {
        at: "2026-06-10T10:01:00Z",
        result: "confirmed",
        batch_id: 1,
        error: null,
      },
    });
    commands.ensureScheduledAnchor.mockResolvedValue(confirmedStatus);
    commands.runAnchorNow.mockResolvedValue(
      makeStatus({ ...confirmedStatus, running: true }),
    );
    commands.listAnchorBatches.mockResolvedValue([
      makeBatch({
        batch_id: 2,
        from_seq: 6,
        to_seq: 7,
        status: "failed",
        tx_hash: null,
        explorer_url: null,
        block_number: null,
        block_time: null,
        failure: "timed_out",
      }),
      makeBatch({
        batch_id: 1,
        from_seq: 1,
        to_seq: 5,
        status: "confirmed",
      }),
    ]);

    renderAppAt("/verify");
    const user = userEvent.setup();

    expect(await screen.findByText(/Mode demo:/)).toBeVisible();
    expect(screen.getByText("Jatuh tempo sekarang")).toBeVisible();
    expect(screen.getByText(/batch 1 terkonfirmasi/i)).toBeVisible();
    expect(
      await screen.findByText(
        "Transaksi tidak ditemukan di chain dalam batas waktu.",
      ),
    ).toBeVisible();

    const explorerLink = screen.getByRole("link", { name: /di explorer/i });
    await user.click(explorerLink);
    expect(commands.openAnchorExplorer).toHaveBeenCalledWith(testExplorerUrl);

    const anchorButton = screen.getByRole("button", {
      name: "Anchor sekarang",
    });
    expect(anchorButton).toBeEnabled();
    await user.click(anchorButton);
    expect(commands.runAnchorNow).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/Sedang meng-anchor/)).toBeVisible();
  });

  it("shows header alarm link and alarm banner when local tamper exists and disables manual anchoring", async () => {
    commands.ensureScheduledAnchor.mockResolvedValue(
      makeStatus({
        alarm: {
          at: "2026-06-10T12:00:00Z",
          seq: 4,
          detail: "chain hash mismatch",
        },
      }),
    );

    renderAppAt("/verify");

    const headerLink = await screen.findByRole("link", {
      name: "Ledger berubah di #4",
    });
    expect(headerLink).toHaveAttribute("href", "/verify");

    const alert = await screen.findByRole("alert");
    expect(
      within(alert).getByText("Pemeriksaan sebelum anchor gagal di event #4"),
    ).toBeVisible();
    expect(within(alert).getByText(/chain hash mismatch/)).toBeVisible();
    expect(
      within(alert).getByRole("link", { name: "Buka event #4" }),
    ).toHaveAttribute("href", "/events/4");
    expect(
      screen.getByRole("button", { name: "Anchor sekarang" }),
    ).toBeDisabled();
  });

  it("disables manual anchoring for a cycle alarm with null seq and omits event link", async () => {
    commands.ensureScheduledAnchor.mockResolvedValue(
      makeStatus({
        alarm: {
          at: "2026-06-10T12:00:00Z",
          seq: null,
          detail: "merkle root mismatch on chain",
        },
      }),
    );

    renderAppAt("/verify");

    const headerLink = await screen.findByRole("link", {
      name: "Cek anchor gagal",
    });
    expect(headerLink).toHaveAttribute("href", "/verify");
    const alert = await screen.findByRole("alert");
    expect(
      within(alert).getByText("Pemeriksaan sebelum anchor gagal"),
    ).toBeVisible();
    expect(within(alert).queryByRole("link")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Anchor sekarang" }),
    ).toBeDisabled();
  });

  it("verifies and exports a chosen event from the verify page form", async () => {
    commands.verifyEventAnchor.mockResolvedValue(makeProof({ seq: 3 }));
    commands.exportEventProof.mockResolvedValue("zenith-proof-3.json");

    renderAppAt("/verify");
    const user = userEvent.setup();

    const input = await screen.findByLabelText("Event #");
    await user.type(input, "3");
    await user.click(screen.getByRole("button", { name: "Cek" }));

    expect(
      await screen.findByText(/Event #3 ter-anchor di batch 1/),
    ).toBeVisible();
    await user.click(
      screen.getByRole("button", { name: "Verifikasi di chain" }),
    );
    expect(commands.verifyEventAnchor).toHaveBeenCalledWith(3);
    expect(
      await screen.findByText("Event #3 terverifikasi di batch 1."),
    ).toBeVisible();

    await user.click(
      screen.getByRole("button", { name: "Ekspor paket bukti" }),
    );
    expect(commands.exportEventProof).toHaveBeenCalledWith(3);
    expect(
      (await screen.findAllByText("Bukti disimpan sebagai zenith-proof-3.json"))
        .length,
    ).toBeGreaterThanOrEqual(1);
  });
});

describe("anchor settings section", () => {
  it("focuses the anchoring section via query param, loads deployment, saves settings, and displays signer balance", async () => {
    const newContract = "0x2222222222222222222222222222222222222222";
    commands.ensureScheduledAnchor.mockResolvedValue(
      makeStatus({
        settings: null,
        signer: {
          env_file: "D:\\keys\\testnet.env",
          state: "found",
          address: testSigner,
        },
      }),
    );
    commands.readAnchorDeployment.mockResolvedValue({
      chain_id: 998,
      contract: newContract,
    });
    commands.saveAnchorSettings.mockResolvedValue(
      makeStatus({
        settings: {
          rpc_url: "https://rpc.hyperliquid-testnet.xyz/evm",
          chain_id: 998,
          contract: newContract,
          perp_indices: [0, 7],
        },
      }),
    );
    commands.chooseAnchorEnvFile.mockResolvedValue(
      makeStatus({
        signer: {
          env_file: "D:\\keys\\other.env",
          state: "missing",
          address: null,
        },
      }),
    );

    renderAppAt("/settings?section=anchor");
    const user = userEvent.setup();

    const heading = await screen.findByRole("heading", {
      level: 2,
      name: "Anchoring blockchain",
    });
    await waitFor(() => {
      expect(heading).toHaveFocus();
    });

    await user.click(
      screen.getByRole("button", { name: "Ambil dari file deploy" }),
    );
    expect(commands.readAnchorDeployment).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText("Alamat kontrak")).toHaveValue(newContract);

    await user.type(
      screen.getByLabelText(/Indeks perps untuk snapshot harga/),
      "0, 7",
    );
    await user.click(
      screen.getByRole("button", { name: "Simpan pengaturan anchoring" }),
    );

    expect(commands.saveAnchorSettings).toHaveBeenCalledWith({
      rpc_url: "https://rpc.hyperliquid-testnet.xyz/evm",
      chain_id: 998,
      contract: newContract,
      perp_indices: [0, 7],
    });
    expect(await screen.findByText("1.250000000000000000 HYPE")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Pilih file .env" }));
    expect(commands.chooseAnchorEnvFile).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByText("DEPLOYER_PRIVATE_KEY tidak ada di file"),
    ).toBeVisible();
  });
});

describe("event detail blockchain proof card", () => {
  it("shows anchored event proof actions and disables buttons for unanchored events", async () => {
    commands.getEvent.mockImplementation((seq) =>
      Promise.resolve(makeEvent(seq)),
    );
    commands.verifyEventAnchor.mockResolvedValue(
      makeProof({ seq: 2, on_chain: false }),
    );

    renderAppAt("/events/2");
    const user = userEvent.setup();

    expect(await screen.findByText("Bukti blockchain")).toBeVisible();
    expect(
      await screen.findByText(/Event #2 ter-anchor di batch 1/),
    ).toBeVisible();

    await user.click(
      screen.getByRole("button", { name: "Verifikasi di chain" }),
    );
    expect(
      await screen.findByText(
        "Event #2 tidak lolos semua pemeriksaan di batch 1.",
      ),
    ).toBeVisible();

    renderAppAt("/events/7");
    expect(await screen.findByText("Event #7 belum di-anchor.")).toBeVisible();
  });

  it("clears previous event verification result when navigating to another cached event", async () => {
    const queryClient = createQueryClient();
    queryClient.setQueryData(eventQueryOptions(1).queryKey, makeEvent(1));
    queryClient.setQueryData(eventQueryOptions(7).queryKey, makeEvent(7));
    commands.getEvent.mockImplementation((seq) =>
      Promise.resolve(makeEvent(seq)),
    );
    commands.verifyEventAnchor.mockResolvedValue(makeProof({ seq: 1 }));

    const router = renderAppAt("/events/1", queryClient);
    const user = userEvent.setup();

    await user.click(
      await screen.findByRole("button", { name: "Verifikasi di chain" }),
    );
    expect(
      await screen.findByText("Event #1 terverifikasi di batch 1."),
    ).toBeVisible();

    await router.navigate({
      to: "/events/$seq",
      params: { seq: 7 },
      search: true,
    });

    expect(await screen.findByText("Event #7 belum di-anchor.")).toBeVisible();
    expect(
      screen.queryByText("Event #1 terverifikasi di batch 1."),
    ).not.toBeInTheDocument();
  });
});
