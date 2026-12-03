// Model v1.6 display and honesty fields (R4). Pure: everything here derives from the rated market, so `npm run reproduce` recomputes it.
//  - hero: the one sentence, naming only the venue that sets the rating, with the Q basis and the age of every input behind it;
//  - classStability: how firmly the class holds across the sensitivity rows and the k band;
//  - capView: the OI cap led by its band, per path (the index path's k belongs to one venue's OI, not to all of them), as a multiple of liquid depth;
//  - solanaFuel: Solana-native perp OI (Pacifica, Phoenix, Backpack, Jupiter Perps) and what the board does and does not count;
//  - footnotes: OI conventions and merges that move the number.
import { CLASSES, CLASS_INDEX, type ClassId, type Side } from "./model/params";
import { classOf as classOfK } from "./model/model";
import type { SideSummary } from "./types";

/** The wording used everywhere the board says what Q is. The liquidation check (docs/LIQ-CHECK.md) found that realised liquidations on Gate came to a small
 * fraction of what the fuel map implies for the same move, so Q is described as leveraged positions inside the range, not as liquidations that would happen. */
export const Q_WORDING = {
  verb: "puts",
  noun: "of leveraged {who}s inside the liquidation range",
  short: "leveraged longs/shorts inside the liquidation range",
  retired: "would trigger $X of liquidations",
  why: "Realised liquidations on Gate, over hard moves, were a small fraction of what the fuel map implies for the same move (docs/LIQ-CHECK.md). Q is the leveraged open interest the model places inside the move, not a forecast of what liquidates.",
} as const;

const r0 = (x: number) => Math.round(x);
const r4 = (x: number) => Math.round(x * 1e4) / 1e4;
const label = (c: ClassId) => CLASSES.find((x) => x.id === c)?.label ?? c;
export const classThresholds = CLASSES.filter((c) => c.min > 0).map((c) => ({ cls: c.id, k: c.min }));

export type ClassStability = {
  side: Side; cls: ClassId; k: number;
  /** sensitivity rows other than the base row, and how many put the worse side in each class */
  rows: number; flipCount: number; counts: Partial<Record<ClassId, number>>;
  higher: { cls: ClassId; rows: number } | null; lower: { cls: ClassId; rows: number } | null;
  /** the k band's class at each end and at its geometric middle */
  band: { lo: ClassId; hi: ClassId; midK: number; mid: ClassId } | null;
  /** the nearest class thresholds: k needed to move up or down, and how far k is from them (ratio) */
  nextUp: { cls: ClassId; threshold: number; ratio: number } | null; nextDown: { cls: ClassId; threshold: number; ratio: number } | null;
  /** the rows that flip the class, most extreme first */
  flips: { group: string; label: string; cls: ClassId; k: number }[];
  /** "Moderate, could be High" when a class above or below takes a fifth of the rows or the band crosses a threshold */
  text: string; firm: boolean;
};

type SensRow = { group: string; label: string; up: { cls: ClassId; k: number }; down: { cls: ClassId; k: number } };

