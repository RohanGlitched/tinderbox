import { describe, expect, it } from "vitest";
import { cpCost, indexPaths, rateSide, INDEX_MIN_MEASURED, type IndexSet, type MarketInputs } from "./model";
import { SCENARIOS, floatHedgeCap, paramsFor } from "./params";
import { cleanDepth } from "../depth";
import { referencePrice } from "../refprice";
import { dexFamily, perpVenueOf, matchPools } from "../dexlegs";
import { OI_CONVENTION, tracedOiOf, adjustedVenues } from "../oi";

const T0 = Date.UTC(2026, 11, 1);
const C = SCENARIOS.central;
const base = (over: Partial<MarketInputs> = {}): MarketInputs => ({
  coin: "t", symbol: "T", price: 1, oi: 10e6,
  venues: [{ id: "binance_futures", name: "Binance", oi: 10e6, maxLev: null, solana: false, funding: 0, symbols: [] }],
  entry: Array.from({ length: 14 * 24 }, (_, i) => ({ t: T0 + i * 3600_000, p: 1 + 0.02 * Math.sin(i / 9), v: 1e6 })),
  cex: { up: 4e6, down: 4e6 }, dex: { up: [[0, 0]], down: [[0, 0]] },
  ...over,
});

describe("v1.5 index legs: measured weight", () => {
  const legs = (dexUsd: number | null): IndexSet["legs"] => [
    { id: "a", w: 0.35, kind: "cex", up: 4e3, down: 4e3 }, { id: "b", w: 0.35, kind: "cex", up: 4e3, down: 4e3 },
    ...(dexUsd ? [{ id: "pancake", w: 0.3, kind: "dex" as const, up: dexUsd, down: dexUsd }] : []),
  ];
  it("prices a DEX leg as constant product on its reserve", () => {
    // $245k per side, 4% down: R (1/sqrt(0.96) - 1)
    expect(cpCost(245_000, "down", 0.04)).toBeCloseTo(245_000 * (1 / Math.sqrt(0.96) - 1), 3);
    expect(cpCost(245_000, "up", 0.04)).toBeCloseTo(245_000 * (Math.sqrt(1.04) - 1), 3);
    expect(cpCost(0, "up", 0.04)).toBe(0);
  });
  it("adding the priced leg raises the index cost (SOON: the free 31% leg is no longer free)", () => {
    const free: IndexSet = { venue: "Binance", oi: 10e6, unmeasured: 0.3, legs: legs(null) };
    const priced: IndexSet = { venue: "Binance", oi: 10e6, unmeasured: 0, legs: legs(250_000) };
    const a = indexPaths(base({ index: [free] }), "down", C)!.any!;
    const b = indexPaths(base({ index: [priced] }), "down", C)!.any!;
    expect(b.spark).toBeGreaterThan(a.spark);
    expect(b.k).toBeLessThan(a.k);
  });
  it("an index measured on under 80% of its weight is a lower bound and cannot set the rating", () => {
    const free: IndexSet = { venue: "Binance", oi: 10e6, unmeasured: 0.3, legs: legs(null) };
    expect(0.7).toBeLessThan(INDEX_MIN_MEASURED);
    const inp = base({ index: [free], cex: { up: 5e6, down: 5e6 } });
    const ip = indexPaths(inp, "down", C)!;
    expect(ip.set).toBeNull();
    expect(ip.any!.lowerBound).toBe(true);
    const r = rateSide(inp, "down", C);
    expect(r.path).not.toBe("index");
    expect(r.pathUsed).toBe(r.path);
    expect(r.kIndex).toBeGreaterThan(r.k); // reported, but not used
    expect(r.lowerBound).toBe(true);
    expect(r.indexMeasured).toBeCloseTo(0.7, 6);
  });
  it("a fully measured index may set the rating", () => {
    const priced: IndexSet = { venue: "Binance", oi: 10e6, unmeasured: 0, legs: legs(250_000) };
    const r = rateSide(base({ index: [priced], cex: { up: 5e6, down: 5e6 } }), "down", C);
    expect(r.lowerBound).toBe(false);
    expect(r.path).toBe("index");
  });
  it("recognises DEX and perp constituents", () => {
    expect(dexFamily("pancakeswapV3")?.label).toBe("PancakeSwap v3");
    expect(dexFamily("BinanceAlpha")).toBeNull();
    expect(dexFamily("kucoin")).toBeNull();
    expect(perpVenueOf("binance_future")).toBe("binance_futures");
    expect(perpVenueOf("Bybit_Futures")).toBe("bybit");
    const pools = [{ address: "a", dex: "pancakeswap-v3-bsc", name: "X / WBNB", reserveUsd: 500, volume24h: 1 }, { address: "b", dex: "uniswap-v3-bsc", name: "X / Y", reserveUsd: 900, volume24h: 1 }];
    expect(matchPools(pools, dexFamily("pancakeswapV3")!).map((p) => p.address)).toEqual(["a"]);
  });
});

