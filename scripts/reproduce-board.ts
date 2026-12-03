// Reproduce today's board from stored data, with no network calls.
//   1. Re-run model v1 on each market's stored inputs and compare k and class on both sides, all scenarios.
//   2. Rebuild each market from its RAW stored inputs and Jupiter curves (no network) and compare the rating.
//   3. Rebuild the Merkle leaves from the market files and check the root against board/latest.json.
// Usage: npm run reproduce
import "../worker/env";
import { createHash } from "node:crypto";
import { getStore } from "../src/lib/store";
import { rateSide } from "../src/lib/model/model";
import { merkleRoot } from "../src/lib/model/merkle";
import { SCENARIOS, type ScenarioId, type Side } from "../src/lib/model/params";
import { leafFor } from "../src/lib/leaf";
import { buildMarket, type StoredCurves, type StoredInputs } from "../src/lib/build";
import type { HistPoint } from "../src/lib/smooth";
import type { Board, MarketFile } from "../src/lib/types";

const nodeHash = async (d: Uint8Array) => new Uint8Array(createHash("sha256").update(d).digest());
const close = (a: number, b: number) => (Number.isFinite(a) && Number.isFinite(b) ? Math.abs(a - b) <= 1e-3 * Math.max(1, Math.abs(b)) : a === b);

async function main() {
  const store = getStore();
  const board = await store.getJSON<Board>("board/latest.json");
  if (!board) throw new Error("No board yet: run npm run scan, npm run ladders and npm run rate.");
  const uni = await store.getJSON<{ folds: string[] }>("universe/latest.json");
  let rebuilt = 0;
  let checks = 0;
  const bad: string[] = [];
  const markets: MarketFile[] = [];
  for (const slat of board.slats) {
    const m = await store.getJSON<MarketFile>(`markets/${slat.coin}.json`);
    if (!m) {
      bad.push(`${slat.coin}: market file missing`);
      continue;
    }
    markets.push(m);
    // rebuild from the raw inputs and ladder, as the rater did, at the same instant
    const raw = await store.getJSON<StoredInputs>(`inputs/${slat.coin}.json`);
    const cur = await store.getJSON<StoredCurves>(`curves/${slat.coin}.json`);
    if (raw) {
      const hist = (await store.getJSON<HistPoint[]>(`rating/hist/${slat.coin}.json`)) ?? [];
      const re = buildMarket(raw, cur, m.at, uni?.folds ?? [], hist);
      rebuilt++;
      if (re.slat.worst.cls !== slat.worst.cls || !close(re.slat.worst.k, slat.worst.k) || !!re.slat.cannotRate !== !!slat.cannotRate) bad.push(`${slat.symbol}: rebuilt from raw inputs ${re.slat.worst.cls} k=${re.slat.worst.k}, stored ${slat.worst.cls} k=${slat.worst.k}`);
    }
    for (const side of ["up", "down"] as Side[]) {
      for (const sc of Object.keys(SCENARIOS) as ScenarioId[]) {
        const r = rateSide(m.inputs, side, m.params?.[sc] ?? SCENARIOS[sc]);
        const want = slat[side][sc];
        checks++;
        if (r.cls !== want.cls || !close(r.k, want.k)) bad.push(`${slat.symbol} ${side} ${sc}: stored ${want.cls} k=${want.k}, recomputed ${r.cls} k=${r.k.toFixed(4)}`);
      }
    }
  }
  const leaves = markets.filter((m) => !m.slat.cannotRate).map(leafFor).sort((a, b) => a.coin.localeCompare(b.coin));
  const mk = await merkleRoot(leaves, nodeHash);
  const rootOk = mk.root === board.merkle.root;
  console.log(`board ${new Date(board.at).toISOString()}  model ${board.version}  markets ${markets.length}  ${checks} model checks on stored inputs, ${rebuilt} markets rebuilt from raw inputs, ${bad.length} differences`);
  console.log(`root  stored     ${board.merkle.root}`);
  console.log(`root  recomputed ${mk.root}  ${rootOk ? "MATCH" : "MISMATCH"}`);
  for (const b of bad.slice(0, 20)) console.log(`  differs: ${b}`);
  if (bad.length || !rootOk) process.exit(1);
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