export function classStability(side: Side, cls: ClassId, k: number, sens: SensRow[], kBand: { lo: number; hi: number } | null): ClassStability {
  const rows = sens.filter((r) => r.group !== "Base");
  const counts: Partial<Record<ClassId, number>> = {};
  for (const r of rows) counts[r[side].cls] = (counts[r[side].cls] ?? 0) + 1;
  const n = rows.length || 1;
  const idx = CLASS_INDEX[cls];
  let higher: ClassStability["higher"] = null, lower: ClassStability["lower"] = null;
  for (const [c, m] of Object.entries(counts) as [ClassId, number][]) {
    if (CLASS_INDEX[c] > idx && (!higher || m > higher.rows)) higher = { cls: c, rows: m };
    if (CLASS_INDEX[c] < idx && (!lower || m > lower.rows)) lower = { cls: c, rows: m };
  }
  const flipRows = rows.filter((r) => r[side].cls !== cls);
  const band = kBand ? { lo: classOfK(kBand.lo), hi: classOfK(kBand.hi), midK: r4(Math.sqrt(kBand.lo * kBand.hi)), mid: classOfK(Math.sqrt(kBand.lo * kBand.hi)) } : null;
  const above = CLASSES.find((c) => c.min > k) ?? null;
  const below = [...CLASSES].reverse().find((c) => c.min <= k && c.min > 0) ?? null;
  const nextUp = above ? { cls: above.id, threshold: above.min, ratio: r4(above.min / k) } : null;
  const nextDown = below && CLASS_INDEX[below.id] === idx ? { cls: CLASSES[idx - 1].id, threshold: below.min, ratio: r4(below.min / k) } : null;
  const crossUp = Boolean(band && CLASS_INDEX[band.hi] > idx), crossDown = Boolean(band && CLASS_INDEX[band.lo] < idx);
  const fifth = (x: { rows: number } | null) => Boolean(x && x.rows / n >= 0.2);
  const showUp = fifth(higher) || (crossUp && Boolean(higher));
  const showDown = fifth(lower) || (crossDown && Boolean(lower));
  let text = label(cls);
  if (showUp && (!showDown || (higher!.rows >= lower!.rows))) text = `${label(cls)}, could be ${label(higher!.cls)}`;
  else if (showDown) text = `${label(cls)}, could be ${label(lower!.cls)}`;
  const firm = !showUp && !showDown;
  const flips = flipRows.sort((a, b) => Math.abs(Math.log(b[side].k / k)) - Math.abs(Math.log(a[side].k / k))).slice(0, 8).map((r) => ({ group: r.group, label: r.label, cls: r[side].cls, k: r4(r[side].k) }));
  return { side, cls, k: r4(k), rows: rows.length, flipCount: flipRows.length, counts, higher, lower, band, nextUp, nextDown, flips, text, firm };
}

export type CapView = {
  leadWith: "band";
  band: { low: number | null; high: number | null; rows: number; saturated: number } | null;
  cap: number | null;
  /** +-2% depth of the liquid set (exchanges with trust score 9 or more), and the cap as a multiple of the thinner side */
  liquidDepth: { up: number; down: number; min: number };
  capToLiquidDepth: number | null;
  bandToLiquidDepth: { low: number | null; high: number | null };
  /** which path set the rating, and whose open interest its k belongs to */
  setBy: { path: "spot" | "perp" | "index"; venue: string | null; scope: "venue" | "all traced venues"; scopeOi: number };
  /** every path's own cap: OI x 1.5 / k on the open interest that path's k is built from */
  byPath: { path: "spot" | "perp" | "index"; venue: string | null; k: number; scope: "venue" | "all traced venues"; scopeOi: number; cap: number | null }[];
  /** index path only: the cap on that one venue's OI (the other venues are not constrained by this path) */
  venueCap: { venue: string; oi: number; cap: number | null } | null;
  note: string;
};

export function capView(w: SideSummary, tracedOi: number, indexSets: { venue: string; oi: number }[], band: CapView["band"], cap: number | null, liquid: { up: number; down: number }): CapView {
  const target = 1.5;
  const capOf = (oi: number, k: number | null | undefined) => (k != null && Number.isFinite(k) && k > target && oi > 0 ? r0((oi * target) / k) : null);
  const path = (w.pathUsed ?? w.path ?? "spot") as "spot" | "perp" | "index";
  const iset = w.indexVenue ? indexSets.find((x) => x.venue === w.indexVenue) : undefined;
  const byPath: CapView["byPath"] = [{ path: "spot", venue: null, k: w.kSpot ?? w.k, scope: "all traced venues", scopeOi: r0(tracedOi), cap: capOf(tracedOi, w.kSpot ?? w.k) }];
  if (w.kPerp != null) byPath.push({ path: "perp", venue: null, k: w.kPerp, scope: "all traced venues", scopeOi: r0(w.perpOi ?? tracedOi), cap: capOf(w.perpOi ?? tracedOi, w.kPerp) });
  if (w.kIndex != null && iset) byPath.push({ path: "index", venue: iset.venue, k: w.kIndex, scope: "venue", scopeOi: r0(iset.oi), cap: capOf(iset.oi, w.kIndex) });
  const setScope = path === "index" && iset ? { scope: "venue" as const, scopeOi: r0(iset.oi) } : { scope: "all traced venues" as const, scopeOi: r0(tracedOi) };
  const min = Math.min(liquid.up, liquid.down);
  const lq = (x: number | null) => (x != null && min > 0 ? r4(x / min) : null);
  return {
    leadWith: "band", band, cap, liquidDepth: { up: r0(liquid.up), down: r0(liquid.down), min: r0(min) }, capToLiquidDepth: lq(cap), bandToLiquidDepth: { low: lq(band?.low ?? null), high: lq(band?.high ?? null) },
    setBy: { path, venue: path === "index" ? w.indexVenue ?? null : null, ...setScope }, byPath,
    venueCap: path === "index" && iset ? { venue: iset.venue, oi: r0(iset.oi), cap: capOf(iset.oi, w.kIndex ?? w.k) } : null,
    note: path === "index"
      ? `The rating comes from ${w.indexVenue}'s index, whose k is built from ${w.indexVenue}'s own open interest, so the cap that follows applies to ${w.indexVenue}'s OI; the other venues are limited only by the spot and perp paths (see byPath).`
      : "The rating comes from the spot or perp books, whose k is built from the open interest of all traced venues, so the cap applies to the traced total.",
  };
}

