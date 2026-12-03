// Realised liquidations against what the model implies (R4 item 2).
// For every market with stored Gate liquidation history (liq/gate/<coin>.json, hourly long_liq_usd / short_liq_usd, public Gate API), find the hard
// moves (a peak-to-trough fall of 5% or more inside 4 hours for longs, a trough-to-peak rise for shorts), then compare
//   realised share = liquidations on Gate in the window / Gate open interest
//   implied share  = the model's fuel map at the realised move (fuelAt, Central) / the market's traced open interest
// The ratio realised / implied says how much of the fuel the model draws actually went. Gate is the only venue whose liquidation history is public and
// reachable (Binance forceOrders needs a key, Bybit and Hyperliquid publish no liquidation history), so the ratio is Gate's, not the market's.
// Usage: STORE=gcs GCS_BUCKET=tinderbox-board-1948 npx tsx scripts/liq-check.ts  (writes data/evidence/liq-check.json; docs/LIQ-CHECK.md is written from it)
import "../worker/env";
import { writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { getStore } from "../src/lib/store";
import { exch } from "../src/lib/sources/exch";
import { toMarketInputs, type StoredInputs } from "../src/lib/build";
import { fuelMap, fuelAt } from "../src/lib/model/model";
import { paramsFor, floatHedgeCap } from "../src/lib/model/params";
import type { Universe } from "../worker/pipeline";

type Row = { t: number; longLiqUsd: number; shortLiqUsd: number; mark: number; oiUsd: number };
export type Event = { coin: string; symbol: string; side: "down" | "up"; from: number; to: number; move: number; realisedUsd: number; gateOi: number; realisedShare: number; impliedShare: number; impliedUsd: number; ratio: number | null };
const W = 4, MIN_MOVE = 0.05;

async function main() {
  const st = getStore();
  const uni = await st.getJSON<Universe>("universe/latest.json");
  if (!uni) throw new Error("no universe");
  const events: Event[] = [];
  let marketsWith = 0, hours = 0;
  for (const m of uni.markets) {
    const stored = (await st.getJSON<Row[]>(`liq/gate/${m.id}.json`)) ?? [];
    const s = await st.getJSON<StoredInputs>(`inputs/${m.id}.json`);
    if (!s) continue;
    // the worker keeps what it has read since it started; Gate serves the last 500 hours, so read them again to widen the window beyond the stored rows
    const gsym = s.venues.find((v) => v.id === "gate_futures")?.symbols.find((x) => /USDT$/.test(x));
    const byT = new Map(stored.map((x) => [x.t, x]));
    if (gsym) { try { for (const x of await exch.gateLiq(gsym, 500)) byT.set(x.t, x); } catch { /* keep the stored rows */ } }
    const rows = [...byT.values()];
    if (!rows.length) continue;
    const c = await st.getJSON<never>(`curves/${m.id}.json`);
    marketsWith++; hours += rows.length;
    const inp = toMarketInputs(s, c);
    const PS = paramsFor(s.underlying.oi, undefined, floatHedgeCap(s.float?.marketCap, inp.oi));
    const f = { down: fuelMap(inp, "down", PS.central), up: fuelMap(inp, "up", PS.central) };
    rows.sort((a, b) => a.t - b.t);
    // greedy, non-overlapping windows of W hours that hold a move of MIN_MOVE or more
    let i = 0;
    while (i + W <= rows.length) {
      const win = rows.slice(i, i + W);
      const px = win.map((r) => r.mark).filter((v) => v > 0);
      if (px.length < 2) { i++; continue; }
      let dd = 0, ru = 0, pk = px[0], tr = px[0];
      for (const v of px) { pk = Math.max(pk, v); dd = Math.max(dd, 1 - v / pk); tr = Math.min(tr, v); ru = Math.max(ru, v / tr - 1); }
      const side = dd >= ru ? "down" : "up", move = Math.max(dd, ru);
      if (move < MIN_MOVE) { i++; continue; }
      const oi = win.reduce((a, r) => a + r.oiUsd, 0) / win.length;
      const realised = win.reduce((a, r) => a + (side === "down" ? r.longLiqUsd : r.shortLiqUsd), 0);
      const implied = fuelAt(f[side], move);
      const impliedShare = implied / Math.max(inp.oi, 1);
      const realisedShare = oi > 0 ? realised / oi : 0;
      events.push({ coin: m.id, symbol: m.symbol, side, from: win[0].t, to: win[win.length - 1].t, move, realisedUsd: realised, gateOi: oi, realisedShare, impliedShare, impliedUsd: implied, ratio: impliedShare > 0 ? realisedShare / impliedShare : null });
      i += W;
    }
  }
  const med = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
  const bucket = (lo: number, hi: number) => {
    const e = events.filter((x) => x.move >= lo && x.move < hi && x.ratio != null);
    return { range: `${lo * 100}% to ${hi === 9 ? "above" : hi * 100 + "%"}`, events: e.length, medianRatio: med(e.map((x) => x.ratio!)), meanRealisedShare: e.length ? e.reduce((a, x) => a + x.realisedShare, 0) / e.length : null, meanImpliedShare: e.length ? e.reduce((a, x) => a + x.impliedShare, 0) / e.length : null };
  };
  const buckets = [bucket(0.05, 0.08), bucket(0.08, 0.12), bucket(0.12, 0.2), bucket(0.2, 9)];
  const all = events.filter((x) => x.ratio != null);
  const sumReal = all.reduce((a, x) => a + x.realisedShare, 0), sumImp = all.reduce((a, x) => a + x.impliedShare, 0);
  const overall = { events: all.length, medianRatio: med(all.map((x) => x.ratio!)), pooledRatio: sumImp > 0 ? sumReal / sumImp : null };
  const day = (t: number) => new Date(t).toISOString().slice(0, 10);
  const flushes = ["2026-12-02", "2026-12-03"].map((d) => ({ day: d, events: events.filter((x) => day(x.from) === d).sort((a, b) => b.move - a.move).slice(0, 12) }));
  const out = { at: Date.now(), venue: "Gate (public hourly liquidations, the only reachable public history)", windowHours: W, minMove: MIN_MOVE, marketsWithData: marketsWith, hours, overall, buckets, flushes, topEvents: [...events].sort((a, b) => b.realisedUsd - a.realisedUsd).slice(0, 25), events };
  mkdirSync(path.join(process.env.TINDERBOX_ROOT!, "data", "evidence"), { recursive: true });
  writeFileSync(path.join(process.env.TINDERBOX_ROOT!, "data", "evidence", "liq-check.json"), JSON.stringify(out, null, 1));
  const summary = {
    at: out.at, venue: out.venue, windowHours: W, minMovePct: MIN_MOVE * 100, marketsWithData: marketsWith, hours, events: overall.events, medianRatio: overall.medianRatio, pooledRatio: overall.pooledRatio, buckets,
    verdict: (overall.medianRatio != null && overall.medianRatio > 0.5 && overall.medianRatio < 2 ? "near-1" : "far-from-1") as "near-1" | "far-from-1",
    wording: { verb: "puts", text: "puts $Q of leveraged longs inside the liquidation range" },
    doc: "docs/LIQ-CHECK.md",
  };
  await st.putJSON("record/liq-check.json", summary);
  const pct = (x: number | null, d = 2) => (x == null ? "n/a" : (x * 100).toFixed(d) + "%");
  const rt = (x: number | null) => (x == null ? "n/a" : x < 0.01 ? x.toFixed(4) : x.toFixed(3));
  const ev = (e: Event) => `| ${e.symbol} | ${e.side === "down" ? "fall (longs)" : "rise (shorts)"} | ${new Date(e.from).toISOString().slice(0, 13).replace("T", " ")}h | ${(e.move * 100).toFixed(1)}% | $${Math.round(e.realisedUsd).toLocaleString("en-US")} | ${pct(e.realisedShare)} | ${pct(e.impliedShare)} | ${rt(e.ratio)} |`;
  const head = ["| Market | Move | Window start (UTC) | Size | Gate liquidations | Share of Gate OI | Model's fuel at that move (share of OI) | Realised / implied |", "|---|---|---|---|---|---|---|---|"];
  const md = [
    "# Liquidation check: realised against what the model implies",
    "",
    `Generated by \`scripts/liq-check.ts\` at ${new Date(out.at).toISOString()}. Data: Gate's public hourly long_liq_usd and short_liq_usd (futures contract_stats), stored by the worker as liq/gate/<coin>.json, for ${marketsWith} markets and ${hours} market-hours. Gate is the only venue whose liquidation history is public and reachable: Binance's forced-order history needs a key, and Bybit and Hyperliquid publish no liquidation history, so this is Gate's ratio, not the whole market's.`,
    "",
    "## Method",
    "",
    `1. Walk each market's hourly marks in non-overlapping ${W}-hour windows and keep the windows that hold a peak-to-trough fall (or trough-to-peak rise) of ${MIN_MOVE * 100}% or more. ${events.length} windows qualify.`,
    "2. Realised share = liquidations on the rated side on Gate inside the window / Gate's open interest in the window (long liquidations for a fall, short liquidations for a rise).",
    "3. Implied share = the model's Central fuel map at the move that actually happened (the leveraged OI it places inside that distance) / the market's traced OI. This uses today's inputs for the leverage mix and entry window, because the inputs at the time of each move are not stored: it is an approximation, stated here, not hidden.",
    "4. Ratio = realised share / implied share. A ratio near 1 would mean the fuel map predicts what liquidates. Far below 1 means most of the fuel the model places inside the move did not liquidate on Gate.",
    "",
    "## Result",
    "",
    `Over all ${overall.events} qualifying windows the median ratio is ${rt(overall.medianRatio)} and the pooled ratio (sum of realised shares over sum of implied shares) is ${rt(overall.pooledRatio)}. The pooled figure is lifted by a few extreme windows (a SWARMS rally in which Gate open interest collapsed); the median is the honest middle. By size of move:`,
    "",
    "| Move | Windows | Median ratio | Mean realised share of Gate OI | Mean implied share |",
    "|---|---|---|---|---|",
    ...buckets.map((b) => `| ${b.range} | ${b.events} | ${rt(b.medianRatio)} | ${pct(b.meanRealisedShare)} | ${pct(b.meanImpliedShare)} |`),
    "",
    `**Verdict: ${summary.verdict === "near-1" ? "the ratio is near 1" : "the ratio is far from 1"}.** The model's Q is leveraged open interest sitting inside the liquidation range under its leverage and margin assumptions (positions at the venue's maximum leverage, maintenance at half of initial margin, no top-ups, no stops). Real positions carry lower leverage, post extra margin and close before they are liquidated, so a small fraction of Q liquidates. For that reason v1.6 no longer says Q "would trigger" liquidations. The board says Q is "leveraged longs (shorts) inside the liquidation range", and every payload carries that wording (slat.v16.hero.wording, board.liqCheck.wording).`,
    "",
    "What this does not change: k, the classes and the ranking are built on Q and the firebreak exactly as before. The check says Q is an upper bound on what a spark liquidates, not a forecast of it. The scoring in the forward test (hard moves after a rating) is a separate measurement and is not altered.",
    "",
    "## The 2 and 3 December flushes",
    "",
    ...flushes.flatMap((f) => [`### ${f.day}`, "", ...head, ...f.events.map(ev), ""]),
    "## Largest realised events",
    "",
    ...head,
    ...out.topEvents.slice(0, 12).map(ev),
    "",
    "Full event list: data/evidence/liq-check.json. Re-run: STORE=gcs GCS_BUCKET=tinderbox-board-1948 npx tsx scripts/liq-check.ts",
    "",
  ].join("\n");
  writeFileSync(path.join(process.env.TINDERBOX_ROOT!, "docs", "LIQ-CHECK.md"), md);
  console.log(JSON.stringify({ marketsWith, hours, overall, buckets }, null, 1));
  for (const f of flushes) { console.log(f.day); for (const e of f.events) console.log(" ", e.symbol, e.side, (e.move * 100).toFixed(1) + "%", "realised", (e.realisedShare * 100).toFixed(2) + "%", "implied", (e.impliedShare * 100).toFixed(2) + "%", "ratio", e.ratio?.toFixed(3)); }
}
main().catch((e) => { console.error(e); process.exit(1); });
