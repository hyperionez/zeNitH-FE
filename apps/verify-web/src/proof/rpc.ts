import { utf8ToBytes } from "@noble/hashes/utils.js";
import { hashBytes, keccak } from "./hash";
import { parseHex, toHex } from "./hex";

export const defaultRpcUrl = "https://rpc.hyperliquid-testnet.xyz/evm";
export const rpcTimeoutMs = 15_000;
export const maxRpcResponseChars = 64 * 1024;

const rpcRequestId = 1;
const wordBytes = 32;
const anchorWords = 6;
const uint64Bytes = 8;
const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
const anchorsSelector = keccak(utf8ToBytes("anchors(uint8,uint64)")).slice(
  0,
  4,
);

export type RpcFailure = "network" | "timeout" | "rpc" | "malformed";

export class RpcError extends Error {
  constructor(readonly kind: RpcFailure) {
    super(kind);
    this.name = "RpcError";
  }
}

export type Transport = (
  url: string,
  body: string,
  signal: AbortSignal,
) => Promise<string>;

async function readLimitedBody(response: Response) {
  const declared = Number(response.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > maxRpcResponseChars) {
    await response.body?.cancel();
    throw new RpcError("malformed");
  }
  if (response.body === null) {
    const text = await response.text();
    if (text.length > maxRpcResponseChars) {
      throw new RpcError("malformed");
    }
    return text;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    received += value.byteLength;
    if (received > maxRpcResponseChars) {
      await reader.cancel();
      throw new RpcError("malformed");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new RpcError("malformed");
  }
}

export const fetchTransport: Transport = async (url, body, signal) => {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
    signal,
    credentials: "omit",
    referrerPolicy: "no-referrer",
    redirect: "error",
    cache: "no-store",
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new RpcError("network");
  }
  return readLimitedBody(response);
};

export interface StoredAnchor {
  fromSeq: bigint;
  toSeq: bigint;
  timestamp: bigint;
  blockNumber: bigint;
  merkleRoot: Uint8Array;
  headHash: Uint8Array;
}

export function validateRpcUrl(text: string): URL | null {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  if (url.username !== "" || url.password !== "") {
    return null;
  }
  if (url.protocol === "https:") {
    return url;
  }
  return url.protocol === "http:" && localHosts.has(url.hostname) ? url : null;
}

function word(value: bigint) {
  const bytes = new Uint8Array(wordBytes);
  let rest = value;
  for (let index = wordBytes - 1; index >= 0 && rest > 0n; index -= 1) {
    bytes[index] = Number(rest & 0xffn);
    rest >>= 8n;
  }
  return bytes;
}

export function encodeAnchorsCall(stream: number, batchId: bigint) {
  const data = new Uint8Array(4 + 2 * wordBytes);
  data.set(anchorsSelector, 0);
  data.set(word(BigInt(stream)), 4);
  data.set(word(batchId), 4 + wordBytes);
  return toHex(data);
}

function readUint64(words: Uint8Array, index: number): bigint | null {
  const start = index * wordBytes;
  const padding = words.subarray(start, start + wordBytes - uint64Bytes);
  if (padding.some((byte) => byte !== 0)) {
    return null;
  }
  return words
    .subarray(start + wordBytes - uint64Bytes, start + wordBytes)
    .reduce((value, byte) => (value << 8n) | BigInt(byte), 0n);
}

function readHash(words: Uint8Array, index: number) {
  const start = index * wordBytes;
  return words.slice(start, start + hashBytes);
}

export function decodeAnchor(result: string): StoredAnchor | null {
  const words = parseHex(result, anchorWords * wordBytes);
  if (words === null) {
    return null;
  }
  const fromSeq = readUint64(words, 0);
  const toSeq = readUint64(words, 1);
  const timestamp = readUint64(words, 2);
  const blockNumber = readUint64(words, 3);
  if (
    fromSeq === null ||
    toSeq === null ||
    timestamp === null ||
    blockNumber === null
  ) {
    return null;
  }
  return {
    fromSeq,
    toSeq,
    timestamp,
    blockNumber,
    merkleRoot: readHash(words, 4),
    headHash: readHash(words, 5),
  };
}

async function rpcRequest(
  url: URL,
  method: string,
  params: unknown[],
  transport: Transport,
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, rpcTimeoutMs);
  let text: string;
  try {
    text = await transport(
      url.href,
      JSON.stringify({ jsonrpc: "2.0", id: rpcRequestId, method, params }),
      controller.signal,
    );
  } catch (error) {
    if (error instanceof RpcError) {
      throw error;
    }
    throw new RpcError(controller.signal.aborted ? "timeout" : "network");
  } finally {
    clearTimeout(timer);
  }
  if (text.length > maxRpcResponseChars) {
    throw new RpcError("malformed");
  }
  let reply: unknown;
  try {
    reply = JSON.parse(text);
  } catch {
    throw new RpcError("malformed");
  }
  if (typeof reply !== "object" || reply === null || Array.isArray(reply)) {
    throw new RpcError("malformed");
  }
  const envelope = reply as Record<string, unknown>;
  if (
    !Object.hasOwn(envelope, "jsonrpc") ||
    envelope.jsonrpc !== "2.0" ||
    !Object.hasOwn(envelope, "id") ||
    envelope.id !== rpcRequestId
  ) {
    throw new RpcError("malformed");
  }
  if (Object.hasOwn(envelope, "error") && envelope.error !== null) {
    throw new RpcError("rpc");
  }
  const result = Object.hasOwn(envelope, "result") ? envelope.result : null;
  if (typeof result !== "string") {
    throw new RpcError("malformed");
  }
  return result;
}

export async function readChainId(url: URL, transport: Transport) {
  const result = await rpcRequest(url, "eth_chainId", [], transport);
  if (!/^0x[0-9a-fA-F]{1,16}$/.test(result)) {
    throw new RpcError("malformed");
  }
  return BigInt(result);
}

export async function readAnchor(
  url: URL,
  contract: Uint8Array,
  stream: number,
  batchId: bigint,
  transport: Transport,
) {
  const result = await rpcRequest(
    url,
    "eth_call",
    [
      { to: toHex(contract), data: encodeAnchorsCall(stream, batchId) },
      "latest",
    ],
    transport,
  );
  const anchor = decodeAnchor(result);
  if (anchor === null) {
    throw new RpcError("malformed");
  }
  return anchor;
}
