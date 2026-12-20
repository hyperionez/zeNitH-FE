import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import stream0V1 from "../../../../portofolio-be/spec/test-vectors/stream0-v1.json";
import { App } from "../src/App";
import i18n from "../src/i18n";

const testContract = "0x1111111111111111111111111111111111111111";

function encodeWord(value: bigint) {
  return value.toString(16).padStart(64, "0");
}

function encodeAnchorReply(anchor: {
  fromSeq: bigint;
  toSeq: bigint;
  timestamp: bigint;
  blockNumber: bigint;
  merkleRoot: string;
  headHash: string;
}) {
  return (
    "0x" +
    encodeWord(anchor.fromSeq) +
    encodeWord(anchor.toSeq) +
    encodeWord(anchor.timestamp) +
    encodeWord(anchor.blockNumber) +
    anchor.merkleRoot.slice(2).padStart(64, "0") +
    anchor.headHash.slice(2).padStart(64, "0")
  );
}

function validPackageJson() {
  const batch = stream0V1.batches[3];
  const record = stream0V1.records[0];
  const proof = batch.proofs[0];
  return JSON.stringify({
    version: 1,
    stream: 0,
    batch_id: 1,
    chain_id: 998,
    contract: testContract,
    seq: record.event.seq,
    hash_version: 1,
    payload: record.payload,
    salt: record.salt,
    leaf: record.leaf_hash,
    proof: proof.proof,
    sibling_on_left: String(proof.sibling_on_left),
    merkle_root: batch.merkle_root,
  });
}