export type Footnote = { code: string; text: string };
export const CONVENTION_NOTE = "Open interest is counted at Coingecko's figure on Binance, Gate, Bybit, OKX, MEXC and Hyperliquid (Coingecko halves the raw figure on Bybit, MEXC and Hyperliquid, where the venue's own API counts both sides) and at twice Coingecko's figure on Bitget and KuCoin (whose raw figure we judged to be one-sided). Every market lists the other readings as ablations.";

export function footnotes(symbol: string, aggregateOi: number, tracedOi: number, convExtra: number, mergeNote: string | null): Footnote[] {
  const out: Footnote[] = [];
  if (aggregateOi > 0 && tracedOi > aggregateOi * 1.05) {
    const pct = Math.round((tracedOi / aggregateOi - 1) * 100);
    out.push({ code: "traced_above_underlying", text: `${symbol}: traced open interest is ${pct}% above Coingecko's underlying figure (${Math.round((convExtra / Math.max(aggregateOi, 1)) * 100)} points of it from counting Bitget and KuCoin at twice Coingecko's figure; the rest from venues whose rows Coingecko sums under another underlying).` });
  }
  if (mergeNote) out.push({ code: "merged_underlyings", text: mergeNote });
  return out;
}

export type DriftFuel = {
  /** counted: in traced OI as a venue row; verified: decoded and checked but not counted (DRIFT_IN_RATING off or dust); unverified: decode failed its checks, kept out; not-listed: no Drift perp for this token */
  status: "counted" | "verified" | "unverified" | "not-listed";
  market: string | null;
  /** users' long and short base amounts as read, in tokens (times the market's unit) */
  longTokens: number; shortTokens: number;
  /** one-sided open interest counted: the mean of the long and short sides at Coingecko's price; the rated side's own figure beside it */
  oiUsd: number; longUsd: number; shortUsd: number; ratedSideUsd: number; ratedSide: "long" | "short";
  maxLev: number; at: number; slot: number;
  /** how the decode was checked */
  check: string;
};
export type SolanaFuel = {
  /** Solana-native perp venues counted in traced OI (Pacifica, Phoenix, Backpack, Jupiter Perps, Drift) */
  counted: { id: string; name: string; oi: number }[]; countedOi: number; countedShare: number;
  /** Jupiter Perps, read from the pool's custody accounts on mainnet. Convention: counted in traced OI as (long + short) / 2, the same one-sided figure as an exchange row; the rated side's own on-chain figure is shown beside it */
  jupiter: { longOi: number; shortOi: number; countedOi: number; ratedSideOi: number; ratedSide: "long" | "short"; kIfRatedSideCounted: number; convention: string } | null;
  /** v1.8: Drift, read on-chain from the PerpMarket accounts (worker/drift.ts) */
  drift: DriftFuel;
  /** Solana-native perp OI over traced OI */
  solanaShare: number;
  /** v1.8: the traced OI split into Solana-native venues and centralised or off-Solana venues */
  split: { solanaNative: { oi: number; share: number; venues: { id: string; name: string; oi: number }[] }; cex: { oi: number; share: number }; text: string };
};
export const JUPITER_CONVENTION = "Jupiter Perps open interest is counted as (long + short) / 2, the one-sided figure every exchange row uses (Coingecko and Binance report one side of the book). The pool's two sides differ (SOL: longs about 5.7 times the shorts), so the rated side's own on-chain figure is shown beside the counted one: a drop liquidates the long side, a rise the short side. Both are exact custody aggregates (locked tokens at the oracle price; globalShortSizes), checked against Jupiter's own API.";
export const DRIFT_CHECK = "Decoded from the PerpMarket account of the Drift program on Solana mainnet. Drift's data API is unreachable from the worker and Coingecko has no Drift tickers, so no published figure exists to compare with; the decode is verified by Drift's own accounting identity (long + short = with-AMM + with-LP, exact) and by the market name and index agreeing with the account address.";
export function solanaFuel(
  counted: { id: string; name: string; oi: number }[], traced: number, jup: { longOi: number; shortOi: number } | null, side: Side, k: number,
  drift: { name: string; long: number; short: number; mult: number; maxLev: number; verified: boolean; at: number; slot: number } | null = null, price = 0,
): SolanaFuel {
  const cOi = counted.reduce((a, v) => a + v.oi, 0);
  const jCounted = counted.find((v) => v.id === "jupiter_perps")?.oi ?? (jup ? (jup.longOi + jup.shortOi) / 2 : 0);
  const rated = jup ? (side === "down" ? jup.longOi : jup.shortOi) : 0;
  const dCounted = counted.find((v) => v.id === "drift");
  const lu = drift ? drift.long * drift.mult * price : 0, su = drift ? Math.abs(drift.short) * drift.mult * price : 0;
  const driftOut: DriftFuel = drift
    ? { status: dCounted ? "counted" : drift.verified ? "verified" : "unverified", market: drift.name, longTokens: r0(drift.long * drift.mult), shortTokens: r0(Math.abs(drift.short) * drift.mult), oiUsd: r0((lu + su) / 2), longUsd: r0(lu), shortUsd: r0(su), ratedSideUsd: r0(side === "down" ? lu : su), ratedSide: side === "down" ? "long" : "short", maxLev: drift.maxLev, at: drift.at, slot: drift.slot, check: DRIFT_CHECK }
    : { status: "not-listed", market: null, longTokens: 0, shortTokens: 0, oiUsd: 0, longUsd: 0, shortUsd: 0, ratedSideUsd: 0, ratedSide: side === "down" ? "long" : "short", maxLev: 0, at: 0, slot: 0, check: DRIFT_CHECK };
  const share = traced > 0 ? r4(cOi / traced) : 0;
  const cex = Math.max(0, traced - cOi);
  return {
    counted, countedOi: r0(cOi), countedShare: share,
    jupiter: jup ? { longOi: r0(jup.longOi), shortOi: r0(jup.shortOi), countedOi: r0(jCounted), ratedSideOi: r0(rated), ratedSide: side === "down" ? "long" : "short", kIfRatedSideCounted: r4(traced > 0 ? (k * (traced - jCounted + rated)) / traced : k), convention: JUPITER_CONVENTION } : null,
    drift: driftOut,
    solanaShare: share,
    split: {
      solanaNative: { oi: r0(cOi), share, venues: counted },
      cex: { oi: r0(cex), share: traced > 0 ? r4(cex / traced) : 0 },
      text: cOi > 0 ? `${(share * 100).toFixed(share < 0.1 ? 1 : 0)}% of the traced open interest sits on Solana-native perps (${counted.map((v) => v.name).join(", ")}); the rest is on centralised or off-Solana venues.` : "None of the traced open interest sits on a Solana-native perp: the leverage behind this token is offshore.",
    },
  };
}

