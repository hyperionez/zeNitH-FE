import { afterEach, describe, expect, it, vi } from "vitest";
import stream0V1 from "../../../../portofolio-be/spec/test-vectors/stream0-v1.json";
import stream0V2 from "../../../../portofolio-be/spec/test-vectors/stream0-v2.json";
import { leafHash, maxProofSiblings, rootFromProof } from "../src/proof/hash";
import { equalBytes, parseHex, toHex } from "../src/proof/hex";
import {
  maxPackageChars,
  parsePackage,
  type ProofPackage,
} from "../src/proof/package";
import {
  decodeAnchor,
  encodeAnchorsCall,
  maxRpcResponseChars,
  RpcError,
  rpcTimeoutMs,
  validateRpcUrl,
  type Transport,
} from "../src/proof/rpc";
import {
  checkLocally,
  checkOnChain,
  isVerified,
  verifyPackage,
} from "../src/proof/verify";

const testContract = "0x1111111111111111111111111111111111111111";
const testRpcUrl = new URL("https://rpc.example.test/evm");

interface VectorRecord {
  payload: string;
  salt: string;
  leaf_hash: string;
  hash_version?: number;
  event: { seq: number; v?: number };
}

interface VectorBatch {
  from_seq: number;
  to_seq: number;
  merkle_root: string;
  head_hash: string;
  proofs: {
    index: number;
    proof: string[];
    sibling_on_left: number;
  }[];
}

function mustHex(text: string, length?: number) {
  const bytes = parseHex(text, length);
  if (bytes === null) {
    throw new Error(`Invalid hex fixture: ${text}`);
  }
  return bytes;
}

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

function sampleRawPackage(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const batch = stream0V1.batches[3];
  const record = stream0V1.records[2];
  const proof = batch.proofs[2];
  return {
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
    ...overrides,
  };
}

function sampleParsedPackage(
  overrides: Record<string, unknown> = {},
): ProofPackage {
  const parsed = parsePackage(JSON.stringify(sampleRawPackage(overrides)));
  if (!parsed.ok) {
    throw new Error(`Expected valid sample package, got ${parsed.error}`);
  }
  return parsed.value;
}

function verifyVectorChain(
  records: readonly VectorRecord[],
  batches: readonly VectorBatch[],
  defaultHashVersion: number,
) {
  for (const record of records) {
    const computedLeaf = leafHash(mustHex(record.salt, 32), record.payload);
    expect(toHex(computedLeaf)).toBe(record.leaf_hash);
  }
  for (const batch of batches) {
    const slice = records.slice(batch.from_seq - 1, batch.to_seq);
    for (const entry of batch.proofs) {
      const record = slice[entry.index];
      const siblings = entry.proof.map((item) => mustHex(item, 32));
      const leaf = leafHash(mustHex(record.salt, 32), record.payload);
      const root = rootFromProof(leaf, siblings, BigInt(entry.sibling_on_left));
      expect(toHex(root)).toBe(batch.merkle_root);

      const parsed = parsePackage(
        JSON.stringify({
          version: 1,
          stream: 0,
          batch_id: 1,
          chain_id: 998,
          contract: testContract,
          seq: record.event.seq,
          hash_version: record.hash_version ?? defaultHashVersion,
          payload: record.payload,
          salt: record.salt,
          leaf: record.leaf_hash,
          proof: entry.proof,
          sibling_on_left: String(entry.sibling_on_left),
          merkle_root: batch.merkle_root,
        }),
      );
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        const local = checkLocally(parsed.value);
        expect(local.leafMatches).toBe(true);
        expect(local.rootMatches).toBe(true);
        expect(toHex(local.computedRoot)).toBe(batch.merkle_root);
      }
    }
  }
}

afterEach(() => {
  vi.useRealTimers();
});

