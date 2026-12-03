// Re-verify every Merkle root in record/commits.json against its stored archive: load the archive with the same loader
// /api/v1/record uses (store key = commit.archive), recompute the root with sha256 (as worker/commit.ts does) and compare.
// Usage: npx tsx scripts/verify-roots.ts   (STORE=gcs GCS_BUCKET=... to check the live bucket)
import { createHash } from "node:crypto";
import { getStore } from "../src/lib/store";
import { merkleRoot } from "../src/lib/model/merkle";
import { isArchiveKey } from "../src/lib/archive";
import type { Commit } from "../src/lib/data";

const nodeHash = async (d: Uint8Array) => new Uint8Array(createHash("sha256").update(d).digest());

async function main() {
  const store = getStore();
  const commits = (await store.getJSON<(Commit & { archive?: string; sealed?: boolean })[]>("record/commits.json")) ?? [];
  let bad = 0;
  for (const c of commits) {
    if (!c.archive || !isArchiveKey(c.archive)) { console.log(`FAIL ${c.root.slice(0, 16)}  archive key not served by the route: ${c.archive}`); bad++; continue; }
    const rec = await store.getJSON<{ at: number; root: string; leaves: unknown[] }>(c.archive);
    if (!rec) { console.log(`FAIL ${c.root.slice(0, 16)}  archive missing: ${c.archive}`); bad++; continue; }
    const { root } = await merkleRoot(rec.leaves, nodeHash);
    const ok = root === c.root && rec.root === c.root;
    if (!ok) bad++;
    console.log(`${ok ? "OK  " : "FAIL"} ${c.root.slice(0, 16)}…  ${c.archive}  leaves=${rec.leaves.length}${c.sealed ? "  sealed" : ""}${ok ? "" : `  recomputed ${root.slice(0, 16)}… archive-root ${rec.root.slice(0, 16)}…`}`);
  }
  console.log(`${commits.length - bad}/${commits.length} roots verified`);
  if (bad) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
