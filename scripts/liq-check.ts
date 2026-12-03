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
import { spearman } from "../src/lib/v16";
import type { Universe } from "../worker/pipeline";

type Row = { t: number; longLiqUsd: number; shortLiqUsd: number; mark: number; oiUsd: number };
export type Event = { coin: string; symbol: string; side: "down" | "up"; from: number; to: number; move: number; realisedUsd: number; gateOi: number; realisedShare: number; impliedShare: number; impliedUsd: number; binanceOiChange?: number | null; ratio: number | null };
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
    // Binance open interest in tokens, hourly (public, read from the Mumbai region): the independent check on deleveraging
    const bsym = s.venues.find((v) => v.id === "binance_futures")?.symbols.find((x) => /USDT$/.test(x));
    let binOi: { t: number; tokens: number }[] = [];
    if (bsym) { try { binOi = await exch.binanceOiHist(bsym, 500); } catch { /* no Binance read for this market */ } }
    const oiAt = (t: number) => { let b: { t: number; tokens: number } | null = null; for (const x of binOi) if (Math.abs(x.t - t) <= 45 * 60_000 && (!b || Math.abs(x.t - t) < Math.abs(b.t - t))) b = x; return b?.tokens ?? null; };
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
      events.push({ coin: m.id, symbol: m.symbol, side, from: win[0].t, to: win[win.length - 1].t, move, realisedUsd: realised, gateOi: oi, realisedShare, impliedShare, impliedUsd: implied, binanceOiChange: (() => { const a = oiAt(win[0].t), z = oiAt(win[0].t + W * 3600_000); return a && z ? z / a - 1 : null; })(), ratio: impliedShare > 0 ? realisedShare / impliedShare : null });
      i += W;
    }
  }
  const med = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
  const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const BUCKETS: [number, number][] = [[0.05, 0.08], [0.08, 0.12], [0.12, 0.2], [0.2, 9]];
  const label = (lo: number, hi: number) => (hi === 9 ? `${lo * 100}% and above` : `${lo * 100}% to ${hi * 100}%`);
  // v1.8 (R6): a 95% bootstrap interval for a Spearman correlation (2,000 resamples of the events, fixed seed), so a small positive value is not read as zero or as skill
  const ciOf = (xs: number[], ys: number[]): [number, number] | null => {
    const n = xs.length;
    if (n < 8) return null;
    let seed = 20261204;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
    const rs: number[] = [];
    for (let d = 0; d < 2000; d++) {
      const bx: number[] = [], by: number[] = [];
      for (let i = 0; i < n; i++) { const j = Math.floor(rnd() * n); bx.push(xs[j]); by.push(ys[j]); }
      const r = spearman(bx, by);
      if (r != null && Number.isFinite(r)) rs.push(r);
    }
    rs.sort((a, b) => a - b);
    return rs.length ? [rs[Math.floor(0.025 * rs.length)], rs[Math.min(rs.length - 1, Math.floor(0.975 * rs.length))]] : null;
  };
  const bucket = (lo: number, hi: number) => {
    const e = events.filter((x) => x.move >= lo && x.move < hi && x.ratio != null);
    const mr = mean(e.map((x) => x.realisedShare)), mi = mean(e.map((x) => x.impliedShare));
    const bin = e.filter((x) => x.binanceOiChange != null);
    return {
      range: label(lo, hi), events: e.length,
      zeroLiqShare: e.length ? e.filter((x) => x.realisedUsd === 0).length / e.length : null,
      medianRealisedShare: med(e.map((x) => x.realisedShare)), meanRealisedShare: mr, meanImpliedShare: mi,
      ratioOfMeans: mr != null && mi ? mr / mi : null, medianRatio: med(e.map((x) => x.ratio!)),
      // within-bucket rank test: does a bigger modelled fuel share go with a bigger realised share among events of the same size?
      spearman: spearman(e.map((x) => x.impliedShare), e.map((x) => x.realisedShare)),
      spearmanCI: ciOf(e.map((x) => x.impliedShare), e.map((x) => x.realisedShare)),
      spearmanBySide: (['up', 'down'] as const).map((sd) => { const f = e.filter((x) => x.side === sd); return { side: sd, events: f.length, spearman: f.length >= 8 ? spearman(f.map((x) => x.impliedShare), f.map((x) => x.realisedShare)) : null }; }),
      binance: { events: bin.length, medianTokenOiChange: med(bin.map((x) => x.binanceOiChange!)), medianRealisedDrop: med(bin.map((x) => Math.max(0, -x.binanceOiChange!))), meanImpliedShare: mean(bin.map((x) => x.impliedShare)), ratioOfMeans: (() => { const d = mean(bin.map((x) => Math.max(0, -x.binanceOiChange!))), i = mean(bin.map((x) => x.impliedShare)); return d != null && i ? d / i : null; })() },
    };
  };
  const buckets = BUCKETS.map(([lo, hi]) => bucket(lo, hi));
  const hard = events.filter((x) => x.move >= 0.12 && x.ratio != null);
  const all = events.filter((x) => x.ratio != null);
  // v1.8 (R6): cuts the pooled ratio hides. A squeeze is a rise (shorts liquidated); a flush is a fall (longs liquidated: the side the hero sentence is about).
  const cut = (e: Event[]) => {
    const b = e.filter((x) => x.binanceOiChange != null);
    const r = e.reduce((a, x) => a + x.realisedShare, 0), i = e.reduce((a, x) => a + x.impliedShare, 0);
    return { events: e.length, coins: new Set(e.map((x) => x.coin)).size, ratioOfMeans: i > 0 ? r / i : null, meanRealisedShare: e.length ? r / e.length : null, meanImpliedShare: e.length ? i / e.length : null, binanceEvents: b.length, binanceMedianTokenOiChange: med(b.map((x) => x.binanceOiChange!)) };
  };
  const bySide = {
    hardFlush: { label: "falls of 12% or more (long flushes)", ...cut(hard.filter((x) => x.side === "down")) },
    hardSqueeze: { label: "rises of 12% or more (short squeezes)", ...cut(hard.filter((x) => x.side === "up")) },
    allFlush: { label: "all falls of 5% or more", ...cut(all.filter((x) => x.side === "down")) },
    allSqueeze: { label: "all rises of 5% or more", ...cut(all.filter((x) => x.side === "up")) },
  };
  const coinCount = new Map<string, { symbol: string; events: number }>();
  for (const x of hard) coinCount.set(x.coin, { symbol: x.symbol, events: (coinCount.get(x.coin)?.events ?? 0) + 1 });
  const byCoin = [...coinCount.values()].sort((a, b) => b.events - a.events);
  const concentration = { hardMoveEvents: hard.length, coins: byCoin.length, top: byCoin.slice(0, 6), topCoinShare: hard.length && byCoin.length ? byCoin[0].events / hard.length : null, topCoinSymbol: byCoin[0]?.symbol ?? null };
  const sumReal = all.reduce((a, x) => a + x.realisedShare, 0), sumImp = all.reduce((a, x) => a + x.impliedShare, 0);
  const hardReal = hard.reduce((a, x) => a + x.realisedShare, 0), hardImp = hard.reduce((a, x) => a + x.impliedShare, 0);
  const overall = { events: all.length, medianRatio: med(all.map((x) => x.ratio!)), pooledRatio: sumImp > 0 ? sumReal / sumImp : null, hardMoveEvents: hard.length, hardMoveRatioOfMeans: hardImp > 0 ? hardReal / hardImp : null, spearmanPooled: spearman(all.map((x) => x.impliedShare), all.map((x) => x.realisedShare)) };
  const day = (t: number) => new Date(t).toISOString().slice(0, 10);
  const flushes = ["2026-12-02", "2026-12-03"].map((d) => ({ day: d, events: events.filter((x) => day(x.from) === d).sort((a, b) => b.move - a.move).slice(0, 12) }));
  const binAll = events.filter((x) => x.binanceOiChange != null);
  const binHard = binAll.filter((x) => x.move >= 0.12);
  const fightFlush = events.find((x) => x.coin === "fight-2" && x.side === "down" && x.move >= 0.2 && day(x.from) === "2026-12-03");
  const binance = {
    source: "Binance futures openInterestHist, 1 h, open interest in tokens (public, no key; read from the Mumbai region)",
    events: binAll.length, hardMoveEvents: binHard.length,
    medianTokenOiChangeHard: med(binHard.map((x) => x.binanceOiChange!)), medianTokenOiChangeAll: med(binAll.map((x) => x.binanceOiChange!)),
    medianImpliedShareHard: med(binHard.map((x) => x.impliedShare)),
    // share of hard moves in which Binance's token OI fell by at least half of what the fuel map says Q would remove
    fellByHalfOfImplied: binHard.length ? binHard.filter((x) => -x.binanceOiChange! >= 0.5 * x.impliedShare).length / binHard.length : null,
    fightFlush: fightFlush ? { from: fightFlush.from, move: fightFlush.move, binanceTokenOiChange: fightFlush.binanceOiChange, impliedShare: fightFlush.impliedShare, gateRealisedShare: fightFlush.realisedShare } : null,
  };
  const out = { at: Date.now(), venue: "Gate (public hourly liquidations) and Binance (token open interest)", windowHours: W, minMove: MIN_MOVE, marketsWithData: marketsWith, hours, overall, buckets, binance, flushes, topEvents: [...events].sort((a, b) => b.realisedUsd - a.realisedUsd).slice(0, 25), events };
  mkdirSync(path.join(process.env.TINDERBOX_ROOT!, "data", "evidence"), { recursive: true });
  writeFileSync(path.join(process.env.TINDERBOX_ROOT!, "data", "evidence", "liq-check.json"), JSON.stringify(out, null, 1));
  const summary = {
    at: out.at, venue: out.venue, windowHours: W, minMovePct: MIN_MOVE * 100, marketsWithData: marketsWith, hours, events: overall.events,
    medianRatio: overall.medianRatio, pooledRatio: overall.pooledRatio, hardMoveEvents: overall.hardMoveEvents, hardMoveRatioOfMeans: overall.hardMoveRatioOfMeans, spearmanPooled: overall.spearmanPooled,
    buckets, binance, bySide, concentration, windows5pct: overall.events,
    verdict: (overall.hardMoveRatioOfMeans != null && overall.hardMoveRatioOfMeans > 0.5 && overall.hardMoveRatioOfMeans < 2 ? "near-1" : "far-from-1") as "near-1" | "far-from-1",
    headline: "",
    whatKIsFor: "k is a rank and a review trigger, not a liquidation estimate. It ranks markets by how little spot moves the price through a modelled share of their leveraged open interest; the forward test from 5 Dec scores that ranking against hard moves. The liquidation check shows Q overstates what liquidates, and that the fuel map does not rank realised liquidations within a move size.",
    wording: { verb: "puts", text: "puts $Q of leveraged longs inside the liquidation range" },
    doc: "docs/LIQ-CHECK.md",
  };
  const pct = (x: number | null | undefined, d = 2) => (x == null ? "n/a" : (x * 100).toFixed(d) + "%");
  const rt = (x: number | null | undefined) => (x == null ? "n/a" : x < 0.01 ? x.toFixed(4) : x.toFixed(2));
  const rho = (x: number | null | undefined) => (x == null ? "n/a" : x.toFixed(2));
  const hardB = buckets.filter((b) => b.range.startsWith("12%") || b.range.startsWith("20%"));
  summary.headline = `On hard moves (12% and above, ${overall.hardMoveEvents} windows) Gate liquidated ${rt(overall.hardMoveRatioOfMeans)} of what the fuel map implies (ratio of means); across all ${overall.events} windows the median ratio is ${rt(overall.medianRatio)}, dominated by small moves. Within a move size the fuel map has no rank skill against realised liquidations (Spearman ${buckets.map((b) => rho(b.spearman)).join(", ")}). Binance token open interest ${binance.medianTokenOiChangeHard == null ? "n/a" : binance.medianTokenOiChangeHard >= 0 ? "rose" : "fell"} ${binance.medianTokenOiChangeHard == null ? "" : Math.abs(binance.medianTokenOiChangeHard * 100).toFixed(1) + "%"} (median) across the ${binance.hardMoveEvents} hard moves (${bySide.hardFlush.events} flushes ${bySide.hardFlush.binanceMedianTokenOiChange == null ? "n/a" : (bySide.hardFlush.binanceMedianTokenOiChange * 100).toFixed(1) + "%"}, ${bySide.hardSqueeze.events} squeezes ${bySide.hardSqueeze.binanceMedianTokenOiChange == null ? "n/a" : (bySide.hardSqueeze.binanceMedianTokenOiChange * 100).toFixed(1) + "%"}): no deleveraging of the size Q implies. On the long flushes, the side the hero is about, realised was ${rt(bySide.hardFlush.ratioOfMeans)} of implied against ${rt(bySide.hardSqueeze.ratioOfMeans)} on squeezes; ${concentration.top[0]?.events ?? 0} of the ${concentration.hardMoveEvents} hard moves are ${concentration.topCoinSymbol}.`;
  void hardB;
  await st.putJSON("record/liq-check.json", summary);
  const ev = (e: Event) => `| ${e.symbol} | ${e.side === "down" ? "fall (longs)" : "rise (shorts)"} | ${new Date(e.from).toISOString().slice(0, 13).replace("T", " ")}h | ${(e.move * 100).toFixed(1)}% | $${Math.round(e.realisedUsd).toLocaleString("en-US")} | ${pct(e.realisedShare)} | ${pct(e.impliedShare)} | ${rt(e.ratio)} | ${e.binanceOiChange == null ? "n/a" : pct(e.binanceOiChange, 1)} |`;
  const head = ["| Market | Move | Window start (UTC) | Size | Gate liquidations | Share of Gate OI | Model's fuel at that move (share of OI) | Realised / implied | Binance token OI change |", "|---|---|---|---|---|---|---|---|---|"];
  const md = [
    "# Liquidation check: realised against what the model implies",
    "",
    `Generated by \`scripts/liq-check.ts\` at ${new Date(out.at).toISOString()}. Two public tapes: Gate's hourly long_liq_usd and short_liq_usd (futures contract_stats; ${marketsWith} markets, ${hours} market-hours, stored by the worker as liq/gate/<coin>.json and re-read from Gate for the last 500 hours) and Binance's futures openInterestHist (open interest in tokens, 1 h; Binance is 60 to 75% of the traced open interest on most markets). Gate is the only venue with a public liquidation history; Binance's forced-order history needs a key and Bybit and Hyperliquid publish none.`,
    "",
    "## What k is for",
    "",
    "**k is a rank and a review trigger, not a liquidation estimate.** It orders markets by how little spot moves the price through a modelled share of their leveraged open interest, and it asks a risk desk to look first where that number is small. This page shows that Q overstates what liquidates by a large factor, and that the fuel map does not rank realised liquidations among moves of the same size. The case for k is the forward test, scored from 5 Dec 00:05 UTC against hard moves, with OI over depth beside it as the baseline.",
    "",
    "## Method",
    "",
    `1. Walk each market's hourly marks in non-overlapping ${W}-hour windows and keep the windows that hold a peak-to-trough fall (or trough-to-peak rise) of ${MIN_MOVE * 100}% or more: ${events.length} windows.`,
    "2. Realised share = liquidations on the rated side on Gate inside the window / Gate's open interest in the window.",
    "3. Implied share = the model's Central fuel map at the move that happened (the leveraged OI it places inside that distance) / the market's traced OI. Today's inputs are used for the leverage mix and entry window, because the inputs at the time of each move are not stored: an approximation, stated here.",
    "4. Binance test: the change in Binance's open interest in tokens across the same window (tokens, so price does not move it), for the markets with a Binance perp. Forced closes remove open interest; new positions add it, so a fall is a ceiling on net deleveraging and no fall is evidence that nothing like Q left.",
    "5. Within-bucket rank test: among windows of the same move size, the Spearman correlation between the fuel map's implied share and the realised share. The pooled correlation mostly reflects move size, which both quantities share.",
    "",
    "## Result by move size",
    "",
    "| Move | Windows | With no Gate liquidation | Median realised share of Gate OI | Mean realised | Mean implied | Realised / implied (ratio of means) | Median ratio | Spearman, implied vs realised | Binance median token OI change | Binance realised drop / implied |",
    "|---|---|---|---|---|---|---|---|---|---|---|",
    ...buckets.map((b) => `| ${b.range} | ${b.events} | ${pct(b.zeroLiqShare, 0)} | ${pct(b.medianRealisedShare, 3)} | ${pct(b.meanRealisedShare)} | ${pct(b.meanImpliedShare)} | ${rt(b.ratioOfMeans)} | ${rt(b.medianRatio)} | ${rho(b.spearman)} | ${b.binance.medianTokenOiChange == null ? "n/a" : pct(b.binance.medianTokenOiChange, 1)} (n ${b.binance.events}) | ${rt(b.binance.ratioOfMeans)} |`),
    "",
    `Pooled over all windows the median ratio is ${rt(overall.medianRatio)} and the pooled ratio is ${rt(overall.pooledRatio)}, but those are dominated by the ${buckets[0].events} windows of 5 to 8%, where ${pct(buckets[0].zeroLiqShare, 0)} had no Gate liquidation at all. The figure to read is the hard-move rows: for moves of 12% and above (${overall.hardMoveEvents} windows) Gate liquidated ${rt(overall.hardMoveRatioOfMeans)} of what the fuel map implies, a factor of ${overall.hardMoveRatioOfMeans ? (1 / overall.hardMoveRatioOfMeans).toFixed(1) : "n/a"} below it. Gate is a small retail venue (a few percent of a market's open interest), so its share is a floor for the market, not the market.`,
    "",
    `**Rank skill.** Within a move size the Spearman correlation between implied and realised share is ${buckets.map((b) => `${rho(b.spearman)} (${b.range}, n ${b.events}${b.spearmanCI ? ", 95% interval " + rho(b.spearmanCI[0]) + " to " + rho(b.spearmanCI[1]) : ""})`).join(", ")}: a weak positive in the 5% to 8% bucket and not distinguishable from zero in the others, no usable skill. The pooled ${rho(overall.spearmanPooled)} is move size. The fuel map is not a ranking of realised liquidations on this tape, and this page does not claim it is.`,
    "",
    `**Binance deleveraging.** Across ${binance.events} windows with a Binance perp (${binance.hardMoveEvents} hard moves) Binance's open interest in tokens ${binance.medianTokenOiChangeAll == null ? "n/a" : binance.medianTokenOiChangeAll >= 0 ? "rose" : "fell"} by a median of ${binance.medianTokenOiChangeAll == null ? "n/a" : pct(Math.abs(binance.medianTokenOiChangeAll), 1)} (hard moves: ${binance.medianTokenOiChangeHard == null ? "n/a" : (binance.medianTokenOiChangeHard >= 0 ? "rose " : "fell ") + pct(Math.abs(binance.medianTokenOiChangeHard), 1)}; long flushes only: ${bySide.hardFlush.binanceMedianTokenOiChange == null ? "n/a" : (bySide.hardFlush.binanceMedianTokenOiChange >= 0 ? "rose " : "fell ") + pct(Math.abs(bySide.hardFlush.binanceMedianTokenOiChange), 1)}, squeezes: ${bySide.hardSqueeze.binanceMedianTokenOiChange == null ? "n/a" : (bySide.hardSqueeze.binanceMedianTokenOiChange >= 0 ? "rose " : "fell ") + pct(Math.abs(bySide.hardSqueeze.binanceMedianTokenOiChange), 1)}), against a median implied share of ${pct(binance.medianImpliedShareHard, 1)} for the hard moves. In ${pct(binance.fellByHalfOfImplied, 0)} of the hard moves did token open interest fall by half of the implied share or more. ${binance.fightFlush ? `FIGHT's 11:00 UTC flush on 3 Dec (${(binance.fightFlush.move * 100).toFixed(1)}% in the window): Binance token open interest changed by ${pct(binance.fightFlush.binanceTokenOiChange, 1)} while the fuel map implied ${pct(binance.fightFlush.impliedShare, 1)} of open interest inside the move.` : ""} This supports one statement: Q is an upper bound on what a spark liquidates, and the position count on the largest venue did not fall by anything like Q.`,
    "",
    "## By side and by coin (what the pooled ratio hides)",
    "",
    "A squeeze is a rise of the price (shorts are liquidated); a flush is a fall (longs are liquidated), which is the side the hero sentence is about.",
    "",
    "| Cut | Windows | Coins | Realised / implied (ratio of means) | Mean realised share | Mean implied share | Binance median token OI change |",
    "|---|---|---|---|---|---|---|",
    ...Object.values(bySide).map((c) => `| ${c.label} | ${c.events} | ${c.coins} | ${rt(c.ratioOfMeans)} | ${pct(c.meanRealisedShare)} | ${pct(c.meanImpliedShare)} | ${c.binanceMedianTokenOiChange == null ? "n/a" : pct(c.binanceMedianTokenOiChange, 1)} (n ${c.binanceEvents}) |`),
    "",
    `Concentration: ${concentration.top[0]?.events ?? 0} of the ${concentration.hardMoveEvents} hard moves (12% and above) are ${concentration.topCoinSymbol}, and only ${concentration.coins} coins appear (${concentration.top.map((c) => c.symbol + " " + c.events).join(", ")}). The hard-move rows are a small sample from few markets; read them as a description of this tape, not an estimate for the board.`,
    "",
    `Rank skill by side inside the 5% to 8% bucket: ${buckets[0].spearmanBySide.map((b) => `${b.side === "up" ? "rises" : "falls"} ${rho(b.spearman)} (n ${b.events})`).join(", ")}; the pooled ${rho(buckets[0].spearman)} (95% bootstrap interval ${buckets[0].spearmanCI ? rho(buckets[0].spearmanCI[0]) + " to " + rho(buckets[0].spearmanCI[1]) : "n/a"}) mixes the two sides.`,
    "",
    "## Wording",
    "",
    "The sentence says Q \"puts $Q of leveraged longs inside the liquidation range\". Q is 10% of the modelled leveraged open interest and the move is solved for; it is a model quantity, not a count of positions. Use the sentence to compare markets, not to size a loss.",
    "",
    "## The 2 and 3 December flushes",
    "",
    ...flushes.flatMap((f) => [`### ${f.day}`, "", ...head, ...f.events.map(ev), ""]),
    "## Largest realised events",
    "",
    ...head,
    ...out.topEvents.slice(0, 12).map(ev),
    "",
    "Full event list: data/evidence/liq-check.json. Re-run (from the Mumbai region, for the Binance reads): STORE=gcs GCS_BUCKET=tinderbox-board-1948 npx tsx scripts/liq-check.ts",
    "",
  ].join("\n");
  writeFileSync(path.join(process.env.TINDERBOX_ROOT!, "docs", "LIQ-CHECK.md"), md);
  console.log(JSON.stringify({ marketsWith, hours, overall, buckets: buckets.map((b) => ({ r: b.range, n: b.events, ratioOfMeans: b.ratioOfMeans, spearman: b.spearman, bin: b.binance })), binance }, null, 1));
}
main().catch((e) => { console.error(e); process.exit(1); });
