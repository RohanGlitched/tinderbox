// Retrospective check of the frozen v1.3 ranking against what the stored history shows, and against two simple baselines.
// WHAT THIS IS: a descriptive, cross-sectional check. For each rated market it takes today's v1.3 k and asks whether
// high-k markets are the ones that had violent hours in the last 14 days of Coingecko hourly prices (stored with the
// inputs). It is NOT a forecast test: today's OI and depth are not the OI and depth of those 14 days (Coingecko keeps no
// OI history), so the ranking is scored against a past it was not built from. The forward test (docs/PREREGISTRATION.md
// and its addenda) is the real out-of-sample test. Baselines: OI over 2% depth, and 14-day realised hourly volatility.
// Usage: STORE=gcs GCS_BUCKET=... npx tsx scripts/retrospective.ts
import "../worker/env";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { getStore } from "../src/lib/store";
import { auc } from "../src/lib/forward";
import type { Board, MarketFile } from "../src/lib/types";

const rank = (a: number[]) => {
  const idx = a.map((v, i) => [v, i] as const).sort((x, y) => x[0] - y[0]);
  const r = new Array(a.length).fill(0);
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return r;
};
const pearson = (x: number[], y: number[]) => {
  const n = x.length, mx = x.reduce((a, b) => a + b, 0) / n, my = y.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) (sxy += (x[i] - mx) * (y[i] - my), sxx += (x[i] - mx) ** 2, syy += (y[i] - my) ** 2);
  return sxy / Math.sqrt(sxx * syy);
};
const spearman = (x: number[], y: number[]) => pearson(rank(x), rank(y));
function rng(a: number) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function boot(n: number, stat: (idx: number[]) => number, draws = 2000) {
  const r = rng(20261203), out: number[] = [];
  for (let b = 0; b < draws; b++) { const idx = Array.from({ length: n }, () => Math.floor(r() * n)); const v = stat(idx); if (Number.isFinite(v)) out.push(v); }
  out.sort((a, b) => a - b);
  return out.length > 50 ? { lo: out[Math.floor(0.025 * out.length)], hi: out[Math.floor(0.975 * out.length) - 1] } : { lo: NaN, hi: NaN };
}

async function main() {
  const store = getStore();
  const board = await store.getJSON<Board>("board/latest.json");
  if (!board) throw new Error("no board");
  const rows: { coin: string; symbol: string; k: number; oiDepth: number; vol14: number; hardHours: number; dirHard: number; hasHard: number; hasDir: number; cls: string }[] = [];
  for (const sl of board.slats) {
    if (sl.cannotRate) continue;
    const m = await store.getJSON<MarketFile>(`markets/${sl.coin}.json`);
    if (!m) continue;
    const e = m.inputs.entry.filter((x) => x.v > 0 || true);
    // hourly points only (the appended live point has v = 0 and is not on the hour grid)
    const hourly = e.filter((x) => x.v > 0);
    if (hourly.length < 200) continue;
    let sq = 0, n = 0, hard = 0, dir = 0;
    for (let i = 1; i < hourly.length; i++) {
      if (hourly[i].t - hourly[i - 1].t > 90 * 60_000) continue;
      const r = hourly[i].p / hourly[i - 1].p - 1;
      sq += Math.log(1 + r) ** 2; n++;
      if (Math.abs(r) >= 0.08) hard++;
      if ((sl.worst.side === "up" && r >= 0.08) || (sl.worst.side === "down" && r <= -0.08)) dir++;
    }
    rows.push({ coin: sl.coin, symbol: sl.symbol, k: sl.worst.k, oiDepth: (sl.tracedOi ?? sl.oi) / Math.max(sl.worst.firebreak2, 1), vol14: Math.sqrt(sq / n), hardHours: hard, dirHard: dir, hasHard: hard > 0 ? 1 : 0, hasDir: dir > 0 ? 1 : 0, cls: sl.worst.cls });
  }
  const N = rows.length;
  const col = (k: keyof (typeof rows)[number]) => rows.map((r) => r[k] as number);
  const out: Record<string, unknown> = { at: new Date().toISOString(), model: board.version, boardAt: new Date(board.at).toISOString(), markets: N, window: "14 days of Coingecko hourly prices", note: "Descriptive, cross-sectional, in-sample for the inputs; not a forecast test (see the script header)." };
  const events = ["hasHard", "hasDir"] as const;
  const scores = { k: col("k"), oiDepth: col("oiDepth"), vol14: col("vol14") };
  const res: Record<string, unknown> = {};
  for (const ev of events) {
    const y = col(ev);
    const pos = y.reduce((a, b) => a + b, 0);
    const per: Record<string, unknown> = { events: pos, nonEvents: N - pos };
    for (const [name, s] of Object.entries(scores)) {
      const a = pos >= 1 && N - pos >= 1 ? auc(s, y) : NaN;
      const ci = boot(N, (idx) => { const yy = idx.map((i) => y[i]); const p = yy.reduce((a, b) => a + b, 0); return p >= 1 && idx.length - p >= 1 ? auc(idx.map((i) => s[i]), yy) : NaN; });
      per[`auc_${name}`] = { auc: a, ...ci };
    }
    const d = boot(N, (idx) => { const yy = idx.map((i) => y[i]); const p = yy.reduce((a, b) => a + b, 0); return p >= 1 && idx.length - p >= 1 ? auc(idx.map((i) => scores.k[i]), yy) - auc(idx.map((i) => scores.vol14[i]), yy) : NaN; });
    per.aucKMinusVol = { est: pos >= 1 && N - pos >= 1 ? auc(scores.k, y) - auc(scores.vol14, y) : NaN, ...d };
    res[ev] = per;
  }
  out.events = res;
  const hh = col("hardHours");
  out.spearman = {
    k_vs_hardHours: { rho: spearman(scores.k, hh), ...boot(N, (i) => spearman(i.map((j) => scores.k[j]), i.map((j) => hh[j]))) },
    oiDepth_vs_hardHours: { rho: spearman(scores.oiDepth, hh), ...boot(N, (i) => spearman(i.map((j) => scores.oiDepth[j]), i.map((j) => hh[j]))) },
    vol14_vs_hardHours: { rho: spearman(scores.vol14, hh), ...boot(N, (i) => spearman(i.map((j) => scores.vol14[j]), i.map((j) => hh[j]))) },
    k_vs_vol14: { rho: spearman(scores.k, scores.vol14) },
  };
  out.byClass = ["extreme", "veryhigh", "high", "moderate", "low"].map((c) => { const r = rows.filter((x) => x.cls === c); return { cls: c, n: r.length, withHardHour: r.filter((x) => x.hasHard).length, medianVol14: r.length ? [...r].sort((a, b) => a.vol14 - b.vol14)[Math.floor(r.length / 2)].vol14 : null }; });
  out.rows = rows;
  const file = path.join(process.env.TINDERBOX_ROOT!, "data", "evidence", `retrospective-${new Date().toISOString().slice(0, 10)}.json`);
  writeFileSync(file, JSON.stringify(out, null, 1));
  const f = (x: unknown) => JSON.stringify(x, (_, v) => (typeof v === "number" ? Math.round(v * 1000) / 1000 : v));
  console.log(f({ markets: N, events: res, spearman: out.spearman, byClass: out.byClass }));
}
main().catch((e) => { console.error(e); process.exit(1); });
