import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AnchorBatchDto, AnchorStatusDto } from "@/app/api";
import { clearAll } from "@/app/notifications";
import { commands } from "./commands";
import "./dialog";
import { renderAppAt } from "./render";

vi.mock("@/bindings", () => import("./commands"));
vi.mock("@tauri-apps/api/core", () => ({
  Channel: class {
    onmessage: ((message: unknown) => void) | null = null;
  },
}));

const slow = { timeout: 15_000 };
const testContract = "0x1111111111111111111111111111111111111111";
const testSignerAddress = "0x2222222222222222222222222222222222222222";
const testTxHash =
  "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const testExplorerUrl = `https://testnet.purrsec.com/tx/${testTxHash}`;
const testMerkleRoot =
  "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

function makeStatus(overrides: Partial<AnchorStatusDto> = {}): AnchorStatusDto {
  return {
    settings: {
      rpc_url: "https://rpc.hyperliquid-testnet.xyz/evm",
      chain_id: 998,
      contract: testContract,
      perp_indices: [0, 1],
    },
    signer: {
      env_file: "C:\\made-up\\.env",
      state: "found",
      address: testSignerAddress,
    },
    demo: false,
    running: false,
    ledger_head_seq: 10,
    anchored_to_seq: 5,
    unanchored_events: 5,
    oldest_unanchored_at: "2026-06-01T10:00:00Z",
    next_due_at: "2026-06-02T10:00:00Z",
    due: null,
    last_batch: null,
    last_run: null,
    alarm: null,
    ...overrides,
  };
}

function makeBatch(overrides: Partial<AnchorBatchDto> = {}): AnchorBatchDto {
  return {
    batch_id: 1,
    from_seq: 1,
    to_seq: 5,
    status: "confirmed",
    merkle_root: testMerkleRoot,
    tx_hash: testTxHash,
    explorer_url: testExplorerUrl,
    block_number: 1000,
    block_time: "2026-06-01T10:00:00Z",
    created_at: "2026-06-01T10:00:00Z",
    failure: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  clearAll();
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.scrollTo = vi.fn();
  commands.healthCheck.mockResolvedValue({ status: "connected", detail: null });
  commands.ensureScheduledAnchor.mockResolvedValue(makeStatus());
  commands.listAnchorBatches.mockResolvedValue([makeBatch()]);
  commands.getSignerBalance.mockResolvedValue("1.25");
  commands.openAnchorExplorer.mockResolvedValue(null);
});

afterEach(() => {
  clearAll();
});

