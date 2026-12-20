import { keccak_256 } from "@noble/hashes/sha3.js";
import { concatBytes, utf8ToBytes } from "@noble/hashes/utils.js";

export const hashBytes = 32;
export const maxProofSiblings = 64;

const leafPrefix = Uint8Array.of(0x00);
const nodePrefix = Uint8Array.of(0x01);

export function keccak(bytes: Uint8Array) {
  return keccak_256(bytes);
}

export function leafHash(salt: Uint8Array, payload: string) {
  return keccak_256(concatBytes(leafPrefix, salt, utf8ToBytes(payload)));
}

export function nodeHash(left: Uint8Array, right: Uint8Array) {
  return keccak_256(concatBytes(nodePrefix, left, right));
}

export function rootFromProof(
  leaf: Uint8Array,
  siblings: readonly Uint8Array[],
  siblingOnLeft: bigint,
) {
  return siblings.reduce(
    (current, sibling, bit) =>
      (siblingOnLeft >> BigInt(bit)) & 1n
        ? nodeHash(sibling, current)
        : nodeHash(current, sibling),
    leaf,
  );
}
