// Tinderbox model v1: pure functions, no I/O. The same code runs in the scanner, the API, the
// reproduce script and the browser (spark calculator), so every number on screen is recomputable.
import { CLASSES, CLASS_INDEX, EXTREME_SOLANA_ONLY, type ClassId, type Params, type Side } from "./params";

/** [move as a fraction, cumulative USD] pairs, move ascending */
export type Curve = [number, number][];

export type Ladder = {
  /** buy rungs: USDC in → base units of token out */
  buy: { usd: number; out: number }[];
  /** sell rungs: token base units in (worth `usd` at the $100 reference price) → USDC out */
  sell: { usd: number; inAmount: number; usdOut: number }[];
  /** a larger rung returned "no routes found": Solana liquidity is exhausted beyond the last rung */
  saturated?: { up: boolean; down: boolean };
};

/** distances at which perp books are stored and summed (fractions of mid) */
export const PERP_STEPS = [0.0025, 0.005, 0.01, 0.02, 0.03, 0.05, 0.1];

export type VenueFuel = { id: string; name: string; oi: number; maxLev: number | null; solana: boolean; funding: number | null; symbols: string[] };

export type MarketInputs = {
  coin: string;
  symbol: string;
  price: number;
  /** aggregate one-sided USD open interest (Coingecko underlyings, folds applied) */
  oi: number;
  venues: VenueFuel[];
  /** hourly reference prices and volume weights, oldest first, last ≈ now */
  entry: { t: number; p: number; v: number }[];
  /** ±2% depth summed over the Hyperliquid oracle venues */
  cex: { up: number; down: number };
  /** Solana marginal price curves from the Jupiter ladder */
  dex: { up: Curve; down: Curve };
  /** Hyperliquid perp book (cumulative notional by distance), when the market trades there */
  book?: { up: Curve; down: Curve; mid: number } | null;
  hl?: { coin: string; oi: number; maxLev: number } | null;
  /** v1.3: aggregate OI across all venues (context only; `oi` above is the traced OI the rating uses) */
  oiAggregate?: number;
  /** v1.3: the perp books of the venues we can read, with the OI of those same venues (the second firebreak) */
  perp?: { oi: number; up: Curve; down: Curve } | null;
  /** v1.3: measured share of long positions among top traders; absent means assumed 50/50 */
  skew?: { longShare: number; source: string } | null;
  /**
   * v1.4: one index path per perp venue whose index constituents are public. A liquidation engine triggers off the mark, and the
   * mark follows the index, so the cost of moving the index is the firebreak for that venue's own open interest. Each leg is a
   * constituent exchange's spot book (up/down = its +-2% cost to move) or an on-chain leg (kind "chain": Binance Alpha, priced from
   * Solana pools, read from the Jupiter curve in `dex`). `unmeasured` is the weight of constituents with no readable book.
   */
  index?: IndexSet[] | null;
};
/** kind: cex = a spot exchange's +-2% book; perp = a perp venue's +-2% book used as a reference; chain = the Solana pools (Jupiter curve); dex = an off-Solana pool priced as constant product on its reserve (up and down hold the per-side reserve in USD) */
export type IndexLeg = { id: string; w: number; kind: "cex" | "chain" | "dex" | "perp"; up: number; down: number };
export type IndexSet = { venue: string; oi: number; legs: IndexLeg[]; unmeasured: number };
/** v1.5: the index path may set the rating only when at least this share of the index weight is measured (priced from a book or pool); below it the result is a lower bound */
export const INDEX_MIN_MEASURED = 0.8;
export const measuredWeight = (set: IndexSet) => set.legs.reduce((a, l) => a + (l.w > 0 ? l.w : 0), 0);
/** cost of moving a constant-product pool with per-side reserve R (USD) by y: buying (up) R(sqrt(1+y)-1), selling (down) R(1/sqrt(1-y)-1). Concentrated pools can be deeper near the price: a stated approximation. */
export function cpCost(R: number, side: Side, y: number) {
  if (!(R > 0) || !(y > 0)) return 0;
  return side === "up" ? R * (Math.sqrt(1 + y) - 1) : R * (1 / Math.sqrt(Math.max(1 - y, 1e-6)) - 1);
}

/** Long/short skew applied to the unhedged share of one side: 1 when nothing is measured, else 2 x the side's share, clamped to 0.5..1.5. */
export function skewFactor(inp: Pick<MarketInputs, "skew">, side: Side) {
  if (!inp.skew) return 1;
  const share = side === "down" ? inp.skew.longShare : 1 - inp.skew.longShare; // longs are what a drop liquidates
  return Math.min(1.5, Math.max(0.5, 2 * share));
}

