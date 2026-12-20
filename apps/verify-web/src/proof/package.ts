import { hashBytes, maxProofSiblings } from "./hash";
import { parseHex } from "./hex";

export const proofPackageVersion = 1;
export const maxStream = 2;
export const maxPackageChars = 1024 * 1024;

const addressBytes = 20;
const maxUint64 = (1n << 64n) - 1n;
const decimalText = /^[0-9]{1,20}$/;
const packageKeys = [
  "version",
  "stream",
  "batch_id",
  "chain_id",
  "contract",
  "seq",
  "hash_version",
  "payload",
  "salt",
  "leaf",
  "proof",
  "sibling_on_left",
  "merkle_root",
] as const;

export interface ProofPackage {
  stream: number;
  batchId: bigint;
  chainId: bigint;
  contract: Uint8Array;
  seq: bigint;
  hashVersion: number;
  payload: string;
  salt: Uint8Array;
  leaf: Uint8Array;
  proof: Uint8Array[];
  siblingOnLeft: bigint;
  merkleRoot: Uint8Array;
}

export type PackageError =
  | "too_large"
  | "not_json"
  | "unknown_version"
  | "bad_field"
  | "proof_too_long"
  | "payload_mismatch";

export type PackageResult =
  { ok: true; value: ProofPackage } | { ok: false; error: PackageError };

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function unsigned(value: unknown, max: bigint): bigint | null {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    return null;
  }
  const result = BigInt(value);
  return result <= max ? result : null;
}

function hash(value: unknown) {
  return typeof value === "string" ? parseHex(value, hashBytes) : null;
}

function siblingBits(value: unknown, proofLength: number): bigint | null {
  if (typeof value !== "string" || !decimalText.test(value)) {
    return null;
  }
  const bits = BigInt(value);
  if (bits > maxUint64) {
    return null;
  }
  if (proofLength < 64 && bits >> BigInt(proofLength) !== 0n) {
    return null;
  }
  return bits;
}

function payloadMatches(payload: string, seq: bigint, hashVersion: number) {
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return false;
  }
  if (!isObject(parsed)) {
    return false;
  }
  return (
    unsigned(parsed.seq, maxUint64) === seq &&
    unsigned(parsed.v, maxUint64) === BigInt(hashVersion)
  );
}

function fail(error: PackageError): PackageResult {
  return { ok: false, error };
}

export function parsePackage(text: string): PackageResult {
  if (text.length > maxPackageChars) {
    return fail("too_large");
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return fail("not_json");
  }
  if (!isObject(raw)) {
    return fail("not_json");
  }
  if (raw.version !== proofPackageVersion) {
    return fail("unknown_version");
  }
  const keys = Object.keys(raw);
  if (
    keys.length !== packageKeys.length ||
    !packageKeys.every((key) => Object.hasOwn(raw, key))
  ) {
    return fail("bad_field");
  }
  if (!Array.isArray(raw.proof)) {
    return fail("bad_field");
  }
  if (raw.proof.length > maxProofSiblings) {
    return fail("proof_too_long");
  }
  const stream = unsigned(raw.stream, BigInt(maxStream));
  const batchId = unsigned(raw.batch_id, maxUint64);
  const chainId = unsigned(raw.chain_id, maxUint64);
  const seq = unsigned(raw.seq, maxUint64);
  const hashVersion = unsigned(raw.hash_version, 0xffff_ffffn);
  const contract =
    typeof raw.contract === "string"
      ? parseHex(raw.contract, addressBytes)
      : null;
  const salt = hash(raw.salt);
  const leaf = hash(raw.leaf);
  const merkleRoot = hash(raw.merkle_root);
  const proof = raw.proof.map(hash);
  const siblingOnLeft = siblingBits(raw.sibling_on_left, proof.length);
  if (
    stream === null ||
    batchId === null ||
    batchId === 0n ||
    chainId === null ||
    chainId === 0n ||
    seq === null ||
    seq === 0n ||
    hashVersion === null ||
    contract === null ||
    contract.every((byte) => byte === 0) ||
    typeof raw.payload !== "string" ||
    salt === null ||
    leaf === null ||
    merkleRoot === null ||
    siblingOnLeft === null ||
    !proof.every((sibling): sibling is Uint8Array => sibling !== null)
  ) {
    return fail("bad_field");
  }
  if (!payloadMatches(raw.payload, seq, Number(hashVersion))) {
    return fail("payload_mismatch");
  }
  return {
    ok: true,
    value: {
      stream: Number(stream),
      batchId,
      chainId,
      contract,
      seq,
      hashVersion: Number(hashVersion),
      payload: raw.payload,
      salt,
      leaf,
      proof,
      siblingOnLeft,
      merkleRoot,
    },
  };
}
