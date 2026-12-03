// Before and after: the sealed v1.3 board's inputs (Dec 3 11:21 UTC, copied to data/cases/before-v14) rated by the stored v1.3 result and by the current model.
// Reproduces the table in docs/PREREGISTRATION-ADDENDUM-3.md. Usage: npx tsx scripts/compare-versions.ts [coin,coin,...]
import { readFileSync } from "node:fs";
import { buildMarket } from "../src/lib/build";

const dir = "data/cases/before-v14";
const coins = (process.argv[2] ?? "fight-2,solana,soon-2,stonk-3,doublezero,kamino").split(",");
const uni = JSON.parse(readFileSync(dir + "/universe.json", "utf8"));
const rd = (f: string) => JSON.parse(readFileSync(dir + "/" + f + ".json", "utf8"));
const f = (x: { cls: string; k: number; spark: number; q: number }) => `${x.cls} k ${x.k.toFixed(2)} (spark $${Math.round(x.spark).toLocaleString("en-US")}, Q $${Math.round(x.q).toLocaleString("en-US")})`;
console.log("market | v1.3 (stored) | v1.4 (rebuilt) | v1.4 path | coverage | rated");
for (const id of coins) {
  const s = rd("inputs-" + id), old = rd("markets-" + id);
  let c = null;
  try { c = rd("curves-" + id); } catch { /* no ladder */ }
  const m = buildMarket(s, c, old.at, uni.folds);
  const w = old.slat.worst, n = m.slat.worst;
  console.log([id, `${w.side} ${f(w)}`, `${n.side} ${f(n)}`, `${n.path} (spot ${n.kSpot}, perp ${n.kPerp}, index ${n.kIndex} ${n.indexVenue ?? ""} via ${n.indexLeg ?? ""})`, `${Math.round((m.slat.coverage?.tracedShare ?? 0) * 100)}%`, m.slat.cannotRate ? "Cannot rate" : "rated"].join(" | "));
}
