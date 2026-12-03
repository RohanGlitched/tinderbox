// Pure assembly of one market's rating from stored inputs (scanner) and curves (ladder sweep).
// Used by worker/rate.ts and scripts/reproduce-board.ts, so the board is recomputable offline.
import { PERP_STEPS, bookAt, bookSpark, dexCurve, fuelBands, fuelMap, ladderImpacts, rateSide, worse, type Ladder, type MarketInputs, type SideResult, firebreak, fuelAt } from "./model/model";
import { classOf } from "./model/model";
import { STALE_BY_SOURCE, STALE_MS, paramsFor, floatHedgeCap, type ScenarioId, type Side, CLASS_INDEX, type Params, type ClassId, CLASSES } from "./model/params";
import { MODEL_VERSION } from "./model/params";
import { cannotRate, gateMarket } from "./gate";
import { cleanDepth, trustWeight, type DepthOut } from "./depth";
import { COVERAGE_FLOOR, OI_CONVENTION, adjustedVenues, tracedOiOf } from "./oi";
import { indexPath, INDEX_MIN_MEASURED, measuredWeight, type IndexSet } from "./model/model";
import { cpmmImpact, reserveSummary } from "./model/poolmath";
import { referencePrice } from "./refprice";
import { dexFamily, perpVenueOf, perSideReserve, type DexLeg } from "./dexlegs";
import { agesMinutes, capView, classStability, CONVENTION_NOTE, footnotes, heroFor, solanaFuel } from "./v16";
import { smoothHeadline, type HistPoint } from "./smooth";
import type { BookSummary, CalEntry, FloatInfo, MarketFile, SensitivityRow, SideSummary, Slat, StoredLs } from "./types";

export type StoredInputs = {
  coin: string; symbol: string; name: string; image: string; mint: string; mintInfo: MarketFile["mintInfo"];
  underlying: MarketFile["underlying"];
  venues: MarketFile["venues"]; venuesAt: number;
  depth: MarketFile["depth"];
  pools: MarketFile["pools"]; poolsAt: number;
  chart: { prices: [number, number][]; vols: [number, number][] } | null; chartAt: number;
  hl: (MarketFile["hl"] & { impactPxs: string[] | null; dayNtlVlm: number }) | null;
  book: { mid: number; up: [number, number][]; down: [number, number][]; at: number } | null;
  /** v1.3: perp books (Gate, Bitget, Binance where reachable) and measured long/short, from worker/micro.ts */
  perp?: { books: PerpBookStored[]; at: number } | null;
  ls?: StoredLs | null;
  /** v1.4: circulating market cap, FDV, circulating supply and 24 h volume (Coingecko /coins/{id}, read by the depth job) */
  /** v1.4: Jupiter Perps (on-chain, mainnet read) long and short OI for this market, when the pool lists it */
  jupiterPerps?: { longOi: number; shortOi: number; at: number } | null;
  /** v1.8: the Drift PerpMarket read on-chain (base units), whether or not it is counted in the venue rows */
  drift?: { name: string; long: number; short: number; mult: number; maxLev: number; verified: boolean; at: number; slot: number } | null;
  float?: { marketCap: number | null; fdv: number | null; circulating: number | null; volume24h: number | null; at: number } | null;
  index?: { venue: string; constituents: { exchange: string; weight: number }[]; at: number }[] | null;
  /** v1.5: off-Solana DEX constituents of the venue indexes, priced from Coingecko onchain pools (worker/pipeline.ts) */
  dexLegs?: DexLeg[] | null;
};
export type PerpBookStored = { venue: string; symbol: string; mid: number; up: [number, number][]; down: [number, number][]; reachUp: number; reachDown: number; at: number };
export type StoredCurves = {
  coin: string; at: number; startedAt: number; source: string;
  buy: { usd: number; out: number; route: string[] }[];
  sell: { usd: number; inAmount: number; usdOut: number; route: string[] }[];
  errors: string[];
  /** v1.3: Coingecko's price when the sweep ran, and the price Jupiter's $100 quote implies (the gate compares these two) */
  refPrice?: number | null; refPriceAt?: number | null; jupPrice?: number | null;
};

/** OI on the venues we can read, never above the aggregate: what the rating uses (v1.3). The aggregate is context. */
export function tracedOi(s: Pick<StoredInputs, "venues" | "underlying">) {
  return tracedOiOf(s.venues, s.underlying.oi);
}

const EX_ALIAS: Record<string, string> = {
  coinbase: "gdax", gdax: "gdax", okx: "okex", okex: "okex", gateio: "gate", gate: "gate", mexc: "mxc", bybit: "bybit_spot", binance: "binance",
  kucoin: "kucoin", bitget: "bitget", kraken: "kraken", bitstamp: "bitstamp", huobi: "huobi", htx: "huobi", cryptocom: "crypto_com", bingx: "bingx", bitfinex: "bitfinex", upbit: "upbit",
};
const INDEX_VENUE: Record<string, string> = { Binance: "binance_futures", Bybit: "bybit" };

/**
 * v1.4 index sets: for each perp venue with a published index, the constituents as legs. A constituent that is a spot exchange
 * becomes a leg with that exchange's +-2% book (the biggest non-duplicate book by volume); Binance Alpha becomes an on-chain leg read
 * from the Jupiter curve; anything else (another DEX, a perp used as a reference) is counted as unmeasured weight and never guessed.
 */
