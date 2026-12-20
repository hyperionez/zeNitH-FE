import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";

const hexText = /^0x(?:[0-9a-fA-F]{2})*$/;

export function parseHex(text: string, length?: number): Uint8Array | null {
  if (!hexText.test(text)) {
    return null;
  }
  const bytes = hexToBytes(text.slice(2));
  return length === undefined || bytes.length === length ? bytes : null;
}

export function toHex(bytes: Uint8Array) {
  return `0x${bytesToHex(bytes)}`;
}

export function equalBytes(left: Uint8Array, right: Uint8Array) {
  return (
    left.length === right.length &&
    left.every((byte, index) => byte === right[index])
  );
}