function mockFetchRpc(chainIdHex: string, callResultHex: string) {
  const fetchMock = vi.fn<typeof fetch>((_input, init) => {
    const body = typeof init?.body === "string" ? init.body : "";
    const parsed = JSON.parse(body) as { method: string };
    const result = parsed.method === "eth_chainId" ? chainIdHex : callResultHex;
    return Promise.resolve(
      new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

beforeEach(async () => {
  localStorage.clear();
  await i18n.changeLanguage("en");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("verify-web UI", () => {
  it("switches languages between English and Indonesian and updates document lang", async () => {
    render(<App />);
    const user = userEvent.setup();

    expect(
      screen.getByRole("heading", { level: 1, name: "zeNitH proof check" }),
    ).toBeVisible();
    expect(document.documentElement.lang).toBe("en");

    await user.click(screen.getByRole("radio", { name: "Bahasa Indonesia" }));

    expect(
      screen.getByRole("heading", { level: 1, name: "Cek bukti zeNitH" }),
    ).toBeVisible();
    expect(document.documentElement.lang).toBe("id");
  });

  it("shows validation alerts for invalid JSON and invalid RPC URL", async () => {
    render(<App />);
    const user = userEvent.setup();

    const verifyButton = screen.getByRole("button", { name: "Verify" });
    expect(verifyButton).toBeDisabled();

    const textarea = screen.getByLabelText("Paste the proof package JSON");
    await user.click(textarea);
    await user.paste("{bad json");
    await user.click(verifyButton);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This isn't valid JSON.",
    );

    await user.click(screen.getByRole("button", { name: "Clear" }));
    await user.click(textarea);
    await user.paste(validPackageJson());

    const rpcInput = screen.getByLabelText("RPC URL");
    await user.clear(rpcInput);
    await user.type(rpcInput, "http://public.example.test/evm");
    await user.click(verifyButton);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Enter an https:// RPC URL without a user name or password.",
    );
  });

  it("verifies a valid proof package, shows details without exposing payload amounts, and handles clear", async () => {
    const batch = stream0V1.batches[3];
    mockFetchRpc(
      "0x3e6",
      encodeAnchorReply({
        fromSeq: 1n,
        toSeq: 5n,
        timestamp: 1_780_000_000n,
        blockNumber: 777n,
        merkleRoot: batch.merkle_root,
        headHash: batch.head_hash,
      }),
    );

    render(<App />);
    const user = userEvent.setup();

    const textarea = screen.getByLabelText("Paste the proof package JSON");
    await user.click(textarea);
    await user.paste(validPackageJson());
    await user.click(screen.getByRole("button", { name: "Verify" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Verified: event #1 matches batch 1 anchored on chain 998.",
    );
    expect(screen.getByText("#1–#5")).toBeVisible();
    expect(screen.getByText("777")).toBeVisible();
    expect(screen.getByText(testContract)).toBeVisible();

    const resultSection = screen.getByRole("region", { name: "Result" });
    expect(resultSection).not.toHaveTextContent("5000.00000000");

    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.queryByRole("region", { name: "Result" })).toBeNull();
    expect(textarea).toHaveValue("");
  });

  it("shows wrong_chain, not_anchored, and RPC network alerts", async () => {
    const zeroHash = `0x${"00".repeat(32)}`;
    const user = userEvent.setup();

    mockFetchRpc("0x1", "0x");
    const { unmount } = render(<App />);
    const textarea = screen.getByLabelText("Paste the proof package JSON");
    await user.click(textarea);
    await user.paste(validPackageJson());
    await user.click(screen.getByRole("button", { name: "Verify" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The RPC is on chain 1, but the package is for chain 998.",
    );
    unmount();

    mockFetchRpc(
      "0x3e6",
      encodeAnchorReply({
        fromSeq: 0n,
        toSeq: 0n,
        timestamp: 0n,
        blockNumber: 0n,
        merkleRoot: zeroHash,
        headHash: zeroHash,
      }),
    );
    const second = render(<App />);
    await user.click(screen.getByLabelText("Paste the proof package JSON"));
    await user.paste(validPackageJson());
    await user.click(screen.getByRole("button", { name: "Verify" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The contract has no batch 1 on this stream.",
    );
    second.unmount();

    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))),
    );
    render(<App />);
    await user.click(screen.getByLabelText("Paste the proof package JSON"));
    await user.paste(validPackageJson());
    await user.click(screen.getByRole("button", { name: "Verify" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "The local checks ran, but the contract couldn't be read.",
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The RPC couldn't be reached. It may block browser requests (CORS); try another RPC URL.",
    );
  });

  it("renders without crashing when an on-chain uint64 timestamp exceeds JS Date range", async () => {
    const batch = stream0V1.batches[3];
    mockFetchRpc(
      "0x3e6",
      encodeAnchorReply({
        fromSeq: 1n,
        toSeq: 5n,
        timestamp: (1n << 64n) - 1n,
        blockNumber: 777n,
        merkleRoot: batch.merkle_root,
        headHash: batch.head_hash,
      }),
    );

    render(<App />);
    const user = userEvent.setup();

    await user.click(screen.getByLabelText("Paste the proof package JSON"));
    await user.paste(validPackageJson());
    await user.click(screen.getByRole("button", { name: "Verify" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Verified: event #1 matches batch 1 anchored on chain 998.",
    );
    expect(screen.getByText("18446744073709551615")).toBeVisible();
  });

  it("clears a previous verified result when loading an oversized file fails", async () => {
    const batch = stream0V1.batches[3];
    mockFetchRpc(
      "0x3e6",
      encodeAnchorReply({
        fromSeq: 1n,
        toSeq: 5n,
        timestamp: 1_780_000_000n,
        blockNumber: 777n,
        merkleRoot: batch.merkle_root,
        headHash: batch.head_hash,
      }),
    );

    render(<App />);
    const user = userEvent.setup();

    await user.click(screen.getByLabelText("Paste the proof package JSON"));
    await user.paste(validPackageJson());
    await user.click(screen.getByRole("button", { name: "Verify" }));
    expect(await screen.findByRole("region", { name: "Result" })).toBeVisible();

    const hugeFile = new File(["a".repeat(1024 * 1024 + 1)], "huge.json", {
      type: "application/json",
    });
    const fileInput = screen.getByLabelText("Or choose a file");
    await user.upload(fileInput, hugeFile);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The file is larger than 1 MB, which no proof package is.",
    );
    expect(screen.queryByRole("region", { name: "Result" })).toBeNull();
  });
});