// ---------- curves ----------

/** Marginal price curve from a quote ladder: between rungs the marginal price is ΔS/ΔQ. */
export function dexCurve(l: Ladder, side: Side): Curve {
  const pts: Curve = [[0, 0]];
  if (side === "up") {
    const r = [...l.buy].filter((x) => x.out > 0).sort((a, b) => a.usd - b.usd);
    if (r.length < 2) return pts;
    const ref = r[0].out / r[0].usd; // tokens per $ at the reference rung
    for (let i = 1; i < r.length; i++) {
      const marg = (r[i].out - r[i - 1].out) / (r[i].usd - r[i - 1].usd);
      if (marg <= 0) break;
      pts.push([ref / marg - 1, r[i].usd]);
    }
  } else {
    const r = [...l.sell].filter((x) => x.usdOut > 0).sort((a, b) => a.usd - b.usd);
    if (r.length < 2) return pts;
    const refPx = r[0].usdOut / r[0].inAmount;
    for (let i = 1; i < r.length; i++) {
      const marg = (r[i].usdOut - r[i - 1].usdOut) / (r[i].inAmount - r[i - 1].inAmount);
      pts.push([1 - marg / refPx, r[i].usd]);
    }
  }
  const out = monotone(pts);
  // Beyond an exhausted route, Solana adds no more depth: the curve stays flat (no extrapolation).
  if ((side === "up" ? l.saturated?.up : l.saturated?.down) && out.length > 1) out.push([10, out[out.length - 1][1]]);
  return out;
}

/** average execution vs the $100 reference, per rung (what Jupiter "costs" at that size) */
export function ladderImpacts(l: Ladder, side: Side): { usd: number; impact: number }[] {
  if (side === "up") {
    const r = [...l.buy].filter((x) => x.out > 0).sort((a, b) => a.usd - b.usd);
    if (!r.length) return [];
    const ref = r[0].out / r[0].usd;
    return r.slice(1).map((x) => ({ usd: x.usd, impact: ref / (x.out / x.usd) - 1 }));
  }
  const r = [...l.sell].filter((x) => x.usdOut > 0).sort((a, b) => a.usd - b.usd);
  if (!r.length) return [];
  const ref = r[0].usdOut / r[0].inAmount;
  return r.slice(1).map((x) => ({ usd: x.usd, impact: 1 - x.usdOut / x.inAmount / ref }));
}

function monotone(pts: Curve): Curve {
  const out: Curve = [];
  let best = -Infinity;
  for (const [m, s] of pts) {
    if (m > best) {
      out.push([m, s]);
      best = m;
    }
  }
  return out;
}

/** USD needed to move the price x along a curve; linear between points, last slope beyond. */
export function curveAt(c: Curve, x: number): number {
  if (c.length < 2 || x <= 0) return 0;
  for (let i = 1; i < c.length; i++) {
    const [m0, s0] = c[i - 1];
    const [m1, s1] = c[i];
    if (x <= m1) return s0 + ((s1 - s0) * (x - m0)) / Math.max(m1 - m0, 1e-9);
  }
  const [m0, s0] = c[c.length - 2];
  const [m1, s1] = c[c.length - 1];
  return s1 + ((s1 - s0) * (x - m1)) / Math.max(m1 - m0, 1e-9);
}

/** Cumulative book notional within x of mid (√-extrapolated beyond the last level). */
export function bookAt(c: Curve, x: number): number {
  if (!c.length || x <= 0) return 0;
  let last: [number, number] = [0, 0];
  for (const p of c) {
    if (p[0] > x) break;
    last = p;
  }
  const [mEnd, sEnd] = c[c.length - 1];
  if (x > mEnd && mEnd > 0) return sEnd * Math.sqrt(x / mEnd);
  return last[1];
}

export function cexAt(d2: number, x: number, e: number) {
  return x <= 0 ? 0 : d2 * Math.pow(x / 0.02, e);
}

export type FirebreakMode = "spot" | "solana" | "cex" | "book";

export function firebreak(inp: MarketInputs, side: Side, p: Params, mode: FirebreakMode = "spot") {
  const d2 = side === "up" ? inp.cex.up : inp.cex.down;
  const dex = side === "up" ? inp.dex.up : inp.dex.down;
  const book = inp.book ? (side === "up" ? inp.book.up : inp.book.down) : null;
  return (x: number) => {
    if (mode === "book") return book ? bookAt(book, x) : 0;
    const c = mode === "solana" ? 0 : cexAt(d2, x, p.depthExp);
    const j = mode === "cex" ? 0 : curveAt(dex, x);
    return c + j;
  };
}

