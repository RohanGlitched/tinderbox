// Commit a sealed board's Merkle root on chain after the fact. A sealed board is one copied into the repository by scripts/seal.ts; its root was not on
// chain when it was rated, so the commit is marked `sealed: true` (the page and API must say the memo came after the rating, not before it).
// Usage: STORE=gcs GCS_BUCKET=... npx tsx scripts/commit-sealed.ts <leaves.json> <boardAtMs> <date> [--send]
// Without --send it only recomputes and prints the root. Writes record/commits.json in the live store and, when LOCAL_ALSO=1, in data/store.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { getStore } from "../src/lib/store";
import { merkleRoot } from "../src/lib/model/merkle";
import { memoOnly } from "../worker/commit";
import { cluster, explorerTx } from "../src/lib/solana-actions";
import type { Commit } from "../src/lib/data";

const nodeHash = async (d: Uint8Array) => new Uint8Array(createHash("sha256").update(d).digest());

async function main() {
  const [file, boardAtS, date] = process.argv.slice(2);
  if (!file || !boardAtS || !date) throw new Error("usage: commit-sealed.ts <leaves.json> <boardAtMs> <date> [--send]");
  const leaves = JSON.parse(readFileSync(file, "utf8")) as unknown[];
  const { root } = await merkleRoot(leaves, nodeHash);
  console.log("root", root);
  if (!process.argv.includes("--send")) return;
  const store = getStore();
  const commits = (await store.getJSON<Commit[]>("record/commits.json")) ?? [];
  if (commits.some((c) => c.root === root)) throw new Error("already committed");
  const boardAt = Number(boardAtS);
  const memo = `tinderbox:v1:${date}:${root}`;
  const { signature, slot } = await memoOnly(memo);
  const archive = `record/boards/${date}-${new Date(boardAt).toISOString().slice(11, 16).replace(":", "")}-sealed.json`;
  await store.putJSON(archive, { at: boardAt, root, leaves });
  const c = { date, root, signature, cluster: cluster(), memo, slot, at: Date.now(), boardAt, leaves: leaves.length, archive, sealed: true };
  commits.push(c as Commit);
  await store.putJSON("record/commits.json", commits);
  console.log(`committed ${memo}\n  ${explorerTx(signature)}`);
}
main().catch((e) => { console.error(e.message); process.exit(1); });
