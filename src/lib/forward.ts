// Forward test (Loop C), exactly as frozen in docs/PREREGISTRATION.md. Pure functions: the worker feeds
// them stored samples and committed boards, the site and the API read the stored result.
import type { ClassId } from "./model/params";

export const PREREG = {
  version: "v1",
  /** first rating that counts */
  scoredFrom: Date.UTC(2026, 11, 5, 0, 0, 0),
  /** the largest 1 h move (either direction) that counts as a hard move */
  moveThreshold: 0.08,
  /** an aggregate OI drop over the same hour that, with the move, makes a flare-up (percent) */
  oiDropThresholdPct: -8,
  horizonsH: [24, 72] as const,
  primaryHorizonH: 24,
  /** a window needs this share of its expected 5-minute samples to be scored */
  minCoverage: 0.8,
  sampleEveryMs: 5 * 60_000,
  /** events needed before a probability map is fitted at all */
  minEventsForFit: { flare: 5, move: 10 },
} as const;

export type Sample = { t: number; price: number; ch1h: number | null };
export type DaySamples = { t: number; rows: [string, number, number, number | null, number | null, number | null][] };
/** oi and fb2 (traced OI and the 2% firebreak of the rated side) are in leaves from model v1.3; they feed the OI/depth baseline of addendum 2 */
export type RatedLeaf = {
  coin: string; at: number; side: "up" | "down"; cls: ClassId; k: number; oi?: number | null; fb2?: number | null;
  /** model v1.4 (addendum 3): traced OI over circulating market cap and over 24 h volume at rating time, and the OI held on Gate (whose measured liquidations are the ground truth) */
  oiMcap?: number | null; oiVol?: number | null; gateOi?: number | null;
};

export type WindowResult = {
  coin: string; ratedAt: number; cls: ClassId; k: number; side: "up" | "down"; horizonH: number;
  status: "open" | "scored" | "excluded";
  coverage: number;
  move: { t: number; move: number; oiCh1h: number | null; inRatedDirection: boolean } | null;
  flare: { t: number; move: number; oiCh1h: number; inRatedDirection: boolean } | null;
  /** addendum 2: the first hard move in the RATED direction (a squeeze for an up rating, a cascade for a down rating), and that move with the OI drop */
  dirMove?: { t: number; move: number; oiCh1h: number | null } | null;
  dirFlare?: { t: number; move: number; oiCh1h: number } | null;
  /** addendum 2 baselines, known at rating time: OI over 2% depth, and realised hourly volatility over the 24 h before the rating */
  oiDepth?: number | null;
  vol24?: number | null;
  /** addendum 3 baselines (OI / circulating market cap, OI / 24 h volume) and Gate's measured liquidations in the window */
  oiMcap?: number | null;
  oiVol?: number | null;
  gateLiq?: { ratedSideUsd: number; otherSideUsd: number; hours: number; gateOi: number | null; share: number | null } | null;
};

export const GROUPS: { id: "hot" | "high" | "calm"; label: string; classes: ClassId[] }[] = [
  { id: "hot", label: "Very High and Extreme", classes: ["veryhigh", "extreme"] },
  { id: "high", label: "High", classes: ["high"] },
  { id: "calm", label: "Moderate and Low", classes: ["moderate", "low"] },
];

/** Per-coin sample series from the stored 5-minute lines. */
export function seriesByCoin(days: DaySamples[]) {
  const out = new Map<string, Sample[]>();
  for (const d of days) for (const [coin, price, , ch1h] of d.rows) {
    if (!(price > 0)) continue;
    const a = out.get(coin) ?? [];
    a.push({ t: d.t, price, ch1h });
    out.set(coin, a);
  }
  for (const a of out.values()) a.sort((x, y) => x.t - y.t);
  return out;
}

/** The sample about one hour before `t` (within 10 minutes), or null. */
function hourAgo(series: Sample[], idx: number): Sample | null {
  const t = series[idx].t;
  for (let j = idx - 1; j >= 0; j--) {
    const dt = t - series[j].t;
    if (dt > 70 * 60_000) return null;
    if (dt >= 60 * 60_000) return series[j];
  }
  return null;
}