export function invert(F: (x: number) => number, usd: number, xMax: number): number {
  if (usd <= 0) return 0;
  if (F(xMax) < usd) return xMax;
  let lo = 0;
  let hi = xMax;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (F(mid) < usd) lo = mid;
    else hi = mid;
  }
  return hi;
}

// ---------- fuel ----------

function truncatedMix(mix: Record<number, number>, cap: number): [number, number][] {
  const rows = Object.entries(mix).map(([l, w]) => [Number(l), w] as [number, number]).filter(([l]) => l <= cap);
  const z = rows.reduce((a, [, w]) => a + w, 0) || 1;
  return rows.map(([l, w]) => [l, w / z]);
}

/** Effective leverage mix across venues: each venue's OI share uses its own leverage cap. */
export function effectiveMix(inp: Pick<MarketInputs, "oi" | "venues">, p: Params, scope?: "hl"): [number, number][] {
  const acc = new Map<number, number>();
  const add = (share: number, cap: number) => {
    for (const [l, w] of truncatedMix(p.levMix, cap)) acc.set(l, (acc.get(l) ?? 0) + share * w);
  };
  if (scope === "hl") {
    const hl = inp.venues.find((v) => v.id === "hyperliquid");
    add(1, hl?.maxLev ?? p.cexCap);
  } else {
    const known = inp.venues.reduce((a, v) => a + v.oi, 0);
    const total = Math.max(inp.oi, known, 1);
    for (const v of inp.venues) add(v.oi / total, v.maxLev ?? p.cexCap);
    if (total > known) add((total - known) / total, p.cexCap);
  }
  return [...acc.entries()].sort((a, b) => a[0] - b[0]);
}

export type FuelMap = {
  /** sorted liquidation moves (fraction) with their USD amounts */
  moves: number[];
  cum: number[];
  levOi: number;
  /** USD sitting within the brink floor (assumed topped up, excluded) */
  brinkUsd: number;
};

export function fuelMap(inp: MarketInputs, side: Side, p: Params, opts: { oi?: number; scope?: "hl" } = {}): FuelMap {
  const oi = opts.oi ?? inp.oi;
  const levOi = oi * (1 - p.hedged) * skewFactor(inp, side);
  const mix = effectiveMix(inp, p, opts.scope);
  const p0 = inp.price;
  const tEnd = inp.entry.length ? inp.entry[inp.entry.length - 1].t : 0;
  const window = inp.entry.filter((e) => e.t >= tEnd - p.entryDays * 86_400_000);
  const vz = window.reduce((a, e) => a + e.v, 0) || 1;
  const pos: [number, number][] = [];
  let alive = 0;
  for (const e of window) {
    const wh = e.v / vz;
    for (const [lev, wl] of mix) {
      const d = 1 / lev - 1 / (2 * lev); // maintenance = half of initial margin at max leverage
      const mv = side === "up" ? (e.p * (1 + d)) / p0 - 1 : 1 - (e.p * (1 - d)) / p0;
      if (mv <= 0) continue; // already crossed: liquidated or closed, not part of today's OI
      alive += wh * wl;
      pos.push([mv, wh * wl]);
    }
  }
  pos.sort((a, b) => a[0] - b[0]);
  const moves: number[] = [];
  const cum: number[] = [];
  let c = 0;
  let brinkUsd = 0;
  for (const [mv, w] of pos) {
    const usd = (w / (alive || 1)) * levOi;
    if (mv < p.brink) {
      brinkUsd += usd;
      continue;
    }
    c += usd;
    moves.push(mv);
    cum.push(c);
  }
  return { moves, cum, levOi, brinkUsd };
}

export function fuelAt(f: FuelMap, x: number): number {
  let lo = 0;
  let hi = f.moves.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (f.moves[mid] <= x) lo = mid + 1;
    else hi = mid;
  }
  return lo ? f.cum[lo - 1] : 0;
}

/** Liquidations per 1% band, for the fuel map chart */
export function fuelBands(f: FuelMap, maxPct = 25): number[] {
  const out = new Array(maxPct).fill(0);
  for (let i = 0; i < f.moves.length; i++) {
    const b = Math.floor(f.moves[i] * 100);
    if (b < maxPct) out[b] += f.cum[i] - (i ? f.cum[i - 1] : 0);
  }
  return out;
}

