import { describe, expect, it } from "vitest";
import { rateSide, skewFactor, type MarketInputs } from "./model";
import { SCENARIOS } from "./params";
import { oiCap, perpInputs, skewInput, toMarketInputs, tracedOi, type StoredInputs } from "../build";

const T0 = Date.UTC(2026, 11, 1);
const base = (over: Partial<MarketInputs> = {}): MarketInputs => ({
  coin: "t", symbol: "T", price: 1, oi: 10e6,
  venues: [{ id: "binance_futures", name: "Binance", oi: 10e6, maxLev: null, solana: false, funding: 0, symbols: [] }],
  entry: Array.from({ length: 14 * 24 }, (_, i) => ({ t: T0 + i * 3600_000, p: 1 + 0.02 * Math.sin(i / 9), v: 1e6 })),
  cex: { up: 400_000, down: 400_000 }, dex: { up: [[0, 0]], down: [[0, 0]] },
  ...over,
});
const C = SCENARIOS.central;

describe("v1.3 model", () => {
  it("rates the worse of the spot and the perp firebreak", () => {
    const spotOnly = rateSide(base(), "up", C);
    const thinPerp = rateSide(base({ perp: { oi: 10e6, up: [[0.02, 10_000], [0.05, 20_000], [0.1, 30_000]], down: [[0.02, 10_000], [0.05, 20_000], [0.1, 30_000]] } }), "up", C);
    expect(thinPerp.path).toBe("perp");
    expect(thinPerp.k).toBeGreaterThan(spotOnly.k);
    const deepPerp = rateSide(base({ perp: { oi: 10e6, up: [[0.02, 5e7], [0.1, 9e7]], down: [[0.02, 5e7], [0.1, 9e7]] } }), "up", C);
    expect(deepPerp.path).toBe("spot");
    expect(deepPerp.k).toBeCloseTo(spotOnly.k, 6);
  });
  it("applies a measured long/short skew to the unhedged share, clamped, and none when absent", () => {
    expect(skewFactor({ skew: null }, "down")).toBe(1);
    expect(skewFactor({ skew: { longShare: 0.6, source: "x" } }, "down")).toBeCloseTo(1.2);
    expect(skewFactor({ skew: { longShare: 0.6, source: "x" } }, "up")).toBeCloseTo(0.8);
    expect(skewFactor({ skew: { longShare: 0.95, source: "x" } }, "down")).toBe(1.5);
    const even = rateSide(base(), "down", C), skewed = rateSide(base({ skew: { longShare: 0.7, source: "x" } }), "down", C);
    expect(skewed.levOi).toBeCloseTo(even.levOi * 1.4, 3);
  });
  it("uses the live price as the reference and traced OI as the rating's fuel", () => {
    const s = {
      coin: "t", symbol: "T", underlying: { oi: 100e6, price: 0.9, at: T0 + 14 * 24 * 3600_000 }, venues: [{ id: "bybit", oi: 30e6 }, { id: "gate_futures", oi: 5e6 }],
      chart: { prices: [[T0, 1], [T0 + 3600_000, 1]], vols: [[T0, 1], [T0 + 3600_000, 1]] }, depth: { up: 1, down: 1 }, pools: [],
    } as unknown as StoredInputs;
    expect(tracedOi(s)).toBe(35e6);
    const i = toMarketInputs(s, null);
    expect(i.price).toBe(0.9);
    expect(i.oi).toBe(35e6);
    expect(i.oiAggregate).toBe(100e6);
    expect(i.entry[i.entry.length - 1].p).toBe(0.9);
  });
  it("traced OI never exceeds the aggregate", () => {
    expect(tracedOi({ venues: [{ oi: 50e6 }], underlying: { oi: 20e6 } } as never)).toBe(20e6);
  });
  it("reads measured skew from Binance top positions first, else Gate", () => {
    expect(skewInput({ ls: { at: 0, topPositionsLong: { binance: 0.6, gate: 0.4 }, accountsLong: {} } })?.longShare).toBe(0.6);
    expect(skewInput({ ls: { at: 0, topPositionsLong: { gate: 0.4 }, accountsLong: {} } })?.source).toMatch(/Gate/);
    expect(skewInput({ ls: null })).toBeNull();
  });
  it("sums perp books of the venues we hold and read, with their OI", () => {
    const p = perpInputs({ venues: [{ id: "gate_futures", oi: 2e6 }, { id: "bybit", oi: 0 }], perp: { at: 0, books: [{ venue: "gate_futures", symbol: "x", mid: 1, up: [[0.02, 1000]], down: [[0.02, 2000]], reachUp: 0.02, reachDown: 0.02, at: 0 }, { venue: "bybit", symbol: "x", mid: 1, up: [[0.02, 9]], down: [[0.02, 9]], reachUp: 0.02, reachDown: 0.02, at: 0 }] }, book: null } as never);
    expect(p?.oi).toBe(2e6);
    expect(p?.up.find(([x]) => x === 0.02)?.[1]).toBe(1000);
  });
  it("derives the OI cap from the model: at the cap the worse side rates at the target", () => {
    const inp = base({ cex: { up: 40_000, down: 40_000 } });
    const PS = { cautious: SCENARIOS.cautious, central: C, hot: SCENARIOS.hot };
    const cap = oiCap(inp, PS, 20e6);
    expect(cap.cap).toBeGreaterThan(0);
    expect(cap.cap!).toBeLessThan(inp.oi);
    const at = { ...inp, oi: cap.cap! };
    expect(Math.max(rateSide(at, "up", C).k, rateSide(at, "down", C).k)).toBeLessThanOrEqual(1.5 + 1e-3);
    expect(cap.tracedOi).toBe(10e6);
    expect(cap.aggregateOi).toBe(20e6);
  });
});