describe("hex utilities", () => {
  it("parses valid hex, checks lengths, and compares bytes", () => {
    const bytes = parseHex("0x0aFF", 2);
    expect(bytes).toEqual(Uint8Array.of(0x0a, 0xff));
    expect(bytes !== null ? toHex(bytes) : "").toBe("0x0aff");
    expect(equalBytes(Uint8Array.of(1, 2), Uint8Array.of(1, 2))).toBe(true);
    expect(equalBytes(Uint8Array.of(1, 2), Uint8Array.of(1, 3))).toBe(false);
    expect(equalBytes(Uint8Array.of(1, 2), Uint8Array.of(1))).toBe(false);

    expect(parseHex("0aff")).toBeNull();
    expect(parseHex("0xabc")).toBeNull();
    expect(parseHex("0xzz")).toBeNull();
    expect(parseHex("0x0aff", 3)).toBeNull();
  });
});

describe("test vectors parity", () => {
  it("matches every leaf, proof, and merkle root in stream0-v1", () => {
    verifyVectorChain(stream0V1.records, stream0V1.batches, 1);
  });

  it("matches every leaf, proof, and merkle root in stream0-v2 pure and mixed chains", () => {
    expect(stream0V2.chains.length).toBeGreaterThanOrEqual(2);
    for (const chain of stream0V2.chains) {
      verifyVectorChain(chain.records, chain.batches, 2);
    }
  });
});

describe("parsePackage", () => {
  it("accepts a valid package and preserves every field", () => {
    const raw = sampleRawPackage();
    const parsed = parsePackage(JSON.stringify(raw));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }
    expect(parsed.value.stream).toBe(0);
    expect(parsed.value.batchId).toBe(1n);
    expect(parsed.value.chainId).toBe(998n);
    expect(toHex(parsed.value.contract)).toBe(testContract);
    expect(parsed.value.seq).toBe(3n);
    expect(parsed.value.hashVersion).toBe(1);
    expect(parsed.value.proof).toHaveLength(3);
    expect(parsed.value.siblingOnLeft).toBe(2n);
  });

  it("rejects oversized text, invalid JSON, and unknown versions", () => {
    expect(parsePackage("a".repeat(maxPackageChars + 1))).toEqual({
      ok: false,
      error: "too_large",
    });
    expect(parsePackage("{not json")).toEqual({ ok: false, error: "not_json" });
    expect(parsePackage("[]")).toEqual({ ok: false, error: "not_json" });
    expect(parsePackage("null")).toEqual({ ok: false, error: "not_json" });
    expect(
      parsePackage(JSON.stringify(sampleRawPackage({ version: 2 }))),
    ).toEqual({ ok: false, error: "unknown_version" });
    expect(
      parsePackage(JSON.stringify(sampleRawPackage({ version: 0 }))),
    ).toEqual({ ok: false, error: "unknown_version" });
  });

  it("validates every field and boundary", () => {
    const hashZero = `0x${"00".repeat(32)}`;
    const hashOne = `0x${"11".repeat(32)}`;

    const missingKey = sampleRawPackage();
    delete missingKey.salt;
    expect(parsePackage(JSON.stringify(missingKey))).toEqual({
      ok: false,
      error: "bad_field",
    });

    const badCases: Record<string, unknown>[] = [
      { extra: true },
      { stream: -1 },
      { stream: 3 },
      { batch_id: 0 },
      { chain_id: 0 },
      { seq: 0 },
      { hash_version: -1 },
      { contract: `0x${"00".repeat(20)}` },
      { contract: "0x1234" },
      { payload: 123 },
      { salt: "0x12" },
      { leaf: "not-hex" },
      { merkle_root: "0x1234" },
      { proof: "not-array" },
      { proof: ["0x1234"] },
      { sibling_on_left: "abc" },
      { sibling_on_left: "-1" },
      { sibling_on_left: "18446744073709551616" },
      { proof: [], sibling_on_left: "1" },
      { proof: [hashZero, hashOne], sibling_on_left: "4" },
    ];
    for (const overrides of badCases) {
      expect(parsePackage(JSON.stringify(sampleRawPackage(overrides)))).toEqual(
        {
          ok: false,
          error: "bad_field",
        },
      );
    }

    const tooLongProof = Array.from(
      { length: maxProofSiblings + 1 },
      () => hashOne,
    );
    expect(
      parsePackage(
        JSON.stringify(
          sampleRawPackage({ proof: tooLongProof, sibling_on_left: "0" }),
        ),
      ),
    ).toEqual({
      ok: false,
      error: "proof_too_long",
    });

    const maxProof = Array.from({ length: maxProofSiblings }, () => hashOne);
    const maxBits = parsePackage(
      JSON.stringify(
        sampleRawPackage({
          proof: maxProof,
          sibling_on_left: "18446744073709551615",
        }),
      ),
    );
    expect(maxBits.ok).toBe(true);
    if (maxBits.ok) {
      expect(maxBits.value.siblingOnLeft).toBe((1n << 64n) - 1n);
    }

    const payloadMismatchCases: Record<string, unknown>[] = [
      { payload: "not json" },
      { payload: "[]" },
      { payload: JSON.stringify({ seq: 99, v: 1 }) },
      { payload: JSON.stringify({ seq: 3, v: 2 }) },
    ];
    for (const overrides of payloadMismatchCases) {
      expect(parsePackage(JSON.stringify(sampleRawPackage(overrides)))).toEqual(
        {
          ok: false,
          error: "payload_mismatch",
        },
      );
    }
  });
});