export function indexInputs(s: StoredInputs, rows: DepthOut["rows"]): IndexSet[] | null {
  const out: IndexSet[] = [];
  for (const x of s.index ?? []) {
    const vid = INDEX_VENUE[x.venue];
    const oi = adjustedVenues(s.venues).find((v) => v.id === vid)?.oi ?? 0;
    if (!(oi > 0)) continue;
    const legs: IndexSet["legs"] = [];
    let unmeasured = 0;
    for (const c of x.constituents) {
      const key = c.exchange.toLowerCase().replace(/[^a-z]/g, "");
      if (/alpha/.test(key)) { legs.push({ id: "binance_alpha", w: c.weight, kind: "chain", up: 0, down: 0 }); continue; }
      const pv = perpVenueOf(c.exchange);
      if (pv) {
        const b = s.perp?.books.find((p) => p.venue === pv);
        if (b && b.up.length && b.down.length) { legs.push({ id: pv, w: c.weight, kind: "perp", up: bookAt(b.up, 0.02), down: bookAt(b.down, 0.02) }); continue; }
        unmeasured += c.weight;
        continue;
      }
      const fam = dexFamily(c.exchange);
      if (fam) {
        const dl = (s.dexLegs ?? []).filter((d) => d.exchange.toLowerCase().replace(/[^a-z0-9]/g, "") === c.exchange.toLowerCase().replace(/[^a-z0-9]/g, "") && d.reserveUsd > 0).sort((a, b) => b.reserveUsd - a.reserveUsd)[0];
        if (dl) { const R = perSideReserve(dl); legs.push({ id: `${dl.label} (${dl.network})`, w: c.weight, kind: "dex", up: R, down: R }); continue; }
        unmeasured += c.weight;
        continue;
      }
      const id = EX_ALIAS[key];
      const row = id ? rows.filter((r) => r.id === id && !r.dedup && !r.dupOf).sort((a, b) => b.volumeUsd - a.volumeUsd)[0] : undefined;
      if (row) legs.push({ id: row.id, w: c.weight, kind: "cex", up: row.up, down: row.down });
      else unmeasured += c.weight;
    }
    if (legs.length) out.push({ venue: x.venue, oi, legs, unmeasured });
  }
  return out.length ? out : null;
}

/** Perp books of the venues we hold a book for (and a live OI): their OI and the summed notional at the stored distances. */
export function perpInputs(s: StoredInputs, conv: Record<string, number> = OI_CONVENTION): MarketInputs["perp"] {
  const have: { oi: number; up: [number, number][]; down: [number, number][] }[] = [];
  const venues = adjustedVenues(s.venues, conv);
  for (const b of s.perp?.books ?? []) {
    const v = venues.find((x) => x.id === b.venue);
    if (v && v.oi > 0 && b.up.length && b.down.length) have.push({ oi: v.oi, up: b.up, down: b.down });
  }
  const hl = venues.find((x) => x.id === "hyperliquid");
  if (hl && hl.oi > 0 && s.book?.up.length && s.book.down.length) have.push({ oi: hl.oi, up: s.book.up, down: s.book.down });
  if (!have.length) return null;
  const sum = (side: "up" | "down"): [number, number][] => PERP_STEPS.map((x) => [x, have.reduce((a, h) => a + bookAt(h[side], x), 0)]);
  return { oi: have.reduce((a, h) => a + h.oi, 0), up: sum("up"), down: sum("down") };
}

/** Measured share of long positions among top traders: Binance's top-trader positions if we hold them, else Gate's. */
export function skewInput(s: Pick<StoredInputs, "ls">): MarketInputs["skew"] {
  const p = s.ls?.topPositionsLong ?? {};
  for (const src of ["binance", "gate"]) if (Number.isFinite(p[src]) && p[src] > 0 && p[src] < 1) return { longShare: p[src], source: src === "binance" ? "Binance top-trader positions" : "Gate top-trader sizes" };
  return null;
}

/** v1.4 depth: the stored per-book rows, cleaned by the rules in depth.ts (same exchange once, twin books, venue cap). */
export function cleanedDepth(s: StoredInputs) {
  const rows = s.depth.venues ?? [];
  const cd = cleanDepth(rows.map((v) => ({ ...v })));
  // no per-book rows stored (a hand-made input): the stored sums stand
  if (!rows.length) Object.assign(cd, { up: s.depth.up, down: s.depth.down, liquidUp: s.depth.liquidUp ?? s.depth.up, liquidDown: s.depth.liquidDown ?? s.depth.down });
  return cd;
}

export function toMarketInputs(s: StoredInputs, c: StoredCurves | null): MarketInputs {
  const cd = cleanedDepth(s);
  const ladder: Ladder = { buy: c?.buy ?? [], sell: c?.sell ?? [], saturated: c ? saturation(c) : undefined };
  const prices = s.chart?.prices ?? [];
  const vols = new Map((s.chart?.vols ?? []).map(([t, v]) => [t, v]));
  const entry = prices.map(([t, p]) => ({ t, p, v: vols.get(t) ?? 0 })).filter((e) => e.p > 0);
  // v1.3: the reference price is the live price (Coingecko underlying, refreshed every 5 minutes), not the last hourly chart point
  // v1.5: the reference price is a short robust median across venues (refprice.ts), not one 5-minute tick
  const ref = referencePrice(s);
  const live = ref?.price ?? s.underlying.price;
  const price = live > 0 ? live : entry.length ? entry[entry.length - 1].p : 0;
  if (live > 0 && (!entry.length || entry[entry.length - 1].t < s.underlying.at)) entry.push({ t: s.underlying.at, p: live, v: 0 });
  return {
    coin: s.coin,
    symbol: s.symbol,
    price,
    oi: tracedOi(s),
    oiAggregate: s.underlying.oi,
    venues: adjustedVenues(s.venues),
    entry,
    cex: { up: cd.up, down: cd.down },
    dex: { up: dexCurve(ladder, "up"), down: dexCurve(ladder, "down") },
    book: s.book ? { up: s.book.up, down: s.book.down, mid: s.book.mid } : null,
    hl: s.hl ? { coin: s.hl.coin, oi: s.hl.oiCgUsd ?? s.hl.oiApiUsd / 2, maxLev: s.hl.maxLev } : null,
    perp: perpInputs(s),
    skew: skewInput(s),
    index: indexInputs(s, cd.rows),
  };
}