export function scoreWindow(leaf: RatedLeaf, series: Sample[], horizonH: number, now: number): WindowResult {
  const from = leaf.at;
  const to = from + horizonH * 3600_000;
  const base: WindowResult = { coin: leaf.coin, ratedAt: leaf.at, cls: leaf.cls, k: leaf.k, side: leaf.side, horizonH, status: "scored", coverage: 0, move: null, flare: null, dirMove: null, dirFlare: null, oiDepth: leaf.oi && leaf.fb2 ? leaf.oi / leaf.fb2 : null, vol24: realisedVol(series, leaf.at), oiMcap: leaf.oiMcap ?? null, oiVol: leaf.oiVol ?? null };
  const inWin = series.map((s, i) => ({ s, i })).filter(({ s }) => s.t > from && s.t <= to);
  const expected = Math.min(horizonH * 3600_000, Math.max(0, now - from)) / PREREG.sampleEveryMs;
  base.coverage = expected > 0 ? Math.min(1, inWin.length / expected) : 0;
  for (const { s, i } of inWin) {
    const b = hourAgo(series, i);
    if (!b) continue;
    const mv = s.price / b.price - 1;
    if (Math.abs(mv) < PREREG.moveThreshold) continue;
    const dir = (mv > 0 && leaf.side === "up") || (mv < 0 && leaf.side === "down");
    if (!base.move) base.move = { t: s.t, move: mv, oiCh1h: s.ch1h, inRatedDirection: dir };
    if (!base.flare && s.ch1h != null && s.ch1h <= PREREG.oiDropThresholdPct) base.flare = { t: s.t, move: mv, oiCh1h: s.ch1h, inRatedDirection: dir };
    if (dir && !base.dirMove) base.dirMove = { t: s.t, move: mv, oiCh1h: s.ch1h };
    if (dir && !base.dirFlare && s.ch1h != null && s.ch1h <= PREREG.oiDropThresholdPct) base.dirFlare = { t: s.t, move: mv, oiCh1h: s.ch1h };
  }
  if (now < to) base.status = "open";
  else if (base.coverage < PREREG.minCoverage) base.status = "excluded";
  return base;
}

/** Root-mean-square hourly log return over the 24 h before `at` (needs 30 hourly pairs), or null. */
export function realisedVol(series: Sample[], at: number): number | null {
  let sum = 0, n = 0;
  for (let i = 0; i < series.length; i++) {
    const s = series[i];
    if (s.t > at || s.t <= at - 24 * 3600_000) continue;
    const b = hourAgo(series, i);
    if (!b) continue;
    const r = Math.log(s.price / b.price);
    sum += r * r;
    n++;
  }
  return n >= 30 ? Math.sqrt(sum / n) : null;
}

/** Wilson 95% interval for a proportion. */
export function wilson(events: number, n: number) {
  if (!n) return { lo: 0, hi: 1 };
  const z = 1.96, p = events / n, d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return { lo: Math.max(0, c - h), hi: Math.min(1, c + h) };
}

export function brier(ps: number[], ys: number[]) {
  return ps.length ? ps.reduce((a, p, i) => a + (p - ys[i]) ** 2, 0) / ps.length : NaN;
}

/** Logistic regression of the event on ln k (two parameters, Newton steps with a tiny ridge). */
export function fitLogistic(ks: number[], ys: number[]) {
  const x = ks.map((k) => Math.log(Math.max(k, 1e-6)));
  let a = Math.log((ys.reduce((s, y) => s + y, 0) + 0.5) / (ys.length - ys.reduce((s, y) => s + y, 0) + 0.5)), b = 0;
  for (let it = 0; it < 60; it++) {
    let g0 = 0, g1 = 0, h00 = 1e-6, h01 = 0, h11 = 1e-6;
    for (let i = 0; i < x.length; i++) {
      const p = 1 / (1 + Math.exp(-(a + b * x[i])));
      const r = ys[i] - p, w = p * (1 - p);
      g0 += r; g1 += r * x[i]; h00 += w; h01 += w * x[i]; h11 += w * x[i] * x[i];
    }
    const det = h00 * h11 - h01 * h01;
    if (Math.abs(det) < 1e-12) break;
    const da = (h11 * g0 - h01 * g1) / det, db = (h00 * g1 - h01 * g0) / det;
    a += Math.max(-3, Math.min(3, da));
    b += Math.max(-3, Math.min(3, db));
    if (Math.abs(da) + Math.abs(db) < 1e-9) break;
  }
  return { a, b, p: (k: number) => 1 / (1 + Math.exp(-(a + b * Math.log(Math.max(k, 1e-6))))) };
}

/** Area under the ROC curve of k for the event (ties count half). */
export function auc(ks: number[], ys: number[]) {
  let num = 0, pairs = 0;
  for (let i = 0; i < ks.length; i++) if (ys[i] === 1) for (let j = 0; j < ks.length; j++) if (ys[j] === 0) {
    pairs++;
    num += ks[i] > ks[j] ? 1 : ks[i] === ks[j] ? 0.5 : 0;
  }
  return pairs ? num / pairs : NaN;
}