export type Hero = {
  /** the sentence the board shows */
  sentence: string;
  /** what set the rating: the venue's index, or the pooled spot or perp books */
  setBy: { path: "spot" | "perp" | "index"; venue: string | null; text: string };
  /** how Q is built */
  qBasis: string;
  q: number; spark: number; k: number; side: Side;
  /** minutes since each input behind the number was read */
  agesMin: Record<string, number>;
  oldestMin: number;
  wording: typeof Q_WORDING;
};

export function agesMinutes(ages: Record<string, number>, now: number, extra: Record<string, number | null | undefined> = {}) {
  const out: Record<string, number> = {};
  for (const [k, t] of Object.entries({ ...ages, ...extra })) if (t && t > 0) out[k] = Math.max(0, Math.round((now - t) / 60_000));
  return out;
}

export function heroFor(symbol: string, w: SideSummary, usd: (x: number) => string, hedged: number, skew: { measured: boolean; longShare: number | null; source: string | null } | undefined, indexOi: number | null, agesMin: Record<string, number>): Hero {
  const path = (w.pathUsed ?? w.path ?? "spot") as "spot" | "perp" | "index";
  const venue = path === "index" ? w.indexVenue ?? null : null;
  const who = w.side === "up" ? "short" : "long", act = w.side === "up" ? "buying" : "selling";
  const setText = path === "index" && venue ? `${venue}'s index` : path === "perp" ? "the perp order books" : "the spot order books";
  const band = w.sparkBand && w.sparkBand.hi > w.sparkBand.lo * 1.05 ? ` (range ${usd(w.sparkBand.lo)} to ${usd(w.sparkBand.hi)})` : "";
  const where = venue ? ` on ${venue}` : "";
  const sentence = `${symbol}${where}: about ${usd(w.spark)}${band} of spot ${act} puts ${usd(w.q)} of leveraged ${who}s inside the liquidation range.`;
  const sk = skew?.measured ? `${Math.round((skew.longShare ?? 0.5) * 100)}% long (${skew.source})` : "long/short assumed even";
  const qBasis = `Q is the leveraged ${who} open interest the model places inside the ${(w.moveQ * 100).toFixed(1)}% move, Central scenario: ${indexOi != null && path === "index" ? `${venue}'s own open interest of ${usd(indexOi)}` : "open interest on every traced venue"}, ${Math.round(hedged * 100)}% assumed hedged, ${sk}. It is leveraged positions inside the range, not a forecast of what liquidates (docs/LIQ-CHECK.md).`;
  const oldestMin = Math.max(0, ...Object.values(agesMin));
  return { sentence, setBy: { path, venue, text: setText }, qBasis, q: r0(w.q), spark: r0(w.spark), k: r4(w.k), side: w.side, agesMin, oldestMin, wording: Q_WORDING };
}

