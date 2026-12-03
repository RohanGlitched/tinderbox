// Pure assembly of one market's rating from stored inputs (scanner) and curves (ladder sweep).
// Used by worker/rate.ts and scripts/reproduce-board.ts, so the board is recomputable offline.
import { bookSpark, dexCurve, fuelBands, fuelMap, ladderImpacts, rateSide, suggestedOiCap, worse, type Ladder, type MarketInputs, type SideResult, firebreak, fuelAt } from "./model/model";
import { classOf } from "./model/model";
import { STALE_BY_SOURCE, STALE_MS, paramsFor, type ScenarioId, type Side, CLASS_INDEX, type Params } from "./model/params";
import { MODEL_VERSION } from "./model/params";
import { cannotRate, gateMarket } from "./gate";
import { cpmmImpact, reserveSummary } from "./model/poolmath";
import type { BookSummary, CalEntry, MarketFile, SideSummary, Slat } from "./types";

export type StoredInputs = {
  coin: string; symbol: string; name: string; image: string; mint: string; mintInfo: MarketFile["mintInfo"];
  underlying: MarketFile["underlying"];
  venues: MarketFile["venues"]; venuesAt: number;
  depth: MarketFile["depth"];
  pools: MarketFile["pools"]; poolsAt: number;
  chart: { prices: [number, number][]; vols: [number, number][] } | null; chartAt: number;
  hl: (MarketFile["hl"] & { impactPxs: string[] | null; dayNtlVlm: number }) | null;
  book: { mid: number; up: [number, number][]; down: [number, number][]; at: number } | null;
};
export type StoredCurves = {
  coin: string; at: number; startedAt: number; source: string;
  buy: { usd: number; out: number; route: string[] }[];
  sell: { usd: number; inAmount: number; usdOut: number; route: string[] }[];
  errors: string[];
};