export type EventKind = "flare" | "move";
export type GroupStat = { id: string; label: string; n: number; events: number; rate: number; lo: number; hi: number };
export type Summary = {
  kind: EventKind; horizonH: number;
  scored: number; open: number; excluded: number; events: number; baseRate: number; baseLo: number; baseHi: number;
  groups: GroupStat[];
  orderingHolds: boolean | null;
  auc: number | null;
  fit: null | { a: number; b: number; brier: number; brierClimatology: number; skill: number; brierLeaveOneDayOut: number; inSample: true };
  fitNote: string;
};

export function summarise(wins: WindowResult[], kind: EventKind, horizonH: number): Summary {
  const w = wins.filter((x) => x.horizonH === horizonH);
  const scored = w.filter((x) => x.status === "scored");
  const y = (x: WindowResult) => (x[kind] ? 1 : 0);
  const events = scored.reduce((s, x) => s + y(x), 0);
  const bw = wilson(events, scored.length);
  const groups = GROUPS.map((g) => {
    const rs = scored.filter((x) => g.classes.includes(x.cls));
    const e = rs.reduce((s, x) => s + y(x), 0);
    const ci = wilson(e, rs.length);
    return { id: g.id, label: g.label, n: rs.length, events: e, rate: rs.length ? e / rs.length : NaN, lo: ci.lo, hi: ci.hi };
  });
  const ok = groups.every((g) => g.n > 0);
  const orderingHolds = ok && events > 0 ? groups[0].rate > groups[1].rate && groups[1].rate > groups[2].rate : null;
  const ks = scored.map((x) => x.k), ys = scored.map(y);
  const nNon = scored.length - events;
  const aucV = events >= 3 && nNon >= 3 ? auc(ks, ys) : null;
  const need = kind === "flare" ? PREREG.minEventsForFit.flare : PREREG.minEventsForFit.move;
  let fit: Summary["fit"] = null;
  let fitNote = `No probability map is fitted until there are ${need} ${kind === "flare" ? "flare-ups" : "hard moves"} (there are ${events}).`;
  if (events >= need && nNon >= need) {
    const f = fitLogistic(ks, ys);
    const ps = ks.map((k) => f.p(k));
    const base = events / scored.length;
    const bClim = brier(ks.map(() => base), ys);
    const b = brier(ps, ys);
    // leave one UTC day out: fit on the other days, predict that day
    const day = (t: number) => Math.floor(t / 86_400_000);
    const days = [...new Set(scored.map((x) => day(x.ratedAt)))];
    const loo: number[] = [], looY: number[] = [];
    for (const d of days) {
      const tr = scored.filter((x) => day(x.ratedAt) !== d), te = scored.filter((x) => day(x.ratedAt) === d);
      const ev = tr.reduce((s, x) => s + y(x), 0);
      if (ev < 1 || ev === tr.length) continue;
      const ff = fitLogistic(tr.map((x) => x.k), tr.map(y));
      for (const x of te) { loo.push(ff.p(x.k)); looY.push(y(x)); }
    }
    fit = { a: f.a, b: f.b, brier: b, brierClimatology: bClim, skill: 1 - b / bClim, brierLeaveOneDayOut: brier(loo, looY), inSample: true };
    fitNote = "The map is fitted on the same data it is scored on, so the in-sample Brier is optimistic; the leave-one-day-out figure is the honest one.";
  }
  return { kind, horizonH, scored: scored.length, open: w.filter((x) => x.status === "open").length, excluded: w.filter((x) => x.status === "excluded").length, events, baseRate: scored.length ? events / scored.length : NaN, baseLo: bw.lo, baseHi: bw.hi, groups, orderingHolds, auc: aucV, fit, fitNote };
}

export type ForwardResult = {
  at: number; prereg: { version: string; sha256: string | null; memoSignature: string | null; scoredFrom: number };
  units: { date: string; ratedAt: number; markets: number; committed: boolean }[];
  windows: WindowResult[];
  summaries: Summary[];
  dryRun: { windows: number; note: string };
  events: { coin: string; symbol?: string; kind: "flare" | "move"; t: number; move: number; oiCh1h: number | null; ratedAt: number; cls: string; k: number; horizonH: number }[];
  samples: { days: number; first: number | null; last: number | null; lines: number };
  /** addendum 2 scoring (baselines, day-clustered intervals, directional primary event); primary is dirMove at 24 h */
  v2?: { version: string; primary: { kind: EventKind2; horizonH: number }; summaries: Summary2[]; draws: number };
  /** addendum 3: Gate's measured liquidations by class group, per horizon (descriptive) */
  v3?: { version: string; baselines: readonly string[]; groundTruth: string; liq: { horizonH: number; groups: LiqGroup[] }[] };
};

