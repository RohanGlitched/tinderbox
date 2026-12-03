import { describe, expect, it } from "vitest";
import { rateSide, type IndexSet, type MarketInputs } from "./model/model";
import { SCENARIOS } from "./model/params";
import { sparkReport, type SparkMarket } from "./spark";

const T0 = Date.UTC(2026, 11, 1);
const C = SCENARIOS.central;
const base = (over: Partial<MarketInputs> = {}): MarketInputs => ({
  coin: "t", symbol: "T", price: 1, oi: 10e6,
  venues: [{ id: "binance_futures", name: "Binance", oi: 10e6, maxLev: null, solana: false, funding: 0, symbols: [] }],
  entry: Array.from({ length: 14 * 24 }, (_, i) => ({ t: T0 + i * 3600_000, p: 1 + 0.02 * Math.sin(i / 9), v: 1e6 })),
  cex: { up: 5e6, down: 5e6 }, dex: { up: [[0, 0]], down: [[0, 0]] },
  ...over,
});
const priced: IndexSet = {
  venue: "Binance", oi: 10e6, unmeasured: 0,
  legs: [{ id: "a", w: 0.35, kind: "cex", up: 4e3, down: 4e3 }, { id: "b", w: 0.35, kind: "cex", up: 4e3, down: 4e3 }, { id: "pancake", w: 0.3, kind: "dex", up: 250_000, down: 250_000 }],
};
/** the market file as the builder would store it: the worse side of the Central rating is the headline */
const market = (inputs: MarketInputs): SparkMarket => {
  const up = rateSide(inputs, "up", C), down = rateSide(inputs, "down", C);
  const w = down.k >= up.k ? down : up;
  return { inputs, slat: { worst: { path: w.path, pathUsed: w.path, side: w.side, spark: w.spark, k: w.k } } };
};

describe("spark route: one rule for the headline", () => {
  const inp = base({ index: [priced] });
  const m = market(inp);
  it("the fixture is rated by the index path (not the spot default)", () => {
    expect(m.slat.worst.path).toBe("index");
  });
  it("with no path it uses the rating path and the worse side", () => {
    const r = sparkReport(m);
    expect(r.path).toBe("index");
    expect(r.ratingPath).toBe("index");
    expect(r.side).toBe(m.slat.worst.side);
    expect(r.spark).toBe(Math.round(m.slat.worst.spark));
    expect(r.referencePrice).toBe(inp.price);
  });
  it("the headline and the top-level spend agree: spend = slat.worst.spark, reached ~ Q, k from the same path", () => {
    const r = sparkReport(m);
    expect(r.headline).not.toBeNull();
    const h = r.headline!;
    expect(h.path).toBe("index");
    expect(h.side).toBe(m.slat.worst.side);
    expect(h.spend).toBe(Math.round(m.slat.worst.spark));
    expect(h.k).toBeCloseTo(m.slat.worst.k, 3);
    // spending the spark reaches about Q (the liquidation amount the spark is quoted for)
    expect(h.reachedUsd / (h.spend * h.k!)).toBeGreaterThan(0.97);
    expect(h.reachedUsd / (h.spend * h.k!)).toBeLessThan(1.03);
    expect(r.spend.liquidated).toBe(h.reachedUsd);
  });
  it("returns all three paths with k, spark and the spend result; null where the market has no such path", () => {
    const r = sparkReport(m);
    expect(Object.keys(r.paths).sort()).toEqual(["index", "perp", "spot"]);
    expect(r.paths.spot).toMatchObject({ k: expect.any(Number), spark: expect.any(Number), spend: { usd: Math.round(m.slat.worst.spark * 100) / 100 } });
    expect(r.paths.perp).toBeNull();
    expect(r.paths.index).toMatchObject({ sets: true, lowerBound: false, venue: "Binance" });
    expect((r.paths.spot as { spend: { liquidated: number } }).spend.liquidated).toBeGreaterThanOrEqual(0);
  });
  it("path=spot selects the spot path explicitly, and the headline does not move", () => {
    const a = sparkReport(m), b = sparkReport(m, { path: "spot", usd: 123_456 });
    expect(b.path).toBe("spot");
    expect(b.spark).not.toBe(a.spark);
    expect(b.spend.usd).toBe(123_456);
    expect(b.headline).toEqual(a.headline);
    expect(b.paths.index).toMatchObject({ spend: { usd: 123_456 } });
  });
  it("a market with only spot books defaults to spot and has no perp or index path", () => {
    const sm = market(base());
    const r = sparkReport(sm);
    expect(r.path).toBe("spot");
    expect(r.headline!.path).toBe("spot");
    expect(r.paths.perp).toBeNull();
    expect(r.paths.index).toBeNull();
  });
  it("cannot-rate markets have no headline", () => {
    const sm = market(base());
    expect(sparkReport({ ...sm, slat: { ...sm.slat, cannotRate: true } }).headline).toBeNull();
  });
});