/** a rung above the largest routed size failed with HTTP 400 (Jupiter: NO_ROUTES_FOUND) */
export function saturation(c: StoredCurves) {
  const failed = (side: "buy" | "sell") =>
    c.errors.filter((e) => e.startsWith(side + " ") && / 400 /.test(e)).map((e) => Number(e.split(" ")[1].replace(":", "")));
  const maxOk = (rows: { usd: number }[]) => Math.max(0, ...rows.map((r) => r.usd));
  return {
    up: failed("buy").some((u) => u > maxOk(c.buy)),
    down: failed("sell").some((u) => u > maxOk(c.sell)),
  };
}

const r4 = (x: number) => (Number.isFinite(x) ? Math.round(x * 1e4) / 1e4 : x);
const r0 = (x: number) => (Number.isFinite(x) ? Math.round(x) : x);

/** Share of the aggregate OI (Coingecko, all venues) not accounted for by the ten venues we read. Not rated (v1.3); shown beside the rating. */
export function unscannedShare(s: StoredInputs) {
  return s.underlying.oi > 0 ? Math.max(0, 1 - tracedOi(s) / s.underlying.oi) : 0;
}

export function summarise(r: SideResult): SideSummary {
  return {
    side: r.side, cls: r.cls, k: r4(r.k), q: r0(r.q), levOi: r0(r.levOi), moveQ: r4(r.moveQ), spark: r0(r.spark),
    sparkSolana: r0(r.sparkSolana), sparkCex: r0(r.sparkCex), solanaShare: r4(r.solanaShare),
    firebreak2: r0(r.firebreak2), firebreak5: r0(r.firebreak5), solana2: r0(r.solana2), fuelRatio5: r4(r.fuelRatio5),
    spread: { finalMove: r4(r.spread.finalMove), burn: r0(r.spread.burn), steps: r.spread.steps.length, capped: r.spread.capped },
    solanaOnlyOverride: r.solanaOnlyOverride,
    kIndex: r.kIndex == null ? null : r4(r.kIndex), sparkIndex: r.sparkIndex == null ? null : r0(r.sparkIndex), indexVenue: r.indexVenue ?? null, indexLeg: r.indexLeg ?? null,
    indexMeasured: r.indexMeasured == null ? null : r4(r.indexMeasured), pathUsed: r.pathUsed ?? r.path, lowerBound: r.lowerBound ?? false,
    path: r.path, kSpot: r4(r.kSpot), kPerp: r.kPerp == null ? null : r4(r.kPerp), sparkPerp: r.sparkPerp == null ? null : r0(r.sparkPerp), perpOi: r.perpOi == null ? null : r0(r.perpOi),
  };
}