// ---------------------------------------------------------------------------------------------
// Addendum 2 (frozen with model v1.3, before the first scored board): the same windows, scored
//  - against two simple baselines (OI over 2% depth, 24 h realised volatility),
//  - with intervals that resample whole UTC days (units are strongly correlated: a market-wide move hits every coin),
//  - on a directional primary event (a hard move in the rated direction), beside the original events.
// Nothing here changes an event definition of the original pre-registration.
// ---------------------------------------------------------------------------------------------
export const ADDENDUM2 = { version: "addendum-2", draws: 2000, seed: 20261205, primary: { kind: "dirMove" as const, horizonH: 24 } };
/**
 * Addendum 3 (frozen with model v1.4, before the first scored board). It adds to addendum 2, and changes none of its definitions:
 *  - two baselines known at rating time, scored beside k, OI/depth and volatility: OI / circulating market cap and OI / 24 h volume;
 *  - a measured ground truth: Gate's hourly long_liq_usd and short_liq_usd, summed over the window. For each class group the share of Gate's
 *    open interest that was liquidated on the rated side is reported (descriptive, with the number of windows that have Gate data).
 * Coverage floor, index path, depth hygiene and the other v1.4 changes are model changes, listed in docs/PREREGISTRATION-ADDENDUM-3.md.
 */
export const ADDENDUM3 = { version: "addendum-3", baselines: ["oiMcap", "oiVol"] as const, groundTruth: "gate long_liq_usd / short_liq_usd, 1 h" };
export type GateLiqRow = { t: number; longLiqUsd: number; shortLiqUsd: number };
/** Gate's measured liquidations over (from, to], on the rated side (a down rating is about longs liquidated, an up rating about shorts). */
export function gateLiqWindow(rows: GateLiqRow[], leaf: RatedLeaf, horizonH: number): WindowResult["gateLiq"] {
  const from = leaf.at, to = leaf.at + horizonH * 3600_000;
  const inW = rows.filter((r) => r.t > from - 3600_000 + 1 && r.t <= to);
  if (!inW.length) return null;
  const rated = inW.reduce((a, r) => a + (leaf.side === "down" ? r.longLiqUsd : r.shortLiqUsd), 0);
  const other = inW.reduce((a, r) => a + (leaf.side === "down" ? r.shortLiqUsd : r.longLiqUsd), 0);
  const gateOi = leaf.gateOi ?? null;
  return { ratedSideUsd: rated, otherSideUsd: other, hours: inW.length, gateOi, share: gateOi && gateOi > 0 ? rated / gateOi : null };
}
export type LiqGroup = { id: string; label: string; windows: number; medianShare: number | null; meanShare: number | null; totalRatedSideUsd: number };
export function summariseLiq(wins: WindowResult[], horizonH: number): LiqGroup[] {
  const w = wins.filter((x) => x.horizonH === horizonH && x.status === "scored" && x.gateLiq);
  return GROUPS.map((g) => {
    const rs = w.filter((x) => g.classes.includes(x.cls));
    const sh = rs.map((x) => x.gateLiq!.share).filter((v): v is number => v != null).sort((a, b) => a - b);
    return { id: g.id, label: g.label, windows: rs.length, medianShare: sh.length ? sh[Math.floor(sh.length / 2)] : null, meanShare: sh.length ? sh.reduce((a, b) => a + b, 0) / sh.length : null, totalRatedSideUsd: rs.reduce((a, x) => a + x.gateLiq!.ratedSideUsd, 0) };
  });
}

export type EventKind2 = "move" | "flare" | "dirMove" | "dirFlare";
export const KINDS2: EventKind2[] = ["dirMove", "dirFlare", "move", "flare"];

