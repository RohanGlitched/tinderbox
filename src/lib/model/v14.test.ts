import { describe, expect, it } from "vitest";
import { indexCost, indexPath, rateSide, type IndexSet, type MarketInputs } from "./model";
import { SCENARIOS } from "./params";
import { cleanDepth } from "../depth";
import { oiCap } from "../build";
import { gateMarket } from "../gate";
import { COVERAGE_FLOOR, tracedOiOf } from "../oi";
import type { StoredInputs } from "../build";

const T0 = Date.UTC(2026, 11, 1);
const C = SCENARIOS.central;
const base = (over: Partial<MarketInputs> = {}): MarketInputs => ({
  coin: "t", symbol: "T", price: 1, oi: 10e6,
  venues: [{ id: "binance_futures", name: "Binance", oi: 10e6, maxLev: null, solana: false, funding: 0, symbols: [] }],
  entry: Array.from({ length: 14 * 24 }, (_, i) => ({ t: T0 + i * 3600_000, p: 1 + 0.02 * Math.sin(i / 9), v: 1e6 })),
  cex: { up: 4e6, down: 4e6 }, dex: { up: [[0, 0]], down: [[0, 0]] },
  ...over,
});

describe("v1.4 depth hygiene", () => {
  const row = (id: string, up: number, down: number, vol: number, trust = 9) => ({ id, up, down, volumeUsd: vol, trust });
  it("counts one exchange once even with three quote currencies (Bullish)", () => {
    const d = cleanDepth([row("bullish", 181e3, 180e3, 9e5), row("bullish", 181e3, 181e3, 8e5), row("bullish", 182e3, 181e3, 7e5), row("a", 100e3, 90e3, 5e6), row("b", 90e3, 80e3, 4e6), row("c", 80e3, 70e3, 3e6), row("d", 70e3, 60e3, 2e6), row("e", 60e3, 50e3, 1e6)]);
    expect(d.rows.filter((r) => r.id === "bullish" && r.dedup).length).toBe(2);
    expect(d.duplicates).toBe(2);
  });
  it("drops a twin book on another exchange (same up, down and volume)", () => {
    const d = cleanDepth([row("weex", 6.3e6, 6.32e6, 1e6, 8), row("bitunix", 6.4e6, 6.36e6, 1.02e6, 8), row("x", 1e6, 1e6, 2e6)]);
    expect(d.rows.find((r) => r.id === "weex")?.dedup ?? d.rows.find((r) => r.id === "bitunix")?.dedup).toMatch(/same book/);
  });
  it("caps one venue's share of the sum", () => {
    const rows = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"].map((id, i) => row(id, i === 0 ? 1e7 : 1e5, i === 0 ? 1e7 : 1e5, (10 - i) * 1e6 + i * 1.3e5));
    const d = cleanDepth(rows);
    expect(d.capped).toBeGreaterThan(0);
    expect(1e7 / d.up).toBeGreaterThan(0.19);
    expect(d.up).toBeLessThan(1e7 + 9e5);
    expect(d.up).toBeGreaterThan(0);
  });
});

describe("v1.4 index path", () => {
  const set: IndexSet = { venue: "Binance", oi: 10e6, unmeasured: 0, legs: [
    { id: "a", w: 0.4, kind: "cex", up: 1e5, down: 1e5 }, { id: "b", w: 0.2, kind: "cex", up: 1e5, down: 1e5 }, { id: "alpha", w: 0.4, kind: "chain", up: 0, down: 0 }] };
  const dex: [number, number][] = [[0, 0], [0.05, 5_000], [0.2, 60_000]];
  it("costs the cheaper of moving every leg or the cheapest legs within the deviation cap", () => {
    const all = indexCost(set, dex, "up", C, 0.02);
    expect(all.cost).toBeGreaterThan(0);
    // the on-chain leg is the cheap door for a small index move
    expect(all.door).toMatch(/alpha/);
    expect(all.chain).toBeGreaterThan(0);
    // beyond legCap x weight the single legs cannot do it: every leg moves
    expect(indexCost(set, dex, "up", C, 0.09).door).toBe("all legs");
  });
  it("makes the on-chain leg the binding door and the rating follows the worse of the three paths", () => {
    const thin = rateSide(base({ index: [set], dex: { up: dex, down: dex } }), "up", C);
    const none = rateSide(base({ dex: { up: dex, down: dex } }), "up", C);
    expect(thin.kIndex).not.toBeNull();
    expect(thin.k).toBeGreaterThanOrEqual(none.k);
    const ip = indexPath(base({ index: [set], dex: { up: dex, down: dex } }), "up", C);
    expect(ip?.k).toBeGreaterThan(0);
  });
});

describe("v1.4 OI cap and coverage", () => {
  it("is exactly OI x target / k and needs no cap when the market already rates Low", () => {
    const inp = base({ cex: { up: 40_000, down: 40_000 } });
    const PS = { cautious: SCENARIOS.cautious, central: C, hot: SCENARIOS.hot };
    const cap = oiCap(inp, PS, 20e6, [], [{ id: "binance_futures", name: "Binance", oi: 10e6 }]);
    const k = Math.max(rateSide(inp, "up", C).k, rateSide(inp, "down", C).k);
    expect(cap.cap).toBeCloseTo((10e6 * 1.5) / k, -1);
    expect(cap.perVenue?.[0].cap).toBe(cap.cap);
    const deep = oiCap(base({ cex: { up: 5e9, down: 5e9 } }), PS, 20e6, [], []);
    expect(deep.noCapNeeded).toBe(true);
    expect(deep.cap).toBeNull();
  });
  it("counts Bitget at twice Coingecko's figure and caps traced OI at the corrected aggregate", () => {
    expect(tracedOiOf([{ id: "bitget_futures", oi: 3e6 }, { id: "bybit", oi: 1e6 }], 10e6)).toBe(7e6);
    expect(tracedOiOf([{ id: "bybit", oi: 50e6 }], 10e6)).toBe(10e6);
  });
  it("blocks a rating below the coverage floor", () => {
    const s = { coin: "t", symbol: "T", underlying: { oi: 100e6, price: 1, at: 0 }, venues: [{ id: "bybit", oi: 6e6 }], depth: { up: 1e5, down: 1e5, usable: 5, listed: 5, venues: [] }, pools: [], chartAt: 0, venuesAt: 0, poolsAt: 0 } as unknown as StoredInputs;
    const f = gateMarket(s, null, { firebreak2: 1e6, solanaOnlyOverride: false } as never, 0, 0.94);
    expect(f.some((x) => x.code === "coverage_below_floor" && x.severity === "block")).toBe(true);
    expect(COVERAGE_FLOOR).toBe(0.25);
  });
});
