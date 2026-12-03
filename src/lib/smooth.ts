// Model v1.7: the headline is rated on a smoothed snapshot and a class changes only past a margin.
//
// R5 found the headline moving faster than the market: SOON's hero went from $44k / $1.5M to $11k / $611k in two hours and SOL's k read 1.61, 1.20, 0.97 in about
// three hours, because every input (own order books, open interest, reference price) is a snapshot that moves with the market. v1.7:
//  1. Every rating pass appends its raw Central result (both sides) to a per-market history (rating/hist/<coin>.json, at most one point per 15 minutes, 26 hours kept).
//  2. The headline (slat.worst) is the snapshot whose k is the median of the raw reads in the last 3 hours (the lower median), so spark, Q and k stay one coherent read.
//  3. Hysteresis: the published class moves up only when the smoothed k clears the edge by 10%, and down only when it falls 10% below the edge. A market at 0.4999 stays
//     where it was; a class change needs a real move, not a rounding of a threshold.
//  4. The raw values are kept (slat.worst.smoothing.raw*) and every headline carries its range over the last 24 hours.
// Pure: it uses only the stored history strictly before `now`, so `npm run reproduce` recomputes it from the stored history file.
import { CLASSES, CLASS_INDEX, type ClassId, type Side } from "./model/params";
import { classOf } from "./model/model";

/** v1.8: the 24 h range is shown only once the stored reads span this many hours (earlier boards were rated by earlier model versions and are never mixed in) */
export const RANGE_MIN_SPAN_H = 12;
export const SMOOTH = { windowMs: 3 * 3600_000, minGapMs: 15 * 60_000, keepMs: 26 * 3600_000, rangeMs: 24 * 3600_000, margin: 0.1 } as const;

export type SidePoint = { k: number; spark: number; q: number; moveQ: number; cls: ClassId };
export type HistPoint = {
  t: number; up: SidePoint; down: SidePoint; pub: { up: ClassId; down: ClassId };
  /** v1.8: the inputs behind the read, for the market page's 24 h series (never used by the rating): traced OI, the aggregator's OI, funding, price, the headline spark and OI by venue */
  oi?: number; oiAgg?: number; funding?: number | null; price?: number; spark?: number; venueOi?: Record<string, number>;
};
export type Smoothed = {
  side: Side; cls: ClassId; k: number; q: number; spark: number; moveQ: number;
  smoothing: { n: number; windowMin: number; rawK: number; rawCls: ClassId; rawSpark: number; rawQ: number; from: number | null; held: boolean; /** class of the smoothed k before hysteresis */ medianCls: ClassId; method: "median"; /** plain sentence when the published class differs from the smoothed k's own class */ heldReason: string | null };
  range24h: { n: number; spanH: number; k: { lo: number; hi: number }; spark: { lo: number; hi: number }; q: { lo: number; hi: number }; /** true once the reads span at least minSpanH hours; the UI hides the range until then */ enough: boolean; minSpanH: number };
  pub: { up: ClassId; down: ClassId };
};

/** class after hysteresis: starting from the last published class, move only while k is past the edge by the margin */
export function holdClass(k: number, prev: ClassId | null, margin = SMOOTH.margin): { cls: ClassId; held: boolean } {
  const raw = classOf(k);
  if (!prev || !Number.isFinite(k)) return { cls: raw, held: false };
  let i = CLASS_INDEX[prev];
  const r = CLASS_INDEX[raw];
  while (i < r && k >= CLASSES[i + 1].min * (1 + margin)) i++;
  while (i > r && k <= CLASSES[i].min * (1 - margin)) i--;
  return { cls: CLASSES[i].id, held: i !== r };
}

/** why the published class differs from the class of the smoothed k (null when it does not) */
export function heldReason(k: number, published: ClassId, held: boolean): string | null {
  if (!held) return null;
  const raw = classOf(k), pi = CLASS_INDEX[published], ri = CLASS_INDEX[raw];
  const pct = Math.round(SMOOTH.margin * 100);
  const lab = (c: ClassId) => CLASSES[CLASS_INDEX[c]].label;
  if (pi > ri) {
    const edge = CLASSES[pi].min;
    return `Smoothed k ${k.toFixed(2)} is in ${lab(raw)}, but the published class stays ${lab(published)} until k falls ${pct}% below the ${lab(published)} edge of ${edge} (to ${(edge * (1 - SMOOTH.margin)).toFixed(2)}), so a market sitting on an edge does not flip on every read.`;
  }
  const edge = CLASSES[pi + 1].min;
  return `Smoothed k ${k.toFixed(2)} is in ${lab(raw)}, but the published class stays ${lab(published)} until k rises ${pct}% above the ${lab(CLASSES[pi + 1].id)} edge of ${edge} (to ${(edge * (1 + SMOOTH.margin)).toFixed(2)}), so a market sitting on an edge does not flip on every read.`;
}