// ---------- spark, ignition, spread ----------

export function classOf(k: number): ClassId {
  let id: ClassId = "low";
  for (const c of CLASSES) if (k >= c.min) id = c.id;
  return id;
}

export type SideResult = {
  /** v1.4: the index path (cost to move the venue's index) and which door was cheapest */
  kIndex?: number | null;
  sparkIndex?: number | null;
  indexVenue?: string | null;
  indexLeg?: string | null;
  /** v1.5: share of the reported venue index's weight that was priced (book or pool); under 0.8 the index result is a lower bound */
  indexMeasured?: number | null;
  /** v1.5: the path that set the rating (same as path) and whether an unmeasured index would have been worse but may not set it */
  pathUsed?: "spot" | "perp" | "index";
  lowerBound?: boolean;
  side: Side;
  levOi: number;
  q: number;
  moveQ: number;
  spark: number;
  sparkSolana: number;
  sparkCex: number;
  k: number;
  cls: ClassId;
  solanaShare: number;
  fuelRatio5: number;
  /** v1.3: the rating is the worse of two firebreaks: spot (CEX books + Solana) and the perp books of the venues we can read */
  path: "spot" | "perp" | "index";
  kSpot: number;
  kPerp: number | null;
  sparkPerp: number | null;
  perpOi: number | null;
  firebreak2: number;
  firebreak5: number;
  solana2: number;
  spread: { finalMove: number; burn: number; steps: { x: number; burn: number }[]; capped: boolean };
  solanaOnlyOverride: boolean;
};

export function xMaxFor(side: Side) {
  return side === "up" ? 3 : 0.95;
}

export function sparkAt(inp: MarketInputs, side: Side, p: Params, q?: number, mode: FirebreakMode = "spot") {
  const f = fuelMap(inp, side, p);
  const Q = q ?? p.qShare * f.levOi;
  const idx = f.cum.findIndex((c) => c >= Q);
  const moveQ = idx >= 0 ? f.moves[idx] : xMaxFor(side);
  const F = firebreak(inp, side, p, mode);
  const spark = F(moveQ);
  return { f, Q, moveQ, spark, F };
}

export function cascade(F: (x: number) => number, f: FuelMap, S: number, p: Params, side: Side) {
  const xMax = xMaxFor(side);
  let x = invert(F, S, xMax);
  const steps = [{ x, burn: fuelAt(f, x) }];
  for (let i = 0; i < 40; i++) {
    const nx = invert(F, S + (p.alpha * fuelAt(f, x)) / p.resilience, xMax);
    if (Math.abs(nx - x) < 1e-5) break;
    x = nx;
    steps.push({ x, burn: fuelAt(f, x) });
  }
  return { finalMove: x, burn: fuelAt(f, x), steps, capped: x >= xMax - 1e-6 };
}

/** The perp-book path: fuel of the venues whose books we read, against those books alone. */
export function perpPath(inp: MarketInputs, side: Side, p: Params) {
  if (!inp.perp || !(inp.perp.oi > 0)) return null;
  const curve = side === "up" ? inp.perp.up : inp.perp.down;
  if (!curve.length) return null;
  const f = fuelMap(inp, side, p, { oi: inp.perp.oi });
  const Q = p.qShare * f.levOi;
  const idx = f.cum.findIndex((c) => c >= Q);
  const moveQ = idx >= 0 ? f.moves[idx] : xMaxFor(side);
  const F = (x: number) => bookAt(curve, x);
  const spark = F(moveQ);
  return { f, Q, moveQ, spark, F, k: spark > 0 ? Q / spark : Infinity };
}

/**
 * Cheapest way to move one venue's index by x (v1.4). Two doors, the cheaper counts:
 *  A. every measured constituent moves by x (the index follows), cost = the sum of their costs;
 *  B. the attacker moves the cheapest constituents only, each by at most p.legCap (a leg that strays further than that is dropped by the
 *     index methodology), filled greedily by index move per dollar; feasible only when x <= legCap x the measured weight.
 * The on-chain leg (Binance Alpha) costs what the Jupiter curve says. Unmeasured legs cost nothing here, so the cost is a lower bound.
 */
