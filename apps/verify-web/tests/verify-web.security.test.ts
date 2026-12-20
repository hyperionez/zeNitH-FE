import { afterEach, describe, expect, it, vi } from "vitest";
import distHtml from "../dist/index.html?raw";
import { leafHash, rootFromProof } from "../src/proof/hash";
import { toHex } from "../src/proof/hex";
import { maxPackageChars, parsePackage } from "../src/proof/package";
import {
  decodeAnchor,
  fetchTransport,
  maxRpcResponseChars,
  readAnchor,
  readChainId,
  RpcError,
  validateRpcUrl,
  type Transport,
} from "../src/proof/rpc";
import { isVerified, verifyPackage } from "../src/proof/verify";

const testContractHex = "0x1111111111111111111111111111111111111111";
const testSaltBytes = new Uint8Array(32).fill(0x22);
const testSaltHex = toHex(testSaltBytes);
const sensitivePayload = JSON.stringify({
  v: 1,
  seq: 7,
  type: "DEPOSIT",
  amount_usd: "424242.99",
  note: "PRIVATE_PAYLOAD_SENTINEL_NEVER_SEND_TO_NETWORK",
});
const testLeafBytes = leafHash(testSaltBytes, sensitivePayload);
const testLeafHex = toHex(testLeafBytes);
const testSiblingBytes = new Uint8Array(32).fill(0x33);
const testSiblingHex = toHex(testSiblingBytes);
const testRootBytes = rootFromProof(testLeafBytes, [testSiblingBytes], 1n);
const testRootHex = toHex(testRootBytes);

function validPackageObject(): Record<string, unknown> {
  return {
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
  };
}

function encodeUint64Word(value: bigint) {
  return value.toString(16).padStart(64, "0");
}

