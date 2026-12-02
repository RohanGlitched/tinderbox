import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { cascade, classOf, curveAt, dexCurve, firebreak, fuelAt, fuelMap, invert, ladderImpacts, rateSide, suggestedOiCap, type Ladder, type MarketInputs } from "./model";
import { SCENARIOS } from "./params";
import { cpmmImpact } from "./poolmath";
import { canonical, merkleRoot } from "./merkle";

// A synthetic constant-product pool: $1M of USDC against 10M tokens (price $0.10), no fee.
const R = 1_000_000;
const X = 10_000_000;
function cpmmLadder(): Ladder {
  const rungs = [100, 1_000, 10_000, 50_000, 250_000, 1_000_000];
  return {
    buy: rungs.map((usd) => ({ usd, out: (X * usd) / (R + usd) })),
    sell: rungs.map((usd) => {
      const tokens = usd / 0.1;
      return { usd, inAmount: tokens, usdOut: (R * tokens) / (X + tokens) };
    }),
  };
}

const inputs = (over: Partial<MarketInputs> = {}): MarketInputs => {
  const t0 = Date.UTC(2026, 11, 1);
  const entry = Array.from({ length: 14 * 24 }, (_, i) => ({ t: t0 + i * 3600_000, p: 0.1 * (1 + 0.02 * Math.sin(i / 9)), v: 1_000_000 }));
  entry[entry.length - 1].p = 0.1;
  return {
    coin: "test", symbol: "TEST", price: 0.1, oi: 10_000_000,
    venues: [{ id: "binance_futures", name: "Binance", oi: 6_000_000, maxLev: null, solana: false, funding: 0, symbols: [] }, { id: "hyperliquid", name: "Hyperliquid", oi: 2_000_000, maxLev: 5, solana: false, funding: 0, symbols: [] }],
    entry, cex: { up: 200_000, down: 220_000 }, dex: { up: dexCurve(cpmmLadder(), "up"), down: dexCurve(cpmmLadder(), "down") },
    ...over,
  };
};

describe("Solana leg from a quote ladder", () => {
  it("recovers the constant-product marginal price curve", () => {
    const c = dexCurve(cpmmLadder(), "up");
    // marginal price after spending S on a CPMM rises by (1 + S/R)^2 - 1
    for (const [m, s] of c.slice(1)) {
      const sMid = s; // marginal is between rungs, so compare against the bracket
      expect(m).toBeGreaterThan(0);
      expect(m).toBeLessThan((1 + sMid / R) ** 2 - 1 + 1e-9);
    }
    expect(curveAt(c, 0)).toBe(0);
  });
  it("average execution matches the reserve formula when the pool is the only venue", () => {
    const imp = ladderImpacts(cpmmLadder(), "up");
    for (const r of imp) expect(r.impact).toBeCloseTo(cpmmImpact(R, r.usd, "up", 0), 6);
    const sell = ladderImpacts(cpmmLadder(), "down");
    for (const r of sell) expect(r.impact).toBeCloseTo(cpmmImpact(R, r.usd, "down", 0), 6);
  });
});

describe("fuel map", () => {
  it("never exceeds leveraged OI and excludes the brink", () => {
    const f = fuelMap(inputs(), "up", SCENARIOS.central);
    expect(f.levOi).toBe(5_000_000);
    expect(f.cum[f.cum.length - 1] + f.brinkUsd).toBeCloseTo(5_000_000, 0);
    expect(f.moves[0]).toBeGreaterThanOrEqual(0.01);
    expect(fuelAt(f, 0.005)).toBe(0);
  });
  it("hot fuel ignites more than cautious fuel", () => {
    const hot = rateSide(inputs(), "up", SCENARIOS.hot);
    const cau = rateSide(inputs(), "up", SCENARIOS.cautious);
    expect(hot.k).toBeGreaterThan(cau.k);
  });
});

describe("spark and ignition", () => {
  it("Spark@Q does not depend on the OI level, and k scales linearly with it", () => {
    const a = rateSide(inputs(), "up", SCENARIOS.central);
    const b = rateSide(inputs({ oi: 20_000_000, venues: inputs().venues.map((v) => ({ ...v, oi: v.oi * 2 })) }), "up", SCENARIOS.central);
    expect(b.spark).toBeCloseTo(a.spark, 3);
    expect(b.k / a.k).toBeCloseTo(2, 6);
    const cap = suggestedOiCap(10_000_000, a.k, 1.5)!;
    const c = rateSide(inputs({ oi: cap, venues: inputs().venues.map((v) => ({ ...v, oi: (v.oi * cap) / 10_000_000 })) }), "up", SCENARIOS.central);
    expect(c.k).toBeCloseTo(1.5, 6);
  });
  it("invert is the inverse of the firebreak", () => {
    const F = firebreak(inputs(), "up", SCENARIOS.central);
    const x = invert(F, 300_000, 3);
    expect(F(x)).toBeCloseTo(300_000, -1);
  });
  it("the cascade never moves less than the spend alone", () => {
    const inp = inputs();
    const p = SCENARIOS.central;
    const F = firebreak(inp, "up", p);
    const f = fuelMap(inp, "up", p);
    const c = cascade(F, f, 250_000, p, "up");
    expect(c.finalMove).toBeGreaterThanOrEqual(c.steps[0].x);
    expect(c.burn).toBeGreaterThanOrEqual(c.steps[0].burn);
  });
  it("classes follow the frozen thresholds", () => {
    expect(classOf(0.49)).toBe("low");
    expect(classOf(0.5)).toBe("moderate");
    expect(classOf(1.5)).toBe("high");
    expect(classOf(4)).toBe("veryhigh");
    expect(classOf(10)).toBe("extreme");
  });
  it("a Solana-only firebreak with a small spark is Extreme", () => {
    const tiny: Ladder = { buy: [{ usd: 100, out: 1000 }, { usd: 10_000, out: 50_000 }], sell: [{ usd: 100, inAmount: 1000, usdOut: 99 }, { usd: 10_000, inAmount: 100_000, usdOut: 5_000 }] };
    const r = rateSide(inputs({ cex: { up: 0, down: 0 }, dex: { up: dexCurve(tiny, "up"), down: dexCurve(tiny, "down") }, oi: 40_000_000 }), "up", SCENARIOS.central);
    expect(r.cls).toBe("extreme");
  });
});

describe("commitment", () => {
  it("canonical JSON sorts keys and the root is stable", async () => {
    expect(canonical({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe('{"a":[2,{"c":2,"d":1}],"b":1}');
    const h = async (d: Uint8Array) => new Uint8Array(createHash("sha256").update(d).digest());
    const a = await merkleRoot([{ x: 1 }, { y: 2 }, { z: 3 }], h);
    const b = await merkleRoot([{ x: 1 }, { y: 2 }, { z: 3 }], h);
    expect(a.root).toBe(b.root);
    expect(a.root).toMatch(/^[0-9a-f]{64}$/);
  });
});