export function indexCost(set: IndexSet, dex: Curve, side: Side, p: Params, x: number) {
  const cost = (l: IndexLeg, y: number) => (l.kind === "chain" ? curveAt(dex, y) : l.kind === "dex" ? cpCost(side === "up" ? l.up : l.down, side, y) : cexAt(side === "up" ? l.up : l.down, y, p.depthExp));
  const legs = set.legs.filter((l) => l.w > 0 && (l.kind === "chain" ? dex.length > 1 : (side === "up" ? l.up : l.down) > 0));
  if (!legs.length || !(x > 0)) return { cost: 0, door: "none", chain: 0 };
  const A = { cost: legs.reduce((a, l) => a + cost(l, x), 0), door: "all legs", chain: legs.filter((l) => l.kind === "chain").reduce((a, l) => a + cost(l, x), 0) };
  const W = legs.reduce((a, l) => a + l.w, 0);
  if (x > p.legCap * W + 1e-12) return A;
  const eff = legs.map((l) => ({ l, e: (l.w * p.legCap) / Math.max(cost(l, p.legCap), 1e-9) })).sort((u, v) => v.e - u.e);
  let rem = x, c = 0, chain = 0;
  const used: string[] = [];
  for (const { l } of eff) {
    if (rem <= 1e-12) break;
    const take = Math.min(rem, l.w * p.legCap);
    const cc = cost(l, take / l.w);
    c += cc;
    if (l.kind === "chain") chain += cc;
    used.push(l.id);
    rem -= take;
  }
  return c > 0 && c < A.cost ? { cost: c, door: used.join(" + "), chain } : A;
}

/** The index path: for each venue with a public index, that venue's OI against the cost of moving its own index. The worst venue sets the path. */
export function indexPaths(inp: MarketInputs, side: Side, p: Params) {
  type IP = { f: FuelMap; Q: number; moveQ: number; spark: number; k: number; F: (x: number) => number; venue: string; door: string; chainShare: number; measured: number; lowerBound: boolean };
  let out: null | IP = null;
  let any: null | IP = null; // the worst venue regardless of how much of its index is measured
  for (const set of inp.index ?? []) {
    if (!(set.oi > 0) || !set.legs.some((l) => (side === "up" ? l.up : l.down) > 0 || l.kind === "chain")) continue;
    const dex = side === "up" ? inp.dex.up : inp.dex.down;
    const f = fuelMap(inp, side, p, { oi: set.oi });
    const Q = p.qShare * f.levOi;
    const idx = f.cum.findIndex((c) => c >= Q);
    const moveQ = idx >= 0 ? f.moves[idx] : xMaxFor(side);
    const F = (x: number) => indexCost(set, dex, side, p, x).cost;
    const at = indexCost(set, dex, side, p, moveQ);
    const spark = at.cost;
    const k = spark > 0 ? Q / spark : Infinity;
    const measured = measuredWeight(set);
    const cur: IP = { f, Q, moveQ, spark, k, F, venue: set.venue, door: at.door, chainShare: spark > 0 ? at.chain / spark : 0, measured, lowerBound: measured < INDEX_MIN_MEASURED };
    if (!any || k > any.k) any = cur;
    if (!cur.lowerBound && (!out || k > out.k)) out = cur;
  }
  // out: the worst venue whose index is measured well enough to set the rating (null if none); any: the worst venue of all, a lower bound when its measured weight is under the threshold
  return out || any ? { set: out, any } : null;
}

/** The worst venue index, whether or not it is measured well enough to set the rating (the v1.4 shape, with measured and lowerBound added). */
export function indexPath(inp: MarketInputs, side: Side, p: Params) {
  const r = indexPaths(inp, side, p);
  return r ? (r.any as NonNullable<typeof r.any>) : null;
}

