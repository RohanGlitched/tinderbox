// Daily rating commitment: the board's Merkle root in an SPL Memo, signed by the lookout key.
// DEVNET ONLY in this build: the script refuses any other cluster. Keys live outside the repo in
// %USERPROFILE%\.long-tail\tinderbox\ (or ~/.config/long-tail/tinderbox/).
// Usage: npx tsx worker/commit.ts [--keys-only]
import { log } from "./env";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Connection, Keypair, LAMPORTS_PER_SOL, Transaction, sendAndConfirmTransaction, ComputeBudgetProgram } from "@solana/web3.js";
import { getStore } from "../src/lib/store";
import { merkleRoot } from "../src/lib/model/merkle";
import { memoIx } from "../src/lib/solana-actions";
import type { Board } from "../src/lib/types";
import type { Commit } from "../src/lib/data";

const CLUSTER = "devnet";
const RPC = process.env.SOLANA_RPC_DEVNET || "https://api.devnet.solana.com";
if (process.env.SOLANA_CLUSTER && process.env.SOLANA_CLUSTER !== "devnet") throw new Error("commit.ts signs on devnet only in this build");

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

const nodeHash = async (d: Uint8Array) => new Uint8Array(createHash("sha256").update(d).digest());

async function main() {
  const lookout = loadOrCreate("lookout-devnet");
  const treasury = loadOrCreate("treasury-devnet");
  log(`lookout ${lookout.publicKey.toBase58()}  treasury ${treasury.publicKey.toBase58()}  (devnet)`);
  if (process.argv.includes("--keys-only")) return;

  const conn = new Connection(RPC, "confirmed");
  let bal = await conn.getBalance(lookout.publicKey);
  if (bal < 0.01 * LAMPORTS_PER_SOL) {
    try {
      const sig = await conn.requestAirdrop(lookout.publicKey, 1 * LAMPORTS_PER_SOL);
      await conn.confirmTransaction(sig, "confirmed");
      bal = await conn.getBalance(lookout.publicKey);
      log(`airdrop ok, balance ${bal / LAMPORTS_PER_SOL} SOL`);
    } catch (e) {
      log(`devnet airdrop failed: ${(e as Error).message}. Fund ${lookout.publicKey.toBase58()} at faucet.solana.com and re-run.`);
      process.exit(2);
    }
  }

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
    return;
  }
  const archiveKey = `record/boards/${date}-${new Date(board.at).toISOString().slice(11, 16).replace(":", "")}.json`;
  await store.putJSON(archiveKey, { at: board.at, root, leaves });
  const memo = `tinderbox:v1:${date}:${root}`;
  const tx = new Transaction().add(ComputeBudgetProgram.setComputeUnitLimit({ units: 30_000 }), memoIx(memo, lookout.publicKey));
  const signature = await sendAndConfirmTransaction(conn, tx, [lookout], { commitment: "confirmed" });
  const st = await conn.getSignatureStatus(signature);
  commits.push({ date, root, signature, cluster: CLUSTER, memo, slot: st.value?.slot, at: Date.now(), boardAt: board.at, leaves: leaves.length, archive: archiveKey } as Commit & { archive: string });
  await store.putJSON("record/commits.json", commits);
  log(`committed ${memo}\n  https://explorer.solana.com/tx/${signature}?cluster=devnet`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