function mulberry32(a: number) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const dayOf = (t: number) => Math.floor(t / 86_400_000);
/** 95% interval of a statistic over windows, resampling whole UTC days with replacement. */
export function clusterCI(wins: WindowResult[], stat: (w: WindowResult[]) => number, draws = ADDENDUM2.draws, seed = ADDENDUM2.seed) {
  const byDay = new Map<number, WindowResult[]>();
  for (const w of wins) byDay.set(dayOf(w.ratedAt), [...(byDay.get(dayOf(w.ratedAt)) ?? []), w]);
  const days = [...byDay.values()];
  if (days.length < 2) return { lo: NaN, hi: NaN, days: days.length };
  const rnd = mulberry32(seed);
  const out: number[] = [];
  for (let b = 0; b < draws; b++) {
    const pick: WindowResult[] = [];
    for (let i = 0; i < days.length; i++) pick.push(...days[Math.floor(rnd() * days.length)]);
    const v = stat(pick);
    if (Number.isFinite(v)) out.push(v);
  }
  out.sort((x, y) => x - y);
  if (out.length < 20) return { lo: NaN, hi: NaN, days: days.length };
  return { lo: out[Math.floor(0.025 * out.length)], hi: out[Math.floor(0.975 * out.length) - 1], days: days.length };
}

export type Score2 = { auc: number | null; lo: number | null; hi: number | null; n: number };
export type Summary2 = {
  kind: EventKind2; horizonH: number; scored: number; events: number; days: number;
  baseRate: number; baseLo: number | null; baseHi: number | null;
  groups: { id: string; label: string; n: number; events: number; rate: number; lo: number | null; hi: number | null }[];
  /** AUC of each score for this event, and the paired difference k minus volatility, all with day-clustered intervals */
  k: Score2; oiDepth: Score2; vol: Score2;
  /** addendum 3: the two float baselines */
  oiMcap?: Score2; oiVol?: Score2;
  kMinusVol: { est: number | null; lo: number | null; hi: number | null };
  note: string;
};
const fin = (x: number) => (Number.isFinite(x) ? x : null);

export function summarise2(wins: WindowResult[], kind: EventKind2, horizonH: number): Summary2 {
  const scored = wins.filter((x) => x.horizonH === horizonH && x.status === "scored");
  const y = (x: WindowResult) => (x[kind] ? 1 : 0);
  const events = scored.reduce((s, x) => s + y(x), 0);
  const rate = (ws: WindowResult[]) => (ws.length ? ws.reduce((s, x) => s + y(x), 0) / ws.length : NaN);
  const bci = clusterCI(scored, rate);
  const aucOf = (get: (w: WindowResult) => number | null) => (ws: WindowResult[]) => {
    const r = ws.filter((w) => get(w) != null);
    const ys: number[] = r.map(y);
    const pos = ys.reduce((a, b) => a + b, 0);
    return pos >= 1 && r.length - pos >= 1 ? auc(r.map((w) => get(w) as number), ys) : NaN;
  };
  const score = (get: (w: WindowResult) => number | null): Score2 => {
    const f = aucOf(get), a = f(scored), ci = clusterCI(scored, f);
    return { auc: fin(a), lo: fin(ci.lo), hi: fin(ci.hi), n: scored.filter((w) => get(w) != null).length };
  };
  const gk = (w: WindowResult) => w.k, goi = (w: WindowResult) => w.oiDepth ?? null, gv = (w: WindowResult) => w.vol24 ?? null;
  // paired difference on the windows that have a volatility reading, so both scores see the same rows
  const both = scored.filter((w) => w.vol24 != null);
  const diff = (ws: WindowResult[]) => aucOf(gk)(ws) - aucOf(gv)(ws);
  const dci = clusterCI(both, diff);
  const d = diff(both);
  return {
    kind, horizonH, scored: scored.length, events, days: new Set(scored.map((w) => dayOf(w.ratedAt))).size,
    baseRate: scored.length ? events / scored.length : NaN, baseLo: fin(bci.lo), baseHi: fin(bci.hi),
    groups: GROUPS.map((g) => {
      const rs = scored.filter((x) => g.classes.includes(x.cls));
      const ci = clusterCI(rs, rate);
      return { id: g.id, label: g.label, n: rs.length, events: rs.reduce((s, x) => s + y(x), 0), rate: rs.length ? rate(rs) : NaN, lo: fin(ci.lo), hi: fin(ci.hi) };
    }),
    k: score(gk), oiDepth: score(goi), vol: score(gv), oiMcap: score((w) => w.oiMcap ?? null), oiVol: score((w) => w.oiVol ?? null),
    kMinusVol: { est: fin(d), lo: fin(dci.lo), hi: fin(dci.hi) },
    note: events < 5 ? "Fewer than 5 events: intervals are wide and the AUCs are not a result." : "Intervals resample whole UTC days (" + new Set(scored.map((w) => dayOf(w.ratedAt))).size + " days).",
  };
}