// ---------------------------------------------------------------------------------------------------------------------
// Board level (R4 item 5): is "no market rates Low" the model or the universe? A no-model baseline (traced OI over the +-2% depth of the liquid set)
// ranks the same markets; the rank correlation and the door that sets each rating are published with the board.
// ---------------------------------------------------------------------------------------------------------------------
const rank = (x: number[]) => {
  const idx = x.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const r = new Array(x.length).fill(0);
  for (let i = 0; i < idx.length;) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    for (let t = i; t <= j; t++) r[idx[t][1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return r;
};
export function spearman(x: number[], y: number[]) {
  const a = rank(x), b = rank(y), n = a.length;
  if (n < 3) return null;
  const ma = a.reduce((s, v) => s + v, 0) / n, mb = b.reduce((s, v) => s + v, 0) / n;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < n; i++) { sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) ** 2; sbb += (b[i] - mb) ** 2; }
  return saa > 0 && sbb > 0 ? sab / Math.sqrt(saa * sbb) : null;
}

export type BaselineCheck = {
  n: number;
  baseline: string;
  spearman: number | null;
  /** how many rated markets each door sets, and how many classes are present */
  doors: { spot: number; perp: number; index: number };
  lowCount: number;
  rows: { coin: string; symbol: string; k: number; kRank: number; baseline: number; baselineRank: number; rankGap: number; door: "spot" | "perp" | "index" }[];
  reading: string;
  anchors: null;
  anchorsNote: string;
};