export function rateSide(inp: MarketInputs, side: Side, p: Params): SideResult {
  const sp = sparkAt(inp, side, p);
  const kSpot = sp.spark > 0 ? sp.Q / sp.spark : Infinity;
  const pp = perpPath(inp, side, p);
  const ipAll = indexPaths(inp, side, p);
  const ip = ipAll?.set ?? null; // a venue index measured on at least INDEX_MIN_MEASURED of its weight
  const ipShow = ip ?? ipAll?.any ?? null; // what is reported: the worst venue, even when it is only a lower bound
  // v1.5: the rating is the worst of three firebreaks: spot books, perp books and the venue index. An index whose measured weight is under INDEX_MIN_MEASURED is a lower bound: it cannot set the rating
  let path: "spot" | "perp" | "index" = "spot";
  let best: { f: FuelMap; Q: number; moveQ: number; spark: number; F: (x: number) => number } = sp;
  let bestK = kSpot;
  if (pp && pp.k > bestK) (path = "perp", best = pp, bestK = pp.k);
  if (ip && ip.k > bestK) (path = "index", best = ip, bestK = ip.k);
  const lowerBound = Boolean(ipAll?.any && ipAll.any.lowerBound && ipAll.any.k > bestK);
  const { f, Q, moveQ, spark, F } = best;
  const Fsol = firebreak(inp, side, p, "solana");
  const Fcex = firebreak(inp, side, p, "cex");
  // the Solana / CEX split is read on the spot path, except when the index path sets the rating: then it is the share of the index cost that is the on-chain leg
  const sparkSolana = path === "index" && ip ? spark * ip.chainShare : Fsol(sp.moveQ);
  const sparkCex = path === "index" && ip ? spark * (1 - ip.chainShare) : Fcex(sp.moveQ);
  const k = spark > 0 ? Q / spark : Infinity;
  let cls = classOf(k);
  const d2 = side === "up" ? inp.cex.up : inp.cex.down;
  const solanaOnlyOverride =
    d2 < EXTREME_SOLANA_ONLY.minCexDepth && spark < EXTREME_SOLANA_ONLY.maxSpark && Q >= EXTREME_SOLANA_ONLY.minQ;
  if (solanaOnlyOverride) cls = "extreme";
  return {
    side,
    levOi: f.levOi,
    q: Q,
    moveQ,
    spark,
    sparkSolana,
    sparkCex,
    k,
    cls,
    solanaShare: path === "index" ? (ip?.chainShare ?? 0) : sp.spark > 0 ? sparkSolana / sp.spark : 0,
    path,
    kIndex: ipShow ? ipShow.k : null, sparkIndex: ipShow ? ipShow.spark : null, indexVenue: ipShow?.venue ?? null, indexLeg: ipShow?.door ?? null,
    indexMeasured: ipShow ? ipShow.measured : null, pathUsed: path, lowerBound,
    kSpot,
    kPerp: pp ? pp.k : null,
    sparkPerp: pp ? pp.spark : null,
    perpOi: inp.perp?.oi ?? null,
    fuelRatio5: inp.oi / Math.max(F(0.05), 1),
    firebreak2: F(0.02),
    firebreak5: F(0.05),
    solana2: Fsol(0.02),
    spread: cascade(F, f, spark, p, side),
    solanaOnlyOverride,
  };
}

export function worse(a: SideResult, b: SideResult): SideResult {
  const ia = CLASS_INDEX[a.cls];
  const ib = CLASS_INDEX[b.cls];
  if (ia !== ib) return ia > ib ? a : b;
  return a.k >= b.k ? a : b;
}

/** Book spark on Hyperliquid: HL's own OI and leverage cap against HL's perp book only. */
export function bookSpark(inp: MarketInputs, side: Side, p: Params) {
  if (!inp.book || !inp.hl) return null;
  const f = fuelMap(inp, side, p, { oi: inp.hl.oi, scope: "hl" });
  const Q = p.qShare * f.levOi;
  const idx = f.cum.findIndex((c) => c >= Q);
  const moveQ = idx >= 0 ? f.moves[idx] : xMaxFor(side);
  const spark = bookAt(side === "up" ? inp.book.up : inp.book.down, moveQ);
  return { levOi: f.levOi, q: Q, moveQ, spark, k: spark > 0 ? Q / spark : Infinity, cls: classOf(spark > 0 ? Q / spark : Infinity) };
}

/**
 * Suggested OI cap. In this model Spark@Q does not depend on the OI level (Q and the fuel map
 * scale together), while k scales linearly with OI. So the OI at which the worse side would rate
 * at most `targetK` is OI × targetK / k.
 */
export function suggestedOiCap(oi: number, k: number, targetK = 1.5) {
  return k > 0 && Number.isFinite(k) ? (oi * targetK) / k : null;
}

/** Spark calculator: what a given spend does (no cascade). */
export function spend(inp: MarketInputs, side: Side, p: Params, usd: number, mode: FirebreakMode = "spot") {
  const F = firebreak(inp, side, p, mode);
  const f = fuelMap(inp, side, p);
  const x = invert(F, usd, xMaxFor(side));
  const burn = fuelAt(f, x);
  const Fsol = firebreak(inp, side, p, "solana");
  return { x, burn, k: usd > 0 ? burn / usd : 0, solanaLeg: mode === "cex" ? 0 : Fsol(x), F, f };
}
