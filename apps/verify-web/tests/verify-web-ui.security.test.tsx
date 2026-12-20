import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../src/i18n";
import { App } from "../src/App";
import { leafHash, rootFromProof } from "../src/proof/hash";
import { toHex } from "../src/proof/hex";
import { maxPackageChars } from "../src/proof/package";

const testContractHex = "0x1111111111111111111111111111111111111111";
const testSaltBytes = new Uint8Array(32).fill(0x22);
const testSaltHex = toHex(testSaltBytes);
const sensitivePayload = JSON.stringify({
  v: 1,
  seq: 7,
  type: "DEPOSIT",
  amount_usd: "888777.66",
  note: "UI_SECRET_NOTE_NEVER_RENDER_IN_RESULT",
});
const testLeafBytes = leafHash(testSaltBytes, sensitivePayload);
const testLeafHex = toHex(testLeafBytes);
const testSiblingBytes = new Uint8Array(32).fill(0x33);
const testSiblingHex = toHex(testSiblingBytes);
const testRootBytes = rootFromProof(testLeafBytes, [testSiblingBytes], 1n);
const testRootHex = toHex(testRootBytes);

const validPackageJson = JSON.stringify({
  version: 1,
  stream: 0,
  batch_id: 2,
  chain_id: 998,
  contract: testContractHex,
  seq: 7,
  hash_version: 1,
  payload: sensitivePayload,
  salt: testSaltHex,
  leaf: testLeafHex,
  proof: [testSiblingHex],
  sibling_on_left: "1",
  merkle_root: testRootHex,
});

function encodeUint64Word(value: bigint) {
  return value.toString(16).padStart(64, "0");
}

function makeAnchorResult(timestamp: bigint) {
  const headHash =
    "4444444444444444444444444444444444444444444444444444444444444444";
  return `0x${encodeUint64Word(1n)}${encodeUint64Word(10n)}${encodeUint64Word(timestamp)}${encodeUint64Word(500n)}${testRootHex.slice(2)}${headHash}`;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("verify-web UI security", () => {
  it("never renders sensitive payload amounts or notes in verification results", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((_input, init) => {
      const bodyText = typeof init?.body === "string" ? init.body : "{}";
      const request = JSON.parse(bodyText) as {
        method: string;
      };
      const result =
        request.method === "eth_chainId"
          ? "0x3e6"
          : makeAnchorResult(1_767_225_600n);
      return Promise.resolve(
        new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }), {
          status: 200,
        }),
      );
    });

    render(<App />);
    const textarea = screen.getByLabelText(/paste the proof package/i);
    fireEvent.change(textarea, { target: { value: validPackageJson } });
    await userEvent.click(screen.getByRole("button", { name: /^verify$/i }));

    const resultSection = await screen.findByRole("region", {
      name: /result/i,
    });
    expect(resultSection.textContent).not.toContain("888777.66");
    expect(resultSection.textContent).not.toContain(
      "UI_SECRET_NOTE_NEVER_RENDER_IN_RESULT",
    );
  });

  it("does not crash when a hostile RPC returns uint64::MAX timestamp outside JS Date range", async () => {
    const hugeUint64Timestamp = 0xffff_ffff_ffff_ffffn;
    vi.spyOn(globalThis, "fetch").mockImplementation((_input, init) => {
      const bodyText = typeof init?.body === "string" ? init.body : "{}";
      const request = JSON.parse(bodyText) as {
        method: string;
      };
      const result =
        request.method === "eth_chainId"
          ? "0x3e6"
          : makeAnchorResult(hugeUint64Timestamp);
      return Promise.resolve(
        new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }), {
          status: 200,
        }),
      );
    });

    render(<App />);
    const textarea = screen.getByLabelText(/paste the proof package/i);
    fireEvent.change(textarea, { target: { value: validPackageJson } });
    await userEvent.click(screen.getByRole("button", { name: /^verify$/i }));

    const resultSection = await screen.findByRole("region", {
      name: /result/i,
    });
    expect(resultSection).toBeDefined();
  });

  it("clears previous verified result when loading an oversized file fails", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((_input, init) => {
      const bodyText = typeof init?.body === "string" ? init.body : "{}";
      const request = JSON.parse(bodyText) as {
        method: string;
      };
      const result =
        request.method === "eth_chainId"
          ? "0x3e6"
          : makeAnchorResult(1_767_225_600n);
      return Promise.resolve(
        new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }), {
          status: 200,
        }),
      );
    });

    render(<App />);
    const textarea = screen.getByLabelText(/paste the proof package/i);
    fireEvent.change(textarea, { target: { value: validPackageJson } });
    await userEvent.click(screen.getByRole("button", { name: /^verify$/i }));
    await screen.findByRole("region", { name: /result/i });

    const oversizedFile = new File(
      [new Uint8Array(maxPackageChars + 10)],
      "huge.json",
      { type: "application/json" },
    );
    const fileInput = screen.getByLabelText(/choose a file/i);
    await userEvent.upload(fileInput, oversizedFile);

    await screen.findByRole("alert");
    expect(screen.queryByRole("region", { name: /result/i })).toBeNull();
  });

  it("never echoes credential RPC URL in alert error messages", async () => {
    const credUrl =
      "https://alice:hunter2_secret@rpc.hyperliquid-testnet.xyz/evm";
    render(<App />);
    const textarea = screen.getByLabelText(/paste the proof package/i);
    const rpcInput = screen.getByLabelText(/rpc url/i);
    fireEvent.change(textarea, { target: { value: validPackageJson } });
    fireEvent.change(rpcInput, { target: { value: credUrl } });
    await userEvent.click(screen.getByRole("button", { name: /^verify$/i }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).not.toContain("hunter2_secret");
    expect(alert.textContent).not.toContain("alice");
    expect(alert.textContent).not.toContain("rpc.hyperliquid-testnet.xyz");
  });
});
