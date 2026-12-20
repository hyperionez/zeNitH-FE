import { leafHash, rootFromProof } from "./hash";
import { equalBytes } from "./hex";
import type { ProofPackage } from "./package";
import {
  readAnchor,
  readChainId,
  RpcError,
  type RpcFailure,
  type StoredAnchor,
  type Transport,
} from "./rpc";

export interface LocalCheck {
  leafMatches: boolean;
  rootMatches: boolean;
  computedRoot: Uint8Array;
}

export type ChainCheck =
  | { status: "wrong_chain"; reportedChainId: bigint }
  | { status: "not_anchored" }
  | {
      status: "checked";
      anchor: StoredAnchor;
      rootMatches: boolean;
      seqInRange: boolean;
    }
  | { status: "failed"; failure: RpcFailure };

export interface VerificationResult {
  local: LocalCheck;
  chain: ChainCheck;
}

export function checkLocally(proof: ProofPackage): LocalCheck {
  const computedLeaf = leafHash(proof.salt, proof.payload);
  const computedRoot = rootFromProof(
    computedLeaf,
    proof.proof,
    proof.siblingOnLeft,
  );
  return {
    leafMatches: equalBytes(computedLeaf, proof.leaf),
    rootMatches: equalBytes(computedRoot, proof.merkleRoot),
    computedRoot,
  };
}

export async function checkOnChain(
  proof: ProofPackage,
  computedRoot: Uint8Array,
  rpcUrl: URL,
  transport: Transport,
): Promise<ChainCheck> {
  try {
    const reportedChainId = await readChainId(rpcUrl, transport);
    if (reportedChainId !== proof.chainId) {
      return { status: "wrong_chain", reportedChainId };
    }
    const anchor = await readAnchor(
      rpcUrl,
      proof.contract,
      proof.stream,
      proof.batchId,
      transport,
    );
    if (anchor.toSeq === 0n) {
      return { status: "not_anchored" };
    }
    return {
      status: "checked",
      anchor,
      rootMatches: equalBytes(anchor.merkleRoot, computedRoot),
      seqInRange: anchor.fromSeq <= proof.seq && proof.seq <= anchor.toSeq,
    };
  } catch (error) {
    return {
      status: "failed",
      failure: error instanceof RpcError ? error.kind : "network",
    };
  }
}

export async function verifyPackage(
  proof: ProofPackage,
  rpcUrl: URL,
  transport: Transport,
): Promise<VerificationResult> {
  const local = checkLocally(proof);
  const chain = await checkOnChain(
    proof,
    local.computedRoot,
    rpcUrl,
    transport,
  );
  return { local, chain };
}

export function isVerified(result: VerificationResult) {
  return (
    result.local.leafMatches &&
    result.local.rootMatches &&
    result.chain.status === "checked" &&
    result.chain.rootMatches &&
    result.chain.seqInRange
  );
}