export const usd = (x: number) => {
  const a = Math.abs(x);
  if (a >= 1e9) return `$${(x / 1e9).toFixed(a >= 1e10 ? 0 : 1)}B`;
  if (a >= 1e6) return `$${(x / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
  if (a >= 1e3) return `$${Math.round(x / 1e3)}k`;
  return `$${Math.round(x)}`;
};

/** v1.6: the hero sentence says what Q is (leveraged positions inside the range), see v16.ts */
export function sentenceFor(symbol: string, venues: string[], s: SideSummary) {
  // v1.5: when only one venue's index sets the number, only that venue is named (its own OI forms Q)
  const named = s.path === "index" && s.indexVenue ? [s.indexVenue] : venues;
  const where = named.length ? ` on ${named.slice(0, 3).join(", ").replace(/, ([^,]*)$/, " and $1")}` : "";
  const act = s.side === "up" ? "buying" : "selling";
  const who = s.side === "up" ? "short" : "long";
  const band = s.sparkBand && s.sparkBand.hi > s.sparkBand.lo * 1.05 ? ` (range ${usd(s.sparkBand.lo)} to ${usd(s.sparkBand.hi)})` : "";
  return `${symbol}${where}: about ${usd(s.spark)}${band} of spot ${act} puts ${usd(s.q)} of leveraged ${who}s inside the liquidation range.`;
}

const SOLANA_PERP_IDS = new Set(["pacifica", "phoenix", "backpack-futures", "jupiter_perps", "drift"]);
/** OI on the Solana perp venues (Pacifica, Phoenix, Backpack) and their share of the traced OI. */
export function solanaPerp(s: StoredInputs, traced: number) {
  const v = s.venues.filter((x) => SOLANA_PERP_IDS.has(x.id) && x.oi > 0);
  const oi = v.reduce((a, x) => a + x.oi, 0);
  return { oi: r0(oi), share: traced > 0 ? r4(oi / traced) : 0, venues: v.map((x) => ({ id: x.id, name: x.name, oi: r0(x.oi) })), jupiter: s.jupiterPerps ? { longOi: r0(s.jupiterPerps.longOi), shortOi: r0(s.jupiterPerps.shortOi), at: s.jupiterPerps.at } : null };
}

function perpSummary(s: StoredInputs): MarketFile["perp"] {
  const rows: NonNullable<MarketFile["perp"]>["venues"] = [];
  for (const b of s.perp?.books ?? []) {
    const v = s.venues.find((x) => x.id === b.venue);
    if (!v) continue;
    const at2 = (c: [number, number][]) => bookAt(c, 0.02);
    rows.push({ id: b.venue, name: v.name, oi: r0(v.oi), up2: r0(at2(b.up)), down2: r0(at2(b.down)), reach: r4(Math.min(b.reachUp, b.reachDown)), at: b.at });
  }
  if (s.book) {
    const hl = s.venues.find((x) => x.id === "hyperliquid");
    if (hl) rows.push({ id: "hyperliquid", name: "Hyperliquid", oi: r0(hl.oi), up2: r0(bookAt(s.book.up, 0.02)), down2: r0(bookAt(s.book.down, 0.02)), reach: 0.02, at: s.book.at });
  }
  if (!rows.length) return null;
  return { venues: rows, oi: rows.reduce((a, r) => a + r.oi, 0), up2: rows.reduce((a, r) => a + r.up2, 0), down2: rows.reduce((a, r) => a + r.down2, 0) };
}

const ALIAS: Record<string, string[]> = { coinbase: ["gdax", "coinbase"], okx: ["okex"], bybit: ["bybit_spot"], mexc: ["mxc"], gate: ["gate"], htx: ["huobi"], huobi: ["huobi"], kucoin: ["kucoin"], bitget: ["bitget"], binance: ["binance"], kraken: ["kraken"], bitstamp: ["bitstamp"] };
/** Each perp venue's published index constituents, with the spot depth on those venues (unweighted, de-duplicated books). */
function indexSets(s: StoredInputs): MarketFile["index"] {
  return (s.index ?? []).map((x) => {
    const ids = new Set<string>();
    for (const c of x.constituents) for (const a of ALIAS[c.exchange.toLowerCase().replace(/[^a-z]/g, "")] ?? [c.exchange.toLowerCase().replace(/[^a-z_]/g, "")]) ids.add(a);
    const rows = s.depth.venues.filter((v) => !v.dupOf && ids.has(v.id));
    return { venue: x.venue, constituents: x.constituents, depthUp: r0(rows.reduce((a, v) => a + v.up, 0)), depthDown: r0(rows.reduce((a, v) => a + v.down, 0)) };
  });
}

/**
 * Suggested OI cap, derived from a target ignition (v1.4): the largest traced OI at which the worse side still rates k at or
 * below the target (High starts at 1.5). Every firebreak in the model (spot books, perp books, venue index) is independent of the
 * OI level, while Q and the fuel map scale with it, so k is exactly linear in OI and the cap is OI x target / k (checked in the tests
 * by re-running the model on scaled OI). What v1.4 changes:
 *  - a market whose worse side already rates at or under the target needs no cap: cap is null and noCapNeeded is true (v1.3 showed
 *    "today's OI" for those, which contradicted the definition);
 *  - the cap is split by venue in proportion to traced OI (a share, not a per-tier limit: tiers, fees and insurance funds are not public);
 *  - the band runs over the three scenarios and every sensitivity row, so it is as wide as the model's own doubt.
 */
export function oiCap(inp: MarketInputs, PS: Record<ScenarioId, Params>, aggregate: number, sens: SensitivityRow[] = [], venues: { id: string; name: string; oi: number }[] = []): MarketFile["oiCap"] {
  const targetK = 1.5;
  const kOf = (p: Params) => Math.max(rateSide(inp, "up", p).k, rateSide(inp, "down", p).k);
  const capFromK = (k: number) => (inp.oi > 0 && Number.isFinite(k) && k > targetK ? r0((inp.oi * targetK) / k) : null);
  const kC = kOf(PS.central);
  const rows = [kC, kOf(PS.cautious), kOf(PS.hot), ...sens.map((r) => Math.max(r.up.k, r.down.k))].filter((k) => Number.isFinite(k));
  const caps = rows.map(capFromK).filter((x): x is number => x != null);
  const traced = venues.reduce((a, v) => a + v.oi, 0);
  const cap = capFromK(kC);
  return {
    targetK, cap, capCautious: capFromK(kOf(PS.cautious)), capHot: capFromK(kOf(PS.hot)),
    tracedOi: r0(inp.oi), aggregateOi: r0(aggregate), current: r0(inp.oi),
    noCapNeeded: cap == null,
    perVenue: cap == null || !(traced > 0) ? [] : venues.filter((v) => v.oi > 0).sort((a, b) => b.oi - a.oi).map((v) => ({ id: v.id, name: v.name, oi: r0(v.oi), share: r4(v.oi / traced), cap: r0((cap * v.oi) / traced) })),
    band: { low: caps.length ? Math.min(...caps) : null, high: caps.length ? Math.max(...caps) : null, rows: rows.length, saturated: rows.length - caps.length },
    basis: "Largest traced OI at which the worse side rates k at or below 1.5 (the High threshold): OI x 1.5 / k, exact because k is linear in OI in this model. Null with noCapNeeded when the market already rates at or below it. The per-venue figures split it by traced share; they are not tier limits, and nothing here prices funding, fees, an insurance fund or auto-deleveraging.",
  };
}

/** Where the class flips when one assumption moves (Central, one change at a time). */
export function sensitivity(inp: MarketInputs, PS: Record<ScenarioId, Params>): SensitivityRow[] {
  const C = PS.central;
  const base = { up: rateSide(inp, "up", C), down: rateSide(inp, "down", C) };
  const rows: SensitivityRow[] = [];
  const add = (group: string, label: string, i: MarketInputs, p: Params) => {
    const u = rateSide(i, "up", p), d = rateSide(i, "down", p);
    rows.push({ group, label, up: { cls: u.cls, k: r4(u.k), spark: r0(u.spark) }, down: { cls: d.cls, k: r4(d.k), spark: r0(d.spark) }, flips: u.cls !== base.up.cls || d.cls !== base.down.cls });
  };
  add("Base", "Central as rated", inp, C);
  for (const h of [0.3, 0.5, 0.7, 0.85]) add("Hedged share", `${Math.round(h * 100)}% of OI hedged`, inp, { ...C, hedged: h });
  for (const e of [0.3, 0.5, 0.8, 1.0]) add("Depth beyond 2%", `depth exponent ${e}`, inp, { ...C, depthExp: e });
  for (const sc of ["cautious", "central", "hot"] as ScenarioId[]) add("Leverage mix", `${sc} mix`, inp, { ...C, levMix: PS[sc].levMix });
  for (const d of [3, 7, 14]) add("Entry window", `${d} days`, inp, { ...C, entryDays: d });
  for (const f of [0.95, 1.05]) add("Reference price", `price ${f < 1 ? "-5%" : "+5%"}`, { ...inp, price: inp.price * f }, C);
  for (const f of [0.5, 2]) add("Spot depth", `CEX depth ×${f}`, { ...inp, cex: { up: inp.cex.up * f, down: inp.cex.down * f } }, C);
  if (inp.skew) add("Long/short", "assumed even", { ...inp, skew: null }, C);
  if (inp.index?.length) add("Index path", "index path switched off", { ...inp, index: null }, C);
  // v1.6: where part of a venue's index weight has no book we can read, price it like that venue's own perp book (the leg a perp-quoted constituent would have)
  if (inp.index?.some((x) => x.unmeasured > 0.0001 && x.legs.some((l) => l.kind === "perp"))) {
    const idx = inp.index.map((x) => {
      const pl = x.legs.filter((l) => l.kind === "perp");
      if (!(x.unmeasured > 0.0001) || !pl.length) return x;
      const ref = pl.reduce((a, l) => (l.up + l.down < a.up + a.down ? l : a), pl[0]);
      return { ...x, unmeasured: 0, legs: [...x.legs, { id: "unmeasured weight, priced like the perp book", w: x.unmeasured, kind: "perp" as const, up: ref.up, down: ref.down }] };
    });
    add("Index path", "unmeasured index weight priced like the perp book", { ...inp, index: idx }, C);
  }
  return rows;
}

/** Open interest listed under more than one Coingecko underlying (BONK and 1000BONK) and summed into one market. */
export function mergeNote(s: StoredInputs): string | null {
  const parts = s.underlying.parts.filter((p) => p.oi > 0);
  if (parts.length < 2) return null;
  const list = parts.map((p) => `${p.id} (${usd(p.oi)}${p.multiplier !== 1 ? `, quoted per ${p.multiplier} tokens` : ""})`).join(" and ");
  return `${s.symbol} open interest is the sum of ${list}: Coingecko lists them as separate underlyings, Tinderbox rates one market (USD notional adds directly; the multiplier only matters for quantities).`;
}

/** Float ratios (v1.4): OI over circulating market cap and over 24 h volume. */
export function floatInfo(s: StoredInputs, traced: number): FloatInfo | null {
  const f = s.float;
  if (!f) return null;
  const mc = f.marketCap && f.marketCap > 0 ? f.marketCap : null;
  const vol = f.volume24h && f.volume24h > 0 ? f.volume24h : null;
  return {
    marketCap: mc, fdv: f.fdv ?? null, circulating: f.circulating ?? null, volume24h: vol,
    oiToMcap: mc ? r4(traced / mc) : null, oiToMcapAggregate: mc ? r4(s.underlying.oi / mc) : null, oiToVolume: vol ? r4(traced / vol) : null, hedgeCap: r4(floatHedgeCap(mc, traced)), at: f.at,
  };
}

export function buildMarket(s: StoredInputs, c: StoredCurves | null, now: number, folds: string[], hist: HistPoint[] = []): MarketFile {
  const inp = toMarketInputs(s, c);
  const ref = referencePrice(s);
  const cd = cleanedDepth(s);
  const hedgeCap = floatHedgeCap(s.float?.marketCap, inp.oi);
  const PS = paramsFor(s.underlying.oi, undefined, hedgeCap);
  const run = (side: Side, sc: ScenarioId) => rateSide(inp, side, PS[sc]);
  const res = {
    up: { cautious: run("up", "cautious"), central: run("up", "central"), hot: run("up", "hot") },
    down: { cautious: run("down", "cautious"), central: run("down", "central"), hot: run("down", "hot") },
  };
  const rawWorst = worse(res.up.central, res.down.central);
  // v1.7: the headline is the smoothed snapshot (median k of the last 3 hours of rating passes) with hysteresis at class edges (smooth.ts)
  const pt = (r: SideResult) => ({ k: r4(r.k), spark: r0(r.spark), q: r0(r.q), moveQ: r4(r.moveQ), cls: r.cls });
  const sm = smoothHeadline(now, hist, { up: pt(res.up.central), down: pt(res.down.central) });
  const worstCentral = res[sm.side].central;
  const ws = worstCentral.side;
  const pick = (sc: ScenarioId) => worse(res.up[sc], res.down[sc]).cls;
  const range = { cautious: pick("cautious"), central: pick("central"), hot: pick("hot") };

  const bs = (side: Side): BookSummary | null => {
    const b = bookSpark(inp, side, PS.central);
    return b ? { levOi: r0(b.levOi), q: r0(b.q), moveQ: r4(b.moveQ), spark: r0(b.spark), k: r4(b.k), cls: b.cls } : null;
  };

  const ages: Record<string, number> = {
    underlyings: s.underlying.at, venues: s.venuesAt, depth: s.depth.at, pools: s.poolsAt, prices: s.chartAt,
    ...(c ? { jupiter: c.at } : {}), ...(s.hl ? { hyperliquid: s.hl.at } : {}),
  };
  const stale: string[] = [];
  for (const [k, t] of Object.entries(ages)) if (now - t > (STALE_BY_SOURCE[k] ?? STALE_MS)) stale.push(`${k} ${now - t < 2 * 3600_000 ? Math.round((now - t) / 60_000) + " min" : Math.round((now - t) / 3600_000) + " h"} old`);
  if (!c || !c.buy.length) stale.push("no Jupiter ladder yet: Solana leg missing");

  const venuesSorted = [...s.venues].sort((a, b) => b.oi - a.oi).filter((v) => v.oi > 0).map((v) => v.name);
  const worstSum = summarise(worstCentral);
  worstSum.cls = sm.cls; worstSum.k = r4(sm.k); worstSum.q = r0(sm.q); worstSum.spark = r0(sm.spark); worstSum.moveQ = r4(sm.moveQ);
  worstSum.smoothing = { ...sm.smoothing, rawSide: rawWorst.side, rawK: r4(sm.smoothing.rawK), pub: sm.pub };
  worstSum.range24h = sm.range24h;
  const slat: Slat = {
    coin: s.coin, symbol: s.symbol, name: s.name, image: s.image, oi: r0(s.underlying.oi),
    worst: worstSum,
    up: { cautious: summarise(res.up.cautious), central: summarise(res.up.central), hot: summarise(res.up.hot) },
    down: { cautious: summarise(res.down.cautious), central: summarise(res.down.central), hot: summarise(res.down.hot) },
    range, book: { up: bs("up"), down: bs("down") }, venues: venuesSorted, stale, ages,
    sentence: sentenceFor(s.symbol, venuesSorted, worstSum),
    unscannedShare: r4(unscannedShare(s)),
    tracedOi: r0(inp.oi), aggregateOi: r0(s.underlying.oi), tracedShare: s.underlying.oi > 0 ? r4(Math.min(1, inp.oi / (s.underlying.oi + s.venues.reduce((a, v) => a + (OI_CONVENTION[v.id] ? v.oi * (OI_CONVENTION[v.id] - 1) : 0), 0)))) : 0,
    solanaPerp: solanaPerp(s, inp.oi),
    skew: { measured: Boolean(inp.skew), longShare: inp.skew ? r4(inp.skew.longShare) : null, source: inp.skew?.source ?? null },
  };
  slat.flags = gateMarket(s, c, worstSum, now, slat.unscannedShare ?? 0);
  slat.cannotRate = cannotRate(slat.flags);
  slat.float = floatInfo(s, inp.oi);
  slat.mergeNote = mergeNote(s);
  {
    const sc = (x: ScenarioId) => ({ k: r4(res[ws][x].k), cls: res[ws][x].cls });
    const spread = { side: ws, cautious: sc("cautious"), central: sc("central"), hot: sc("hot") };
    const lab = (x: { k: number; cls: ClassId }) => `${CLASSES.find((c) => c.id === x.cls)?.label} (k ${x.k < 10 ? x.k.toFixed(2) : x.k.toFixed(1)})`;
    slat.scenarioSpread = { ...spread, text: `Cautious ${lab(spread.cautious)}, Central ${lab(spread.central)}, Hot ${lab(spread.hot)}`, wide: CLASS_INDEX[spread.hot.cls] - CLASS_INDEX[spread.cautious.cls] >= 2 };
    // v1.8: what the fast (15-minute) leg actually delivered for this market: the exchanges' own open interest in use, and the read time of every own book
    {
      const age = (t: number) => Math.max(0, Math.round((now - t) / 60_000));
      const oiOwn = s.venues.filter((v) => v.oiOwn).map((v) => ({ venue: v.id, usd: Math.round(v.oiOwn!.usd), aggregatorUsd: v.oiCg != null ? Math.round(v.oiCg) : null, at: v.oiOwn!.at, ageMin: age(v.oiOwn!.at) }));
      const perpBooks = (s.perp?.books ?? []).map((b) => ({ venue: b.venue, at: b.at, ageMin: age(b.at) }));
      const spotBooks = (s.depth.venues ?? []).filter((v) => v.own).map((v) => ({ venue: v.id, pair: v.pair, at: v.own!.at, ageMin: age(v.own!.at) }));
      const times = [...oiOwn.map((x) => x.at), ...perpBooks.map((x) => x.at), ...spotBooks.map((x) => x.at)];
      const india = [...perpBooks.filter((x) => x.venue === "binance_futures" || x.venue === "bybit").map((x) => x.at), ...spotBooks.filter((x) => x.venue === "binance" || x.venue === "bybit_spot").map((x) => x.at), ...oiOwn.filter((x) => x.venue === "binance_futures" || x.venue === "bybit").map((x) => x.at)];
      slat.freshness = {
        oiOwn, perpBooks, spotBooks,
        youngestMin: times.length ? age(Math.max(...times)) : null, oldestMin: times.length ? age(Math.min(...times)) : null,
        indiaLeg: india.length ? { newestAt: Math.max(...india), ageMin: age(Math.max(...india)), oldestAt: Math.min(...india), oldestAgeMin: age(Math.min(...india)) } : null,
      };
    }
  }
  slat.coverage = { tracedShare: slat.tracedShare ?? 0, floor: COVERAGE_FLOOR, rated: (slat.tracedShare ?? 0) >= COVERAGE_FLOOR };
  {
    const li = { ...inp, cex: { up: cd.liquidUp, down: cd.liquidDown } };
    const lw = worse(rateSide(li, "up", PS.central), rateSide(li, "down", PS.central));
    slat.liquid = { cls: lw.cls, k: r4(lw.k), up2: r0(cd.liquidUp), down2: r0(cd.liquidDown), worseThanHeadline: CLASS_INDEX[lw.cls] > CLASS_INDEX[worstSum.cls] };
  }

  // "without this source" ablations (PLAYBOOK N1): does each source change the class?
  const C = PS.central;
  const ab = (label: string, mod: (i: typeof inp) => typeof inp) => {
    const m = mod(inp);
    const u = rateSide(m, "up", C);
    const d = rateSide(m, "down", C);
    return { label, up: { cls: u.cls, k: r4(u.k) }, down: { cls: d.cls, k: r4(d.k) } };
  };
  const ablations = [
    ab("All sources (the rating)", (i) => i),
    ab("Aggregate OI of all venues (v1.2: the untraced share assumed to look like the traced one)", (i) => ({ ...i, oi: i.oiAggregate ?? i.oi })),
    ab("Spot firebreak only (no perp-book path, no index path)", (i) => ({ ...i, perp: null, index: null })),
    ab("Without the index path (v1.3: spot and perp paths only)", (i) => ({ ...i, index: null })),
    ab("Every venue's open interest as Coingecko reports it (v1.3: Bitget and KuCoin not doubled)", (i) => ({ ...i, oi: tracedOiOf(s.venues, s.underlying.oi, {}), venues: s.venues, perp: perpInputs(s, {}) })),
    ab("Bitget, KuCoin and MEXC all counted at the exchanges' own figures (all three doubled)", (i) => {
      const conv = { bitget_futures: 2, kumex: 2, mxc_futures: 2 };
      return { ...i, oi: tracedOiOf(s.venues, s.underlying.oi, conv), venues: adjustedVenues(s.venues, conv), perp: perpInputs(s, conv) };
    }),
    ab("Depth as in v1.3 (no same-exchange rule, no twin rule, no venue cap)", (i) => ({ ...i, cex: { up: s.depth.up, down: s.depth.down } })),
    ab("Plain sum of every spot book (v1.2: no de-duplication, no venue weights)", (i) => ({ ...i, cex: { up: s.depth.rawUp ?? i.cex.up, down: s.depth.rawDown ?? i.cex.down } })),
    ab("Spot books on exchanges with trust score 9 or more only", (i) => ({ ...i, cex: { up: s.depth.liquidUp ?? i.cex.up, down: s.depth.liquidDown ?? i.cex.down } })),
    ab("Oracle-venue spot only (Hyperliquid’s reference set)", (i) => ({ ...i, cex: { up: s.depth.oracleUp ?? i.cex.up, down: s.depth.oracleDown ?? i.cex.down } })),
    ab("Without Solana spot (Jupiter)", (i) => ({ ...i, dex: { up: [[0, 0]], down: [[0, 0]] } })),
    ab("Solana spot only (no CEX depth)", (i) => ({ ...i, cex: { up: 0, down: 0 }, perp: null })),
    ab("Long/short assumed even (ignore the measured skew)", (i) => ({ ...i, skew: null })),
    ab("Reference price = last hourly chart point (v1.2)", (i) => ({ ...i, price: s.chart?.prices.length ? s.chart.prices[s.chart.prices.length - 1][1] : i.price })),
    ab("Hyperliquid OI counted two-sided (×2)", (i) => {
      const hlOi = i.venues.find((v) => v.id === "hyperliquid")?.oi ?? 0;
      return { ...i, oi: i.oi + hlOi };
    }),
  ];

  const fC = { up: fuelMap(inp, "up", C), down: fuelMap(inp, "down", C) };
  const ladder = c
    ? {
        at: c.at, source: c.source, errors: c.errors,
        buy: ladderImpacts({ buy: c.buy, sell: c.sell }, "up").map((x) => ({ usd: x.usd, impact: r4(x.impact), route: c.buy.find((b) => b.usd === x.usd)?.route ?? [] })),
        sell: ladderImpacts({ buy: c.buy, sell: c.sell }, "down").map((x) => ({ usd: x.usd, impact: r4(x.impact), route: c.sell.find((b) => b.usd === x.usd)?.route ?? [] })),
      }
    : null;

  const sens = sensitivity(inp, PS);
  // v1.5: k with an interval: the reference-price window (the middle half of the venues' prices) and every sensitivity row
  const refWin = ref && ref.hi > ref.lo ? [ref.lo, ref.hi] : [];
  const refRuns = refWin.map((px) => ({ up: rateSide({ ...inp, price: px }, "up", C), down: rateSide({ ...inp, price: px }, "down", C) }));
  for (const side of ["up", "down"] as Side[]) {
    const mid = res[side].central;
    const lohi = (xs: number[]) => { const f = xs.filter((x) => Number.isFinite(x) && x > 0); return f.length ? { lo: Math.min(...f), hi: Math.max(...f) } : null; };
    const kr = lohi([mid.k, ...refRuns.map((r) => r[side].k)]);
    const kb = lohi([mid.k, ...refRuns.map((r) => r[side].k), ...sens.map((r) => r[side].k)]);
    const sb = lohi([mid.spark, ...refRuns.map((r) => r[side].spark), ...sens.map((r) => r[side].spark ?? NaN)]);
    const put = (t: SideSummary) => { t.kRef = kr ? { lo: r4(kr.lo), hi: r4(kr.hi) } : null; t.kBand = kb ? { lo: r4(kb.lo), hi: r4(kb.hi) } : null; t.sparkBand = sb ? { lo: r0(sb.lo), hi: r0(sb.hi) } : null; };
    put(slat.up.central.side === side ? slat.up.central : slat.down.central);
    if (worstSum.side === side) put(worstSum);
  }
  // a market that cannot be rated carries no "$X would trigger $Y" sentence (v1.5: the board JSON used to ship one for STONK)
  slat.sentence = slat.cannotRate ? "" : sentenceFor(s.symbol, venuesSorted, worstSum);
  const cap = oiCap(inp, PS, s.underlying.oi, sens, adjustedVenues(s.venues));
  {
    const w = worstSum;
    const isets = (inp.index ?? []).map((x) => ({ venue: x.venue, oi: x.oi }));
    const convExtra = s.venues.reduce((a, v) => a + (OI_CONVENTION[v.id] ? v.oi * (OI_CONVENTION[v.id] - 1) : 0), 0);
    const am = agesMinutes(ages, now, { perpBooks: s.perp?.at, index: (s.index ?? []).reduce((m, x) => Math.max(m, x.at ?? 0), 0) || null, liquidations: null });
    const isetOi = w.indexVenue ? isets.find((x) => x.venue === w.indexVenue)?.oi ?? null : null;
    slat.v16 = {
      hero: heroFor(s.symbol, w, usd, PS.central.hedged, slat.skew, isetOi, am),
      classStability: classStability(w.side, w.cls, w.k, sens, w.kBand ?? null),
      capView: capView(w, inp.oi, isets, cap?.band ?? null, cap?.cap ?? null, { up: cd.liquidUp, down: cd.liquidDown }),
      solanaFuel: solanaFuel(slat.solanaPerp?.venues ?? [], inp.oi, s.jupiterPerps ?? null, w.side, w.k, s.drift ?? null, s.underlying.price),
      footnotes: footnotes(s.symbol, s.underlying.oi, inp.oi, convExtra, slat.mergeNote ?? null),
      conventionNote: CONVENTION_NOTE,
    };
    if (!slat.cannotRate) slat.sentence = slat.v16.hero.sentence;
  }
  return {
    version: MODEL_VERSION, at: now, params: PS, coin: s.coin, symbol: s.symbol, name: s.name, image: s.image, mint: s.mint, mintInfo: s.mintInfo,
    inputs: inp, slat, underlying: s.underlying, venues: adjustedVenues(s.venues), depth: { ...s.depth, venues: cd.rows.map(({ counted, ...r }) => ({ ...r, weight: r.dedup || r.dupOf ? 0 : trustWeight(r.trust), dupOf: r.dupOf ?? null })) as MarketFile["depth"]["venues"], up: r0(cd.up), down: r0(cd.down), rawUp: r0(cd.rawUp), rawDown: r0(cd.rawDown), liquidUp: r0(cd.liquidUp), liquidDown: r0(cd.liquidDown), duplicates: cd.duplicates }, pools: s.pools, ladder,
    hl: s.hl ? { coin: s.hl.coin, maxLev: s.hl.maxLev, oiApiUsd: r0(s.hl.oiApiUsd), oiCgUsd: s.hl.oiCgUsd, markPx: s.hl.markPx, oraclePx: s.hl.oraclePx, funding: s.hl.funding, at: s.hl.at } : null,
    ablations,
    wind: {
      oiChange1hPct: s.underlying.oiCh1h, oiChange24hPct: s.underlying.oiCh24h,
      venueFunding: s.venues.filter((v) => v.funding != null).map((v) => ({ id: v.id, name: v.name, ratePct: v.funding as number })),
      hlFundingHourlyPct: s.hl ? s.hl.funding * 100 : null,
      note: "Context only, never rated. The aggregate funding figure from Coingecko mixes venue intervals (it disagreed in sign with the venue figures for FIGHT), so only per-venue funding is shown, each in its own interval.",
    },
    oiCap: cap,
    float: slat.float,
    reference: ref ? { price: ref.price, lo: ref.lo, hi: ref.hi, n: ref.n, coingeckoPrice: s.underlying.price, method: ref.method, parts: ref.parts.map((p) => ({ src: p.src, px: p.px, at: p.at })) } : null,
    indexPath: (inp.index ?? []).map((set) => {
      const one = { ...inp, index: [set] };
      const res = (side: Side) => {
        const r = indexPath(one, side, PS.central);
        return r ? { spark: r0(r.spark), k: r4(r.k), door: r.door, chainShare: r4(r.chainShare), moveQ: r4(r.moveQ) } : null;
      };
      return { venue: set.venue, oi: r0(set.oi), unmeasured: r4(set.unmeasured), legs: set.legs.map((l) => ({ id: l.id, name: l.id, w: r4(l.w), kind: l.kind, up2: l.kind === "chain" ? null : r0(l.up), down2: l.kind === "chain" ? null : r0(l.down) })), measured: r4(measuredWeight(set)), lowerBound: measuredWeight(set) < INDEX_MIN_MEASURED, up: res("up"), down: res("down") };
    }),
    hygiene: { duplicates: cd.duplicates, capped: cd.capped, capShare: cd.capShare, weakShare: { up: r4(cd.weakShare.up), down: r4(cd.weakShare.down) }, liquidUp: r0(cd.liquidUp), liquidDown: r0(cd.liquidDown) },
    perp: perpSummary(s),
    ls: s.ls ?? null,
    index: indexSets(s),
    sensitivity: sens,
    fuelBands: { up: fuelBands(fC.up).map(r0), down: fuelBands(fC.down).map(r0) },
    calibration: c ? calibrate(s, c) : null,
    folds: folds.filter((f) => f.toLowerCase().includes(s.coin) || f.toUpperCase().includes(s.symbol)),
    timestamps: ages,
  };
}

/** Loop A: reserve math (all pools as parallel constant-product) vs the measured Jupiter quote. */
export function calibrate(s: StoredInputs, c: StoredCurves): CalEntry {
  const sum = reserveSummary(s.pools.map((p) => ({ address: p.address, dex: p.dex, reserveUsd: p.reserveUsd, name: p.name })));
  const rows = (["up", "down"] as Side[]).flatMap((side) =>
    ladderImpacts({ buy: c.buy, sell: c.sell }, side).map((m) => {
      const model = cpmmImpact(sum.perSide, m.usd, side);
      return { side, usd: m.usd, model: r4(model), jup: r4(m.impact), err: r4(model - m.impact) };
    }),
  );
  return { coin: s.coin, symbol: s.symbol, at: c.at, dominant: sum.dominant, cpmmShare: r4(sum.cpmmShare), perSide: r0(sum.perSide), rows };
}

export function classRank(a: Slat, b: Slat) {
  const d = CLASS_INDEX[b.worst.cls] - CLASS_INDEX[a.worst.cls];
  return d || b.worst.k - a.worst.k;
}

/** Spark calculator helper exposed to the client: sampled curves on a fixed grid. */
export function sampleCurves(inp: MarketInputs, side: Side, p: Params, xs: number[]) {
  const F = firebreak(inp, side, p);
  const Fs = firebreak(inp, side, p, "solana");
  const f = fuelMap(inp, side, p);
  return xs.map((x) => ({ x, F: F(x), J: Fs(x), L: fuelAt(f, x) }));
}

export { classOf };