describe("anchor desktop UI security", () => {
  it(
    "never leaks credential RPC URL in settings error message or notification",
    async () => {
      const secretUrl =
        "https://alice:hunter2_rpc_pass@rpc.testnet.example/evm?api_key=SECRET_TOKEN_99";
      commands.saveAnchorSettings.mockRejectedValueOnce({
        kind: "anchor",
        message: "anchoring settings are not valid",
        reason: null,
        seq: null,
        new_seq: null,
        retry_after_seconds: null,
        exchange_reason: null,
      });

      renderAppAt("/settings?section=anchor");

      const rpcInput = await screen.findByLabelText(
        /rpc url/i,
        undefined,
        slow,
      );
      fireEvent.change(rpcInput, { target: { value: secretUrl } });
      const saveButton = screen.getByRole("button", {
        name: /save anchoring settings/i,
      });
      await userEvent.click(saveButton);

      const alert = await screen.findByRole("alert", undefined, slow);
      expect(alert.textContent).not.toContain("hunter2_rpc_pass");
      expect(alert.textContent).not.toContain("alice");
      expect(alert.textContent).not.toContain("SECRET_TOKEN_99");
      expect(alert.textContent).not.toContain("rpc.testnet.example");
    },
    slow.timeout,
  );

  it(
    "disables Anchor now button when alarm has seq null (hash tamper or chain alarm)",
    async () => {
      commands.ensureScheduledAnchor.mockResolvedValue(
        makeStatus({
          alarm: {
            at: "2026-06-01T12:00:00Z",
            seq: null,
            detail: "stored event hash version mismatch",
          },
        }),
      );

      renderAppAt("/verify");

      const banner = await screen.findByRole("alert", undefined, slow);
      expect(banner.textContent).toContain("pre-anchor check failed");
      const anchorNowButton = screen.getByRole("button", {
        name: /anchor now/i,
      });
      expect(anchorNowButton).toBeDisabled();
    },
    slow.timeout,
  );

  it(
    "renders alarm detail and env file path safely as plain text without HTML or script injection",
    async () => {
      const xssPayload =
        "<img src=x onerror=alert(1)><script>window.__xss=1</script>";
      commands.ensureScheduledAnchor.mockResolvedValue(
        makeStatus({
          alarm: {
            at: "2026-06-01T12:00:00Z",
            seq: 3,
            detail: xssPayload,
          },
        }),
      );

      renderAppAt("/verify");
      const banner = await screen.findByRole("alert", undefined, slow);
      expect(banner.textContent).toContain(xssPayload);
      expect(document.querySelector("script")).toBeNull();
      expect(document.querySelector("img[onerror]")).toBeNull();
    },
    slow.timeout,
  );

  it(
    "routes explorer links through openAnchorExplorer command without target _blank",
    async () => {
      renderAppAt("/verify");

      const link = await screen.findByRole("link", { name: /0xaaaa/i }, slow);
      expect(link.getAttribute("target")).toBeNull();
      await userEvent.click(link);

      await waitFor(() => {
        expect(commands.openAnchorExplorer).toHaveBeenCalledWith(
          testExplorerUrl,
        );
      });
    },
    slow.timeout,
  );

  it(
    "rejects seq 0 in VerifyPage event proof lookup without calling backend commands",
    async () => {
      renderAppAt("/verify");

      const seqInput = await screen.findByLabelText(
        /event #/i,
        undefined,
        slow,
      );
      fireEvent.change(seqInput, { target: { value: "0" } });
      const form = seqInput.closest("form");
      expect(form).not.toBeNull();
      if (form !== null) {
        fireEvent.submit(form);
      }

      expect(commands.verifyEventAnchor).not.toHaveBeenCalled();
      expect(commands.exportEventProof).not.toHaveBeenCalled();
    },
    slow.timeout,
  );

  it(
    "marks proof as invalid when on_chain is false even if leaf and root match",
    async () => {
      commands.verifyEventAnchor.mockResolvedValueOnce({
        seq: 2,
        batch_id: 1,
        chain_id: 998,
        tx_hash: testTxHash,
        explorer_url: testExplorerUrl,
        block_number: 1000,
        block_time: "2026-06-01T10:00:00Z",
        leaf_matches: true,
        root_matches: true,
        on_chain: false,
      });

      renderAppAt("/verify");

      const seqInput = await screen.findByLabelText(
        /event #/i,
        undefined,
        slow,
      );
      fireEvent.change(seqInput, { target: { value: "2" } });
      const form = seqInput.closest("form");
      if (form !== null) {
        fireEvent.submit(form);
      }

      const verifyButton = await screen.findByRole(
        "button",
        { name: /verify on chain/i },
        slow,
      );
      await userEvent.click(verifyButton);

      const status = await screen.findByRole("status", undefined, slow);
      expect(status.textContent.toLowerCase()).toContain(
        "did not pass every check",
      );
      expect(status.textContent.toLowerCase()).toContain("does not match");
    },
    slow.timeout,
  );

  it(
    "renders classified localized failure label in failed batch table row without raw error text",
    async () => {
      commands.listAnchorBatches.mockResolvedValue([
        makeBatch({
          status: "failed",
          tx_hash: null,
          explorer_url: null,
          block_number: null,
          block_time: null,
          failure: "network",
        }),
      ]);

      renderAppAt("/verify");

      await screen.findByText("Failed", undefined, slow);
      expect(document.body.textContent).not.toContain("hunter2");
      expect(document.body.textContent).not.toContain("KEY123");
      expect(document.body.textContent).not.toContain("RPC error");
    },
    slow.timeout,
  );
});