describe("RPC encoding, decoding, and URL validation", () => {
  it("validates https and local http RPC URLs and rejects credentials or other schemes", () => {
    expect(validateRpcUrl("https://rpc.example.test/evm")?.href).toBe(
      "https://rpc.example.test/evm",
    );
    expect(validateRpcUrl("http://localhost:8545")?.href).toBe(
      "http://localhost:8545/",
    );
    expect(validateRpcUrl("http://127.0.0.1:8545")?.href).toBe(
      "http://127.0.0.1:8545/",
    );
    expect(validateRpcUrl("http://[::1]:8545")?.href).toBe(
      "http://[::1]:8545/",
    );
    expect(validateRpcUrl("http://rpc.example.test/evm")).toBeNull();
    expect(validateRpcUrl("ftp://rpc.example.test/evm")).toBeNull();
    expect(validateRpcUrl("https://user:pass@rpc.example.test/evm")).toBeNull();
    expect(validateRpcUrl("not a url")).toBeNull();
  });

  it("encodes anchors(uint8,uint64) calldata with the exact Solidity selector", () => {
    const encoded = encodeAnchorsCall(0, 1n);
    expect(encoded.slice(0, 10)).toBe("0x9ad02653");
    expect(encoded).toBe("0x9ad02653" + encodeWord(0n) + encodeWord(1n));

    const maxBatch = encodeAnchorsCall(2, (1n << 64n) - 1n);
    expect(maxBatch).toBe(
      "0x9ad02653" + encodeWord(2n) + encodeWord((1n << 64n) - 1n),
    );
  });

  it("decodes valid 6-word anchor replies and rejects malformed length or non-zero padding", () => {
    const batch = stream0V1.batches[3];
    const encoded = encodeAnchorReply({
      fromSeq: 1n,
      toSeq: 5n,
      timestamp: 1_780_000_000n,
      blockNumber: 42_000n,
      merkleRoot: batch.merkle_root,
      headHash: batch.head_hash,
    });
    const decoded = decodeAnchor(encoded);
    expect(decoded).not.toBeNull();
    if (decoded !== null) {
      expect(decoded.fromSeq).toBe(1n);
      expect(decoded.toSeq).toBe(5n);
      expect(decoded.timestamp).toBe(1_780_000_000n);
      expect(decoded.blockNumber).toBe(42_000n);
      expect(toHex(decoded.merkleRoot)).toBe(batch.merkle_root);
      expect(toHex(decoded.headHash)).toBe(batch.head_hash);
    }

    expect(decodeAnchor("0x")).toBeNull();
    expect(decodeAnchor(encoded.slice(0, -2))).toBeNull();
    expect(decodeAnchor(`${encoded}00`)).toBeNull();

    for (let wordIndex = 0; wordIndex < 4; wordIndex += 1) {
      const chars = encoded.slice(2).split("");
      chars[wordIndex * 64 + 1] = "1";
      expect(decodeAnchor(`0x${chars.join("")}`)).toBeNull();
    }
  });
});

