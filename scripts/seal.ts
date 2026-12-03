// Seal a consistent board into the repository so `npm run reproduce` passes on a fresh clone. The live board cannot be copied
// as is (the 5-minute jobs keep rewriting the inputs after the last rating), so this copies the RAW inputs, Jupiter curves,
// universe and record files from the live bucket into data/store, then re-rates them locally (no network) at that instant:
// the board, markets and Merkle leaves in data/store are then exactly what those inputs produce. Commit data/store afterwards.
// Usage: STORE=gcs GCS_BUCKET=tinderbox-board-1948 npx tsx scripts/seal.ts
import "../worker/env";
import { execSync } from "node:child_process";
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
  await Promise.all(["universe/latest.json", "record/commits.json", "record/prereg.json", "record/prereg-addendum.json", "record/prereg-addendum-2.json", "record/prereg-addendum-3.json", "record/prereg-addendum-4.json", "record/prereg-addendum-5.json", "record/prereg-addendum-6.json", "record/prereg-addendum-7.json", "record/liq-check.json", "record/forward.json", "record/cgkey.json", "cases/fight-20261203.json"].map(copy));
  const coins = [...board.slats.map((s) => s.coin), ...(board.anchors ?? []).map((a) => a.coin)];
  for (const coin of coins) await Promise.all([`inputs/${coin}.json`, `curves/${coin}.json`, `rating/hist/${coin}.json`].map(copy));
  // stale local files of markets that are no longer on the board
  const ids = new Set(coins);
  for (const dir of ["markets", "inputs", "curves"]) {
    for (const f of await fs.readdir(path.join(ROOT, dir)).catch(() => [])) {
      if (f.endsWith(".json") && !ids.has(f.slice(0, -5))) await fs.rm(path.join(ROOT, dir, f));
    }
  }
  // re-rate the copied inputs against the local store, at this instant
  execSync("npx tsx worker/rate.ts", { stdio: "inherit", env: { ...process.env, STORE: "local", GCS_BUCKET: "" } });
  const sealed = JSON.parse(await fs.readFile(path.join(ROOT, "board", "latest.json"), "utf8")) as Board;
  console.log(`sealed board ${new Date(sealed.at).toISOString()} (${sealed.version}), ${sealed.slats.length} markets, root ${sealed.merkle.root.slice(0, 16)}…`);
}
main().catch((e) => { console.error(e); process.exit(1); });
