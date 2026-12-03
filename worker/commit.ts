// Daily rating commitment: the board's Merkle root in an SPL Memo, signed by the lookout key.
// The cluster comes from SOLANA_CLUSTER (devnet by default, mainnet-beta to switch); the genesis hash is checked before signing.
// Key files are named per cluster (lookout-devnet.json, lookout-mainnet-beta.json).
// %USERPROFILE%\.long-tail\tinderbox\ (or ~/.config/long-tail/tinderbox/ on Linux).
// Usage: npx tsx worker/commit.ts [--keys-only]
import { log } from "./env";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Connection, Keypair, LAMPORTS_PER_SOL, Transaction, sendAndConfirmTransaction, ComputeBudgetProgram } from "@solana/web3.js";
import { getStore } from "../src/lib/store";
import { merkleRoot } from "../src/lib/model/merkle";
import { memoIx, cluster, rpcFor, genesisPrefix, explorerTx } from "../src/lib/solana-actions";
import type { Board } from "../src/lib/types";
import type { Commit } from "../src/lib/data";

const CLUSTER = cluster();
const RPC = rpcFor(CLUSTER);
export const lookoutName = () => `lookout-${CLUSTER === "mainnet-beta" ? "mainnet-beta" : "devnet"}`;
export const treasuryName = () => `treasury-${CLUSTER === "mainnet-beta" ? "mainnet-beta" : "devnet"}`;

export function keyDir() {
  const d = process.platform === "win32" ? path.join(os.homedir(), ".long-tail", "tinderbox") : path.join(os.homedir(), ".config", "long-tail", "tinderbox");
  mkdirSync(d, { recursive: true });
  return d;
}
export function loadOrCreate(name: string) {
  const f = path.join(keyDir(), `${name}.json`);
  if (!existsSync(f)) writeFileSync(f, JSON.stringify(Array.from(Keypair.generate().secretKey)), { mode: 0o600 });
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(f, "utf8"))));
}

/** Connection for the configured cluster, checked against its genesis hash before anything is signed. */
export const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1";
export async function devnetConnection() {
  if (CLUSTER === "devnet" && !/devnet/.test(RPC) && !process.env.SOLANA_RPC_DEVNET) throw new Error("refusing to sign: RPC is not a devnet URL");
  const conn = new Connection(RPC, "confirmed");
  const g = await conn.getGenesisHash();
  if (!g.startsWith(genesisPrefix(CLUSTER))) throw new Error(`refusing to sign: genesis hash ${g} is not ${CLUSTER}`);
  return conn;
}

const nodeHash = async (d: Uint8Array) => new Uint8Array(createHash("sha256").update(d).digest());

export type CommitOpts = { /** only commit if no memo for this board's UTC date exists yet */ oncePerDate?: boolean };

/** Commit the latest stored board. Returns the commit, or null when it was already committed. */
export async function commitBoard(opts: CommitOpts = {}): Promise<Commit | null> {
  const lookout = loadOrCreate(lookoutName());
  const conn = await devnetConnection();
  const store = getStore();
  const board = await store.getJSON<Board>("board/latest.json");
  const leaves = await store.getJSON<unknown[]>("board/leaves-latest.json");
  if (!board || !leaves) throw new Error("run worker/rate.ts first");
  const { root } = await merkleRoot(leaves, nodeHash);
  if (root !== board.merkle.root) throw new Error("stored root does not match the recomputed root");
  const date = new Date(board.at).toISOString().slice(0, 10);
  const commits = (await store.getJSON<Commit[]>("record/commits.json")) ?? [];
  if (commits.some((c) => c.root === root)) {
    log(`root ${root.slice(0, 12)}… already committed`);
    return null;
  }
  if (opts.oncePerDate && commits.some((c) => c.date === date)) {
    log(`a memo for ${date} already exists`);
    return null;
  }
  const bal = await conn.getBalance(lookout.publicKey);
  if (bal < 0.002 * LAMPORTS_PER_SOL) throw new Error(`lookout ${lookout.publicKey.toBase58()} has ${bal / LAMPORTS_PER_SOL} SOL on ${CLUSTER}: fund it`);
  const archiveKey = `record/boards/${date}-${new Date(board.at).toISOString().slice(11, 16).replace(":", "")}.json`;
  await store.putJSON(archiveKey, { at: board.at, root, leaves });
  const memo = `tinderbox:v1:${date}:${root}`;
  const tx = new Transaction().add(ComputeBudgetProgram.setComputeUnitLimit({ units: 100_000 }), memoIx(memo, lookout.publicKey));
  const signature = await sendAndConfirmTransaction(conn, tx, [lookout], { commitment: "confirmed" });
  const st = await conn.getSignatureStatus(signature);
  const c = { date, root, signature, cluster: CLUSTER, memo, slot: st.value?.slot, at: Date.now(), boardAt: board.at, leaves: leaves.length, archive: archiveKey } as Commit & { archive: string };
  commits.push(c);
  await store.putJSON("record/commits.json", commits);
  log(`committed ${memo}\n  ${explorerTx(signature, CLUSTER)}`);
  return c;
}

/** A plain memo (used for the pre-registration hash). */
export async function memoOnly(text: string) {
  const lookout = loadOrCreate(lookoutName());
  const conn = await devnetConnection();
  const tx = new Transaction().add(ComputeBudgetProgram.setComputeUnitLimit({ units: 100_000 }), memoIx(text, lookout.publicKey));
  const signature = await sendAndConfirmTransaction(conn, tx, [lookout], { commitment: "confirmed" });
  const st = await conn.getSignatureStatus(signature);
  return { signature, slot: st.value?.slot };
}

async function main() {
  const lookout = loadOrCreate(lookoutName());
  const treasury = loadOrCreate(treasuryName());
  log(`lookout ${lookout.publicKey.toBase58()}  treasury ${treasury.publicKey.toBase58()}  (${CLUSTER})`);
  if (process.argv.includes("--keys-only")) return;
  const conn = await devnetConnection();
  const bal = await conn.getBalance(lookout.publicKey);
  if (bal < 0.01 * LAMPORTS_PER_SOL) {
    log(`lookout has ${bal / LAMPORTS_PER_SOL} SOL on ${CLUSTER}. Fund ${lookout.publicKey.toBase58()} and re-run.`);
    process.exit(2);
  }
  await commitBoard();
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