export function toMarketInputs(s: StoredInputs, c: StoredCurves | null): MarketInputs {
  const ladder: Ladder = { buy: c?.buy ?? [], sell: c?.sell ?? [], saturated: c ? saturation(c) : undefined };
  const prices = s.chart?.prices ?? [];
  const vols = new Map((s.chart?.vols ?? []).map(([t, v]) => [t, v]));
  const entry = prices.map(([t, p]) => ({ t, p, v: vols.get(t) ?? 0 })).filter((e) => e.p > 0);
  const price = entry.length ? entry[entry.length - 1].p : s.underlying.price;
  return {
    coin: s.coin,
    symbol: s.symbol,
    price,
    oi: s.underlying.oi,
    venues: s.venues,
    entry,
    cex: { up: s.depth.up, down: s.depth.down },
    dex: { up: dexCurve(ladder, "up"), down: dexCurve(ladder, "down") },
    book: s.book ? { up: s.book.up, down: s.book.down, mid: s.book.mid } : null,
    hl: s.hl ? { coin: s.hl.coin, oi: s.hl.oiCgUsd ?? s.hl.oiApiUsd / 2, maxLev: s.hl.maxLev } : null,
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

/** Aggregate OI (Coingecko, all venues) not accounted for by the ten venues we scan. Counted in the rating; shown beside it. */
export function unscannedShare(s: StoredInputs) {
  const scanned = s.venues.reduce((a, v) => a + v.oi, 0);
  return s.underlying.oi > 0 ? Math.max(0, 1 - scanned / s.underlying.oi) : 0;
}

export function summarise(r: SideResult): SideSummary {
  return {
    side: r.side, cls: r.cls, k: r4(r.k), q: r0(r.q), levOi: r0(r.levOi), moveQ: r4(r.moveQ), spark: r0(r.spark),
    sparkSolana: r0(r.sparkSolana), sparkCex: r0(r.sparkCex), solanaShare: r4(r.solanaShare),
    firebreak2: r0(r.firebreak2), firebreak5: r0(r.firebreak5), solana2: r0(r.solana2), fuelRatio5: r4(r.fuelRatio5),
    spread: { finalMove: r4(r.spread.finalMove), burn: r0(r.spread.burn), steps: r.spread.steps.length, capped: r.spread.capped },
    solanaOnlyOverride: r.solanaOnlyOverride,
  };
}

export const usd = (x: number) => {
  const a = Math.abs(x);
  if (a >= 1e9) return `$${(x / 1e9).toFixed(a >= 1e10 ? 0 : 1)}B`;
  if (a >= 1e6) return `$${(x / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
  if (a >= 1e3) return `$${Math.round(x / 1e3)}k`;
  return `$${Math.round(x)}`;
};

export function sentenceFor(symbol: string, venues: string[], s: SideSummary) {
  const where = venues.length ? ` on ${venues.slice(0, 3).join(", ").replace(/, ([^,]*)$/, " and $1")}` : "";
  const act = s.side === "up" ? "buying" : "selling";
  const who = s.side === "up" ? "short" : "long";
  return `${symbol}${where}: ${usd(s.spark)} of spot ${act} would trigger ${usd(s.q)} of ${who} liquidations.`;
}

export function buildMarket(s: StoredInputs, c: StoredCurves | null, now: number, folds: string[]): MarketFile {
  const inp = toMarketInputs(s, c);
  const PS = paramsFor(inp.oi, inp.cex.up);
  const run = (side: Side, sc: ScenarioId) => rateSide(inp, side, PS[sc]);
  const res = {
    up: { cautious: run("up", "cautious"), central: run("up", "central"), hot: run("up", "hot") },
    down: { cautious: run("down", "cautious"), central: run("down", "central"), hot: run("down", "hot") },
  };
  const worstCentral = worse(res.up.central, res.down.central);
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
  const slat: Slat = {
    coin: s.coin, symbol: s.symbol, name: s.name, image: s.image, oi: r0(s.underlying.oi),
    worst: worstSum,
    up: { cautious: summarise(res.up.cautious), central: summarise(res.up.central), hot: summarise(res.up.hot) },
    down: { cautious: summarise(res.down.cautious), central: summarise(res.down.central), hot: summarise(res.down.hot) },
    range, book: { up: bs("up"), down: bs("down") }, venues: venuesSorted, stale, ages,
    sentence: sentenceFor(s.symbol, venuesSorted, worstSum),
    unscannedShare: r4(unscannedShare(s)),
  };
  slat.flags = gateMarket(s, c, worstSum, now, slat.unscannedShare ?? 0);
  slat.cannotRate = cannotRate(slat.flags);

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
    ab("Oracle-venue spot only (Hyperliquid’s reference set)", (i) => ({ ...i, cex: { up: s.depth.oracleUp ?? i.cex.up, down: s.depth.oracleDown ?? i.cex.down } })),
    ab("Without Solana spot (Jupiter)", (i) => ({ ...i, dex: { up: [[0, 0]], down: [[0, 0]] } })),
    ab("Solana spot only (no CEX depth)", (i) => ({ ...i, cex: { up: 0, down: 0 } })),
    ab("Only the ten venues we scan (no long-tail venues)", (i) => ({ ...i, oi: Math.min(i.oi, i.venues.reduce((a, v) => a + v.oi, 0)) })),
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

  return {
    version: MODEL_VERSION, at: now, params: PS, coin: s.coin, symbol: s.symbol, name: s.name, image: s.image, mint: s.mint, mintInfo: s.mintInfo,
    inputs: inp, slat, underlying: s.underlying, venues: s.venues, depth: s.depth, pools: s.pools, ladder,
    hl: s.hl ? { coin: s.hl.coin, maxLev: s.hl.maxLev, oiApiUsd: r0(s.hl.oiApiUsd), oiCgUsd: s.hl.oiCgUsd, markPx: s.hl.markPx, oraclePx: s.hl.oraclePx, funding: s.hl.funding, at: s.hl.at } : null,
    ablations,
    wind: {
      oiChange1hPct: s.underlying.oiCh1h, oiChange24hPct: s.underlying.oiCh24h,
      venueFunding: s.venues.filter((v) => v.funding != null).map((v) => ({ id: v.id, name: v.name, ratePct: v.funding as number })),
      hlFundingHourlyPct: s.hl ? s.hl.funding * 100 : null,
      note: "Context only, never rated. The aggregate funding figure from Coingecko mixes venue intervals (it disagreed in sign with the venue figures for FIGHT), so only per-venue funding is shown, each in its own interval.",
    },
    oiCap: { targetK: 1.5, cap: suggestedOiCap(s.underlying.oi, worstCentral.k, 1.5), current: s.underlying.oi },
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