function validAnchorHex(overrides?: {
  fromSeq?: bigint;
  toSeq?: bigint;
  timestamp?: bigint;
  blockNumber?: bigint;
  merkleRootHex?: string;
  headHashHex?: string;
}) {
  const fromSeq = overrides?.fromSeq ?? 1n;
  const toSeq = overrides?.toSeq ?? 10n;
  const timestamp = overrides?.timestamp ?? 1_767_225_600n;
  const blockNumber = overrides?.blockNumber ?? 500n;
  const merkleRoot = (overrides?.merkleRootHex ?? testRootHex).slice(2);
  const headHash = (
    overrides?.headHashHex ??
    "0x4444444444444444444444444444444444444444444444444444444444444444"
  ).slice(2);
  return `0x${encodeUint64Word(fromSeq)}${encodeUint64Word(toSeq)}${encodeUint64Word(timestamp)}${encodeUint64Word(blockNumber)}${merkleRoot}${headHash}`;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("verify-web malicious package validation", () => {
  it("rejects __proto__, constructor, prototype, and any extra keys without polluting Object.prototype", () => {
    const baseJson = JSON.stringify(validPackageObject());
    const withProto = `{"__proto__":{"polluted":"yes"},${baseJson.slice(1)}`;
    const withConstructor = `{"constructor":{"prototype":{"polluted":"yes"}},${baseJson.slice(1)}`;
    const withExtraKey = JSON.stringify({
      ...validPackageObject(),
      extra_field: "unexpected",
    });

    for (const malicious of [withProto, withConstructor, withExtraKey]) {
      const parsed = parsePackage(malicious);
      expect(parsed).toEqual({ ok: false, error: "bad_field" });
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    }

    const pollutedPayload = `{"__proto__":{"polluted":"yes"},"v":1,"seq":7}`;
    const pkgWithProtoPayload = JSON.stringify({
      ...validPackageObject(),
      payload: pollutedPayload,
    });
    parsePackage(pkgWithProtoPayload);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("rejects unsafe integers, floats, negatives, zeros, and non-numbers", () => {
    const unsafeCases: Record<string, unknown>[] = [
      { ...validPackageObject(), batch_id: Number.MAX_SAFE_INTEGER + 1 },
      { ...validPackageObject(), chain_id: Number.MAX_SAFE_INTEGER + 2 },
      { ...validPackageObject(), seq: 1e30 },
      { ...validPackageObject(), batch_id: 0 },
      { ...validPackageObject(), chain_id: 0 },
      { ...validPackageObject(), seq: 0 },
      { ...validPackageObject(), batch_id: -1 },
      { ...validPackageObject(), seq: 1.5 },
      { ...validPackageObject(), stream: 3 },
      { ...validPackageObject(), stream: -1 },
      { ...validPackageObject(), hash_version: 0x1_0000_0000 },
      {
        ...validPackageObject(),
        contract: "0x0000000000000000000000000000000000000000",
      },
    ];

    for (const candidate of unsafeCases) {
      expect(parsePackage(JSON.stringify(candidate))).toEqual({
        ok: false,
        error: "bad_field",
      });
    }
  });

  it("rejects oversized strings, deeply nested JSON, proof > 64, and out-of-range sibling bits", () => {
    const oversized = " ".repeat(maxPackageChars + 1);
    expect(parsePackage(oversized)).toEqual({ ok: false, error: "too_large" });

    const deeplyNested = "[".repeat(20_000) + "]".repeat(20_000);
    expect(parsePackage(deeplyNested)).toEqual({
      ok: false,
      error: "not_json",
    });

    const tooManySiblings = {
      ...validPackageObject(),
      proof: Array.from({ length: 65 }, () => testSiblingHex),
      sibling_on_left: "0",
    };
    expect(parsePackage(JSON.stringify(tooManySiblings))).toEqual({
      ok: false,
      error: "proof_too_long",
    });

    for (const badBits of [
      "2",
      "-1",
      "0x1",
      "18446744073709551616",
      "000000000000000000001",
      " 1",
    ]) {
      const candidate = {
        ...validPackageObject(),
        sibling_on_left: badBits,
      };
      expect(parsePackage(JSON.stringify(candidate))).toEqual({
        ok: false,
        error: "bad_field",
      });
    }
  });
});

describe("verify-web RPC URL validation and CSP", () => {
  it("rejects embedded credentials, non-HTTPS remote hosts, and dangerous schemes", () => {
    const rejected = [
      "",
      "   ",
      "https://alice:hunter2@rpc.hyperliquid-testnet.xyz/evm",
      "https://alice@rpc.hyperliquid-testnet.xyz/evm",
      "https://:hunter2@rpc.hyperliquid-testnet.xyz/evm",
      "http://rpc.hyperliquid-testnet.xyz/evm",
      "http://localhost.evil.example/evm",
      "http://127.0.0.2:8545",
      "http://0.0.0.0:8545",
      "http://169.254.169.254/latest/meta-data/",
      "javascript:alert(1)",
      "data:application/json,{}",
      "file:///etc/passwd",
      "ftp://rpc.example/evm",
      "ws://localhost:8545",
      "wss://rpc.example/evm",
    ];
    for (const url of rejected) {
      expect(validateRpcUrl(url), `must reject ${url}`).toBeNull();
    }

    expect(
      validateRpcUrl("https://rpc.hyperliquid-testnet.xyz/evm"),
    ).not.toBeNull();
    expect(validateRpcUrl("http://localhost:8545")).not.toBeNull();
    expect(validateRpcUrl("http://127.0.0.1:8545")).not.toBeNull();
  });

  it("injects strict CSP and no-referrer meta into built dist/index.html aligned with validateRpcUrl", () => {
    const html = distHtml;

    expect(html).toContain('http-equiv="Content-Security-Policy"');
    expect(html).toContain('name="referrer" content="no-referrer"');
    expect(html).toContain("default-src &#39;self&#39;");
    expect(html).toContain("script-src &#39;self&#39;");
    expect(html).toContain("style-src &#39;self&#39;");
    expect(html).toContain("base-uri &#39;none&#39;");
    expect(html).toContain("form-action &#39;none&#39;");
    expect(html).toContain("object-src &#39;none&#39;");
    expect(html).not.toContain("unsafe-inline");
    expect(html).not.toContain("unsafe-eval");

    if (validateRpcUrl("http://[::1]:8545") !== null) {
      expect(html).toContain("http://[::1]:*");
    }
  });
});

describe("verify-web hostile RPC handling and payload privacy", () => {
  it("enforces fetch security options (omit credentials, no-referrer, error redirect, no-store)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x3e6" }), {
        status: 200,
      }),
    );

    const controller = new AbortController();
    await fetchTransport("https://rpc.example/evm", "{}", controller.signal);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [, init] = fetchSpy.mock.calls[0] ?? [];
    expect(init?.credentials).toBe("omit");
    expect(init?.referrerPolicy).toBe("no-referrer");
    expect(init?.redirect).toBe("error");
    expect(init?.cache).toBe("no-store");
  });

  it("aborts streaming oversized RPC bodies inside fetchTransport before buffering megabytes", async () => {
    const streamState = { chunksRead: 0, canceled: false };
    const chunk = new Uint8Array(16 * 1024).fill(0x20);
    const hugeStream = new ReadableStream<Uint8Array>({
      pull(controller) {
        streamState.chunksRead += 1;
        if (streamState.chunksRead > 64) {
          controller.close();
          return;
        }
        controller.enqueue(chunk);
      },
      cancel() {
        streamState.canceled = true;
      },
    });
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(hugeStream, { status: 200 }),
    );

    const controller = new AbortController();
    await expect(
      fetchTransport("https://rpc.example/evm", "{}", controller.signal),
    ).rejects.toMatchObject({ kind: "malformed" });
    expect(streamState.canceled || streamState.chunksRead <= 6).toBe(true);
  });

  it("rejects oversized, malformed, array, mismatched-id, non-zero-padded, and error RPC responses", async () => {
    const rpcUrl = new URL("https://rpc.example/evm");

    const hugeTransport: Transport = () =>
      Promise.resolve(" ".repeat(maxRpcResponseChars + 1));
    await expect(readChainId(rpcUrl, hugeTransport)).rejects.toEqual(
      new RpcError("malformed"),
    );

    const malformedPayloads = [
      "not-json",
      "null",
      "123",
      '"0x3e6"',
      '[{"jsonrpc":"2.0","id":1,"result":"0x3e6"}]',
      '{"jsonrpc":"2.0","id":999,"result":"0x3e6"}',
      '{"jsonrpc":"1.0","id":1,"result":"0x3e6"}',
      '{"jsonrpc":"2.0","id":1,"result":998}',
      '{"jsonrpc":"2.0","id":1,"result":"0xGGGG"}',
      '{"jsonrpc":"2.0","id":1,"result":"0x1234567890abcdef1"}',
    ];
    for (const payload of malformedPayloads) {
      const transport: Transport = () => Promise.resolve(payload);
      await expect(
        readChainId(rpcUrl, transport),
        `must reject ${payload}`,
      ).rejects.toEqual(new RpcError("malformed"));
    }

    const rpcErrTransport: Transport = () =>
      Promise.resolve(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          error: { code: -32000, message: "execution reverted" },
        }),
      );
    await expect(readChainId(rpcUrl, rpcErrTransport)).rejects.toEqual(
      new RpcError("rpc"),
    );

    const badPaddingHex = `0x0000000000000000000000000000000000000000000000010000000000000001${validAnchorHex().slice(66)}`;
    expect(decodeAnchor(badPaddingHex)).toBeNull();
    const badAnchorTransport: Transport = () =>
      Promise.resolve(
        JSON.stringify({ jsonrpc: "2.0", id: 1, result: badPaddingHex }),
      );
    await expect(
      readAnchor(
        rpcUrl,
        new Uint8Array(20).fill(0x11),
        0,
        1n,
        badAnchorTransport,
      ),
    ).rejects.toEqual(new RpcError("malformed"));
  });

  it("never transmits payload, salt, leaf, proof siblings, or merkle root over the network", async () => {
    const parsed = parsePackage(JSON.stringify(validPackageObject()));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }

    const sentBodies: string[] = [];
    const transport: Transport = (_url, body) => {
      sentBodies.push(body);
      const request = JSON.parse(body) as { method: string };
      if (request.method === "eth_chainId") {
        return Promise.resolve(
          JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x3e6" }),
        );
      }
      return Promise.resolve(
        JSON.stringify({ jsonrpc: "2.0", id: 1, result: validAnchorHex() }),
      );
    };

    const result = await verifyPackage(
      parsed.value,
      new URL("https://rpc.example/evm"),
      transport,
    );
    expect(isVerified(result)).toBe(true);
    expect(sentBodies.length).toBe(2);

    const joined = sentBodies.join("\n").toLowerCase();
    for (const forbidden of [
      "private_payload_sentinel_never_send_to_network",
      "424242.99",
      "deposit",
      testSaltHex.slice(2).toLowerCase(),
      testLeafHex.slice(2).toLowerCase(),
      testSiblingHex.slice(2).toLowerCase(),
      testRootHex.slice(2).toLowerCase(),
    ]) {
      expect(joined, `network body leaked ${forbidden}`).not.toContain(
        forbidden,
      );
    }
  });
});
