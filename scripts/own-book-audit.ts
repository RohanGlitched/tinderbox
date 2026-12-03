// v1.6 book audit: for every rated market, read each reachable exchange's OWN public spot book and compare it with Coingecko's +-2% figure
// (the one the rating used through v1.5), then re-rate with the own books applied. Read-only on the store.
// Usage: STORE=gcs GCS_BUCKET=tinderbox-board-1948 npx tsx scripts/own-book-audit.ts   (writes data/evidence/own-book-audit-<date>.json)
import "../worker/env";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { getStore } from "../src/lib/store";
import { buildMarket, type StoredInputs } from "../src/lib/build";
import { spotOwn } from "../src/lib/sources/exch";
import type { Universe } from "../worker/pipeline";

async function main() {
  const st = getStore();
  const uni = await st.getJSON<Universe>("universe/latest.json");
  if (!uni) throw new Error("no universe");
  const out: unknown[] = [];
  const table: string[] = [];
  for (const m of uni.markets) {
    const s = await st.getJSON<StoredInputs>(`inputs/${m.id}.json`);
    if (!s) continue;
    const c = await st.getJSON<never>(`curves/${m.id}.json`);
    const live = await st.getJSON<{ slat: { worst: { side: string; k: number; cls: string; path?: string } } }>(`markets/${m.id}.json`); // the stored v1.5 rating
    const twinOnly = buildMarket(JSON.parse(JSON.stringify(s)), c, Date.now(), uni.folds); // twin rule fixed, no own books
    const after = JSON.parse(JSON.stringify(s)) as StoredInputs;
    const rows: unknown[] = [];
    for (const v of after.depth.venues ?? []) {
      const f = spotOwn[v.id];
      if (!f) continue;
      const [b, t] = v.pair.split("/");
      try {
        const o = await f(b, t);
        if (!o) continue;
        v.own = o;
        rows.push({ venue: v.id, pair: v.pair, cgUp: Math.round(v.up), cgDown: Math.round(v.down), ownUp: Math.round(o.up), ownDown: Math.round(o.down), reachedUp: o.reachedUp, reachedDown: o.reachedDown, ratioUp: +(o.up / Math.max(v.up, 1)).toFixed(2), ratioDown: +(o.down / Math.max(v.down, 1)).toFixed(2) });
      } catch (e) { rows.push({ venue: v.id, error: (e as Error).message.slice(0, 60) }); }
    }
    const a = buildMarket(after, c, Date.now(), uni.folds);
    const w0 = (live?.slat.worst ?? twinOnly.slat.worst) as { side: string; k: number; cls: string; path?: string }, w1 = a.slat.worst, w05 = twinOnly.slat.worst;
    const row = `${m.symbol.padEnd(8)} v1.5 ${w0.side} k ${w0.k.toFixed(2)} ${w0.cls} (${w0.path})  ->  twin fix k ${w05.k.toFixed(2)} ${w05.cls}  ->  ${w1.side} k ${w1.k.toFixed(2)} ${w1.cls} (${w1.path}); books read ${rows.filter((r) => !(r as { error?: string }).error).length}`;
    table.push(row);
    console.log(row);
    out.push({ id: m.id, symbol: m.symbol, before: { side: w0.side, k: w0.k, cls: w0.cls, path: w0.path }, twinFixOnly: { k: w05.k, cls: w05.cls, path: w05.path }, after: { side: w1.side, k: w1.k, cls: w1.cls, path: w1.path }, books: rows });
  }
  writeFileSync(path.join(process.env.TINDERBOX_ROOT!, "data", "evidence", `own-book-audit-${new Date().toISOString().slice(0, 10)}.json`), JSON.stringify(out, null, 1));
}
main().catch((e) => { console.error(e); process.exit(1); });