const lohi = (xs: number[]) => ({ lo: Math.min(...xs), hi: Math.max(...xs) });

function oneSide(now: number, side: Side, cur: SidePoint, hist: HistPoint[]) {
  const past = hist.filter((p) => p.t < now).sort((a, b) => a.t - b.t);
  const inWin = past.filter((p) => p.t >= now - SMOOTH.windowMs);
  const pts = [...inWin.map((p) => ({ t: p.t, ...p[side] })), { t: now, ...cur }].filter((p) => Number.isFinite(p.k) && p.k > 0);
  const sorted = [...pts].sort((a, b) => a.k - b.k);
  // v1.8: the true median (R6: the lower median biased the headline low). An odd count takes the middle read; an even count takes the mean of the two middle reads,
  // field by field, so the published snapshot is not tilted to either side of the middle.
  const med = (() => {
    if (!sorted.length) return { t: now, ...cur };
    const n = sorted.length;
    if (n % 2 === 1) return sorted[(n - 1) / 2];
    const a = sorted[n / 2 - 1], b = sorted[n / 2];
    return { t: Math.max(a.t, b.t), k: (a.k + b.k) / 2, spark: (a.spark + b.spark) / 2, q: (a.q + b.q) / 2, moveQ: (a.moveQ + b.moveQ) / 2, cls: classOf((a.k + b.k) / 2) };
  })();
  const prev = past.length ? past[past.length - 1].pub[side] : null;
  const h = holdClass(med.k, prev);
  const r24 = [...past.filter((p) => p.t >= now - SMOOTH.rangeMs).map((p) => p[side]), cur].filter((p) => Number.isFinite(p.k) && p.k > 0);
  const t0 = past.find((p) => p.t >= now - SMOOTH.rangeMs)?.t ?? now;
  const range = { n: r24.length, spanH: Math.round(((now - t0) / 3600_000) * 10) / 10, k: lohi(r24.map((p) => p.k)), spark: lohi(r24.map((p) => p.spark)), q: lohi(r24.map((p) => p.q)), enough: Math.round(((now - t0) / 3600_000) * 10) / 10 >= RANGE_MIN_SPAN_H, minSpanH: RANGE_MIN_SPAN_H };
  return { med, h, range, n: pts.length };
}

/** both sides smoothed; the worse side (published class, then smoothed k) is the headline */
export function smoothHeadline(now: number, hist: HistPoint[], cur: { up: SidePoint; down: SidePoint }): Smoothed & { both: Record<Side, ReturnType<typeof oneSide>> } {
  const both = { up: oneSide(now, "up", cur.up, hist), down: oneSide(now, "down", cur.down, hist) };
  const pubIdx = (s: Side) => CLASS_INDEX[both[s].h.cls];
  const side: Side = pubIdx("up") !== pubIdx("down") ? (pubIdx("up") > pubIdx("down") ? "up" : "down") : both.up.med.k >= both.down.med.k ? "up" : "down";
  const b = both[side];
  return {
    side, cls: b.h.cls, k: b.med.k, q: b.med.q, spark: b.med.spark, moveQ: b.med.moveQ,
    smoothing: { n: b.n, windowMin: SMOOTH.windowMs / 60_000, rawK: cur[side].k, rawCls: cur[side].cls, rawSpark: cur[side].spark, rawQ: cur[side].q, from: b.med.t === now ? null : b.med.t, held: b.h.held, medianCls: classOf(b.med.k), method: "median" as const, heldReason: heldReason(b.med.k, b.h.cls, b.h.held) },
    range24h: b.range, pub: { up: both.up.h.cls, down: both.down.h.cls }, both,
  };
}

/** append the pass's raw point when the last stored point is at least minGap old; drop what is older than keepMs */
export function appendPoint(hist: HistPoint[], p: HistPoint): HistPoint[] {
  const last = hist.length ? hist[hist.length - 1] : null;
  const keep = hist.filter((x) => x.t >= p.t - SMOOTH.keepMs);
  if (last && p.t - last.t < SMOOTH.minGapMs) return keep;
  return [...keep, p];
}