describe("checkOnChain, verifyPackage, and isVerified", () => {
  it("verifies a valid package end-to-end against mocked eth_chainId and eth_call", async () => {
    const proof = sampleParsedPackage();
    const batch = stream0V1.batches[3];
    const methods: string[] = [];
    const transport: Transport = (_url, body) => {
      const request = JSON.parse(body) as { method: string; params: unknown[] };
      methods.push(request.method);
      if (request.method === "eth_chainId") {
        return Promise.resolve(
          JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x3e6" }),
        );
      }
      return Promise.resolve(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          result: encodeAnchorReply({
            fromSeq: 1n,
            toSeq: 5n,
            timestamp: 1_780_000_000n,
            blockNumber: 99n,
            merkleRoot: batch.merkle_root,
            headHash: batch.head_hash,
          }),
        }),
      );
    };

    const result = await verifyPackage(proof, testRpcUrl, transport);
    expect(methods).toEqual(["eth_chainId", "eth_call"]);
    expect(result.local.leafMatches).toBe(true);
    expect(result.local.rootMatches).toBe(true);
    expect(result.chain.status).toBe("checked");
    if (result.chain.status === "checked") {
      expect(result.chain.rootMatches).toBe(true);
      expect(result.chain.seqInRange).toBe(true);
    }
    expect(isVerified(result)).toBe(true);
  });

  it("reports wrong_chain without calling eth_call", async () => {
    const proof = sampleParsedPackage();
    const transport = vi.fn<Transport>(() =>
      Promise.resolve(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x1" })),
    );

    const result = await verifyPackage(proof, testRpcUrl, transport);
    expect(transport).toHaveBeenCalledTimes(1);
    expect(result.chain).toEqual({
      status: "wrong_chain",
      reportedChainId: 1n,
    });
    expect(isVerified(result)).toBe(false);
  });

  it("reports not_anchored when on-chain toSeq is zero", async () => {
    const proof = sampleParsedPackage();
    const zeroHash = `0x${"00".repeat(32)}`;
    const transport: Transport = (_url, body) => {
      const request = JSON.parse(body) as { method: string };
      if (request.method === "eth_chainId") {
        return Promise.resolve(
          JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x3e6" }),
        );
      }
      return Promise.resolve(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          result: encodeAnchorReply({
            fromSeq: 0n,
            toSeq: 0n,
            timestamp: 0n,
            blockNumber: 0n,
            merkleRoot: zeroHash,
            headHash: zeroHash,
          }),
        }),
      );
    };

    const result = await verifyPackage(proof, testRpcUrl, transport);
    expect(result.chain).toEqual({ status: "not_anchored" });
    expect(isVerified(result)).toBe(false);
  });

  it("detects on-chain root mismatch, seq out of range, and local mismatches", async () => {
    const proof = sampleParsedPackage();
    const batch = stream0V1.batches[3];
    const wrongRoot = `0x${"ff".repeat(32)}`;

    const makeTransport = (
      fromSeq: bigint,
      toSeq: bigint,
      merkleRoot: string,
    ): Transport => {
      return (_url, body) => {
        const request = JSON.parse(body) as { method: string };
        if (request.method === "eth_chainId") {
          return Promise.resolve(
            JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x3e6" }),
          );
        }
        return Promise.resolve(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            result: encodeAnchorReply({
              fromSeq,
              toSeq,
              timestamp: 1_780_000_000n,
              blockNumber: 99n,
              merkleRoot,
              headHash: batch.head_hash,
            }),
          }),
        );
      };
    };

    const badRoot = await verifyPackage(
      proof,
      testRpcUrl,
      makeTransport(1n, 5n, wrongRoot),
    );
    expect(badRoot.chain.status).toBe("checked");
    if (badRoot.chain.status === "checked") {
      expect(badRoot.chain.rootMatches).toBe(false);
      expect(badRoot.chain.seqInRange).toBe(true);
    }
    expect(isVerified(badRoot)).toBe(false);

    const outOfRange = await verifyPackage(
      proof,
      testRpcUrl,
      makeTransport(4n, 5n, batch.merkle_root),
    );
    expect(outOfRange.chain.status).toBe("checked");
    if (outOfRange.chain.status === "checked") {
      expect(outOfRange.chain.rootMatches).toBe(true);
      expect(outOfRange.chain.seqInRange).toBe(false);
    }
    expect(isVerified(outOfRange)).toBe(false);

    const badLeafPackage = sampleParsedPackage({ leaf: wrongRoot });
    const badLeafResult = await verifyPackage(
      badLeafPackage,
      testRpcUrl,
      makeTransport(1n, 5n, batch.merkle_root),
    );
    expect(badLeafResult.local.leafMatches).toBe(false);
    expect(isVerified(badLeafResult)).toBe(false);

    const badLocalRootPackage = sampleParsedPackage({ merkle_root: wrongRoot });
    const badLocalRootResult = await verifyPackage(
      badLocalRootPackage,
      testRpcUrl,
      makeTransport(1n, 5n, batch.merkle_root),
    );
    expect(badLocalRootResult.local.rootMatches).toBe(false);
    expect(isVerified(badLocalRootResult)).toBe(false);
  });

  it("classifies network, timeout, rpc, and malformed RPC failures", async () => {
    const proof = sampleParsedPackage();
    const local = checkLocally(proof);

    const network = await checkOnChain(
      proof,
      local.computedRoot,
      testRpcUrl,
      () => Promise.reject(new Error("CORS blocked")),
    );
    expect(network).toEqual({ status: "failed", failure: "network" });

    const rpcErr = await checkOnChain(
      proof,
      local.computedRoot,
      testRpcUrl,
      () =>
        Promise.resolve(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            error: { code: -32000, message: "execution reverted" },
          }),
        ),
    );
    expect(rpcErr).toEqual({ status: "failed", failure: "rpc" });

    const malformedPayloads = [
      "x".repeat(maxRpcResponseChars + 1),
      "{invalid json",
      "null",
      JSON.stringify({ jsonrpc: "2.0", id: 1, result: 123 }),
      JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0xzzzz" }),
    ];
    for (const payload of malformedPayloads) {
      const malformed = await checkOnChain(
        proof,
        local.computedRoot,
        testRpcUrl,
        () => Promise.resolve(payload),
      );
      expect(malformed).toEqual({ status: "failed", failure: "malformed" });
    }

    const explicitRpcError = await checkOnChain(
      proof,
      local.computedRoot,
      testRpcUrl,
      () => Promise.reject(new RpcError("malformed")),
    );
    expect(explicitRpcError).toEqual({
      status: "failed",
      failure: "malformed",
    });

    vi.useFakeTimers();
    const timeoutPromise = checkOnChain(
      proof,
      local.computedRoot,
      testRpcUrl,
      (_url, _body, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
    );
    await vi.advanceTimersByTimeAsync(rpcTimeoutMs + 10);
    expect(await timeoutPromise).toEqual({
      status: "failed",
      failure: "timeout",
    });
  });
});
