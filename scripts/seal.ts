// Seal a consistent board into the repository so `npm run reproduce` passes on a fresh clone: copy the latest board,
// leaves, universe, calibration summary, every market file with its raw inputs and Jupiter curves, and the record files
// (daily roots, pre-registration, addenda) from the live bucket into data/store, and drop local market, input and curve
// files that are not part of that board. Run it right after a rating pass, then commit data/store.
// Usage: STORE=gcs GCS_BUCKET=tinderbox-board-1948 npx tsx scripts/seal.ts
import "../worker/env";
import { promises as fs } from "node:fs";
import path from "node:path";
import { getStore } from "../src/lib/store";
import type { Board } from "../src/lib/types";

const ROOT = path.join(process.env.TINDERBOX_ROOT || process.cwd(), "data", "store");
async function put(key: string, value: unknown) {
  const f = path.join(ROOT, key);
  await fs.mkdir(path.dirname(f), { recursive: true });
  await fs.writeFile(f, JSON.stringify(value, null, 1));
}
async function main() {
  if (process.env.STORE !== "gcs") throw new Error("run with STORE=gcs: this copies the live bucket into data/store");
  const live = getStore();
  const board = await live.getJSON<Board>("board/latest.json");
  if (!board) throw new Error("no board in the bucket");
  const keep = new Set<string>();
  const copy = async (key: string) => {
    const v = await live.getJSON(key);
    if (v == null) return false;
    await put(key, v);
    keep.add(key);
    return true;
  };
  await Promise.all(["board/latest.json", "board/leaves-latest.json", "universe/latest.json", "calibration/summary.json", "record/commits.json", "record/prereg.json", "record/prereg-addendum.json", "record/prereg-addendum-2.json", "record/forward.json", "record/cgkey.json"].map(copy));
  for (const s of board.slats) await Promise.all([`markets/${s.coin}.json`, `inputs/${s.coin}.json`, `curves/${s.coin}.json`].map(copy));
  // stale local files of markets that are no longer on the board
  for (const dir of ["markets", "inputs", "curves"]) {
    for (const f of await fs.readdir(path.join(ROOT, dir)).catch(() => [])) {
      if (f.endsWith(".json") && !keep.has(`${dir}/${f}`)) await fs.rm(path.join(ROOT, dir, f));
    }
  }
  console.log(`sealed board ${new Date(board.at).toISOString()} (${board.version}), ${board.slats.length} markets, root ${board.merkle.root.slice(0, 16)}…`);
}
main().catch((e) => { console.error(e); process.exit(1); });