describe("v1.5 reference price", () => {
  it("is the median of venue prices, robust to one stale outlier", () => {
    const t = Date.now();
    const s = {
      underlying: { price: 0.0216, at: t } as never,
      venues: [{ id: "a", name: "A", oi: 1, maxLev: null, solana: false, funding: 0, symbols: [], px: 0.02085, idx: 0.02083 }, { id: "b", name: "B", oi: 1, maxLev: null, solana: false, funding: 0, symbols: [], px: 0.02086 }, { id: "c", name: "C", oi: 1, maxLev: null, solana: false, funding: 0, symbols: [], px: 0.0301 }],
      venuesAt: t - 60_000, hl: null,
    };
    const r = referencePrice(s as never)!;
    expect(r.price).toBeGreaterThan(0.0208);
    expect(r.price).toBeLessThan(0.0217);
    expect(r.parts.some((p) => p.px === 0.0301)).toBe(false); // the 44% outlier is dropped
  });
  it("falls back to Coingecko's price with nothing else", () => {
    const r = referencePrice({ underlying: { price: 5, at: 1 } as never, venues: [], venuesAt: 0, hl: null })!;
    expect(r.price).toBe(5);
  });
});

describe("v1.5 depth and conventions", () => {
  const row = (id: string, pair: string, up: number, down: number, vol: number, trust = 9) => ({ id, pair, up, down, volumeUsd: vol, trust });
  it("an exchange keeps its deepest quote book, not the one with more volume (Binance USDT vs USDC)", () => {
    const d = cleanDepth([row("binance", "FIGHT/USDC", 0.55e6, 1.1e6, 9e6), row("binance", "FIGHT/USDT", 1.6e6, 4.1e6, 5e6), row("x", "a", 1e5, 1e5, 1e6)]);
    const usdt = d.rows.find((r) => r.pair === "FIGHT/USDT")!;
    const usdc = d.rows.find((r) => r.pair === "FIGHT/USDC")!;
    expect(usdt.dedup).toBeNull();
    expect(usdc.dedup).toMatch(/same exchange/);
  });
  it("two exchanges with the same up and down depth are one book even when their volumes differ (WEEX and Bitunix)", () => {
    const d = cleanDepth([row("weex", "x", 6.30e6, 6.32e6, 117e6, 8), row("bitunix", "x", 6.40e6, 6.36e6, 11.8e6, 8), row("z", "x", 1e6, 1e6, 2e6)]);
    expect(d.duplicates).toBe(1);
  });
  it("counts Bitget and KuCoin at the exchanges' figures and MEXC as Coingecko reports", () => {
    expect(OI_CONVENTION).toEqual({ bitget_futures: 2, kumex: 2 });
    const v = [{ id: "bitget_futures", oi: 1 }, { id: "kumex", oi: 1 }, { id: "mxc_futures", oi: 1 }, { id: "gate_futures", oi: 1 }];
    expect(adjustedVenues(v).map((x) => x.oi)).toEqual([2, 2, 1, 1]);
    expect(tracedOiOf(v, 100)).toBe(6);
    expect(tracedOiOf(v, 100, {})).toBe(4);
  });
  it("caps the hedged share at what the float could hedge", () => {
    expect(floatHedgeCap(40e6, 64e6)).toBeCloseTo(0.625, 3);
    expect(floatHedgeCap(null, 64e6)).toBe(1);
    expect(floatHedgeCap(1e9, 64e6)).toBe(1);
    const p = paramsFor(5e7, undefined, 0.4);
    expect(p.central.hedged).toBe(0.4);
    expect(p.hot.hedged).toBe(0.3);
    expect(paramsFor(5e7).central.hedged).toBe(0.5);
  });
});