export function baselineCheck(items: { coin: string; symbol: string; k: number; cls: ClassId; door: "spot" | "perp" | "index"; oi: number; liquidUp: number; liquidDown: number }[]): BaselineCheck {
  const base = items.map((m) => m.oi / Math.max(Math.min(m.liquidUp, m.liquidDown), 1));
  const ks = items.map((m) => m.k);
  const kr = rank(ks), br = rank(base);
  const rho = spearman(ks, base);
  const doors = { spot: 0, perp: 0, index: 0 };
  for (const m of items) doors[m.door]++;
  const low = items.filter((m) => m.cls === "low").length;
  const rows = items.map((m, i) => ({ coin: m.coin, symbol: m.symbol, k: r4(m.k), kRank: kr[i], baseline: r4(base[i]), baselineRank: br[i], rankGap: kr[i] - br[i], door: m.door })).sort((a, b) => b.k - a.k);
  const rhoText = rho == null ? "not computable" : rho.toFixed(2);
  return {
    n: items.length,
    baseline: "traced open interest divided by the +-2% spot depth of the liquid set (the thinner side): no model, no index, no fuel map",
    spearman: rho == null ? null : r4(rho),
    doors, lowCount: low, rows,
    reading: `Rank correlation between k and the no-model baseline across ${items.length} rated markets: ${rhoText}. ${low === 0 ? "No market rates Low, and the baseline agrees these are all thin: " : `${low} market${low === 1 ? "" : "s"} rate Low: `}these are the top Coingecko perp underlyings by open interest on Solana-quoted tokens, whose spot depth is small next to their open interest. The venue index sets ${doors.index} of ${items.length} ratings (spot ${doors.spot}, perp ${doors.perp}) because it is the cheapest of the three firebreaks by construction, not because of a tilt toward High.`,
    anchors: null,
    anchorsNote: "Reference anchors (BTC, ETH, large-cap Solana names rated with the same model, outside the ranking) are not published in v1.6: they would cost Coingecko calls and are not part of the frozen scoring.",
  };
}

/** The published summary of scripts/liq-check.ts (record/liq-check.json); the full event list stays in data/evidence/liq-check.json */
export type LiqBucket = {
  range: string; events: number; zeroLiqShare: number | null; medianRealisedShare: number | null; meanRealisedShare: number | null; meanImpliedShare: number | null;
  ratioOfMeans: number | null; medianRatio: number | null;
  /** within the bucket: Spearman correlation of the fuel map's implied share with the realised share (rank skill at equal move size) */
  spearman: number | null;
  /** v1.8: 95% bootstrap interval of the Spearman value (2,000 resamples) and the same value split by side (rises and falls) */
  spearmanCI?: [number, number] | null;
  spearmanBySide?: { side: "up" | "down"; events: number; spearman: number | null }[];
  /** Binance open interest in tokens across the same windows (the deleveraging test) */
  binance: { events: number; medianTokenOiChange: number | null; medianRealisedDrop: number | null; meanImpliedShare: number | null; ratioOfMeans: number | null };
};
export type LiqCut = { label: string; events: number; coins: number; ratioOfMeans: number | null; meanRealisedShare: number | null; meanImpliedShare: number | null; binanceEvents: number; binanceMedianTokenOiChange: number | null };
export type LiqCheckSummary = {
  /** v1.8: cuts by side (a flush is a fall that liquidates longs, a squeeze a rise that liquidates shorts) */
  bySide?: { hardFlush: LiqCut; hardSqueeze: LiqCut; allFlush: LiqCut; allSqueeze: LiqCut };
  /** v1.8: how few coins the hard moves come from */
  concentration?: { hardMoveEvents: number; coins: number; top: { symbol: string; events: number }[]; topCoinShare: number | null; topCoinSymbol: string | null };
  /** v1.8: the number of 5%-or-more windows (the 28 hard moves of 12% or more are hardMoveEvents; the two must never be confused) */
  windows5pct?: number;
  at: number; venue: string; windowHours: number; minMovePct: number; marketsWithData: number; hours: number; events: number;
  medianRatio: number | null; pooledRatio: number | null; hardMoveEvents: number; hardMoveRatioOfMeans: number | null; spearmanPooled: number | null;
  buckets: LiqBucket[];
  binance: {
    source: string; events: number; hardMoveEvents: number; medianTokenOiChangeHard: number | null; medianTokenOiChangeAll: number | null; medianImpliedShareHard: number | null; fellByHalfOfImplied: number | null;
    fightFlush: { from: number; move: number; binanceTokenOiChange: number | null; impliedShare: number; gateRealisedShare: number } | null;
  };
  verdict: "far-from-1" | "near-1";
  /** one plain sentence for the page and the film */
  headline: string;
  /** what k is for: a rank and review trigger, not a liquidation estimate */
  whatKIsFor: string;
  wording: { verb: string; text: string };
  doc: string;
};
