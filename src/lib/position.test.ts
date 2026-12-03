import { describe, expect, it } from "vitest";
import { MEASURED_TO, spotToReach, tinderboxFor, viewPosition } from "./position";
import { SCENARIOS } from "./model/params";
import { JLP_POOL, KNOWN_CUSTODIES, type Custody, type Position } from "./sources/jupperps";
import type { MarketFile } from "./types";

const SOL_MINT = "So11111111111111111111111111111111111111112";
const side = (s: "up" | "down") => ({ side: s, cls: "low", k: 0.3, q: 59e6, levOi: 5e8, moveQ: 0.05, spark: 177e6 }) as never;
// a market whose firebreak is CEX depth only: $1M within 2% each way, extended by (x/2%)^0.5 (Central)
const market = {
  coin: "solana", symbol: "SOL", mint: SOL_MINT, at: 1, version: "v1.3",
  params: { central: { ...SCENARIOS.central, hedged: 0.75 } },
  underlying: { oi: 5e9 },
  inputs: { coin: "solana", symbol: "SOL", price: 100, oi: 1e9, venues: [], entry: [], cex: { up: 1e6, down: 1e6 }, dex: { up: [[0, 0]], down: [[0, 0]] } },
  slat: { up: { central: side("up") }, down: { central: side("down") }, cannotRate: false, flags: [] },
} as unknown as MarketFile;

describe("spot to reach a liquidation price", () => {
  it("is measured inside 2%, an extrapolation beyond, and past the curve beyond its end", () => {
    const a = spotToReach(market, "down", 0.01);
    expect(a.basis).toBe("measured");
    expect(a.usd).toBeCloseTo(1e6 * Math.sqrt(0.5), 0);
    const b = spotToReach(market, "down", 0.08);
    expect(b.basis).toBe("extrapolated");
    expect(b.usd).toBeCloseTo(2e6, 0);
    expect(b.measuredUsd).toBeCloseTo(1e6, 0);
    expect(b.measuredTo).toBe(MEASURED_TO);
    expect(b.text).toMatch(/^beyond the measured curve \(more than \$1\.0M of spot selling\)/);
    const c = spotToReach(market, "up", 3.5);
    expect(c.basis).toBe("beyond");
    expect(c.usd).toBeNull();
    expect(c.text).toMatch(/more than \$1\.0M of spot buying/);
  });
  it("says plainly when Tinderbox does not rate the market", () => {
    const t = tinderboxFor(null, "ETH", "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs", "down", 0.1);
    expect(t.rated).toBe(false);
    if (!t.rated) expect(t.reason).toMatch(/not rated by Tinderbox/);
    // a market file for another mint is not this market
    expect(tinderboxFor(market, "SOL", "Other111111111111111111111111111111111111111", "down", 0.1).rated).toBe(false);
  });
});

describe("a position row", () => {
  const custody = {
    mint: SOL_MINT, decimals: 9, isStable: false,
    pricing: { tradeImpactFeeScalar: 0n, swapSpread: 0n, maxLeverage: 5_000_000n, maxGlobalLongSizes: 0n, maxGlobalShortSizes: 0n },
    assets: { owned: 0n, locked: 0n, feesReserves: 0n, guaranteedUsd: 0n, globalShortSizes: 0n, globalShortAveragePrices: 0n },
    fundingRateState: { cumulativeInterestRate: 0n, lastUpdate: 0, hourlyFundingDbps: 0n },
    decreasePositionBps: 6n, debt: 0n, borrowLendInterestsAccured: 0n,
  } as unknown as Custody;
  const pos: Position = {
    owner: "x", pool: JLP_POOL, custody: KNOWN_CUSTODIES.SOL, collateralCustody: KNOWN_CUSTODIES.SOL, openTime: 1, updateTime: 2, side: "long",
    price: 100_000_000n, sizeUsd: 10_000_000_000n, collateralUsd: 1_000_000_000n, realisedPnlUsd: 0n, cumulativeInterestSnapshot: 0n, lockedAmount: 0n,
  };
  it("measures the distance from the oracle price and joins the market's spark", () => {
    // liquidation: maxLoss = 20 + 6 = $26, diff = (1000 - 26) x 100 / 10000 = 9.74 -> $90.26; mark $98 -> 7.9% below
    const r = viewPosition("P", pos, custody, custody, { usd: 98, source: "doves-ag", timestamp: 10 }, market, 100);
    expect(r.liquidationPrice).toBe(90.26);
    expect(r.leverage).toBe(10);
    expect(r.direction).toBe("down");
    expect(r.move).toBeCloseTo(1 - 90.26 / 98, 6);
    expect(r.pastLiquidation).toBe(false);
    expect(r.tinderbox.rated).toBe(true);
    if (r.tinderbox.rated) {
      expect(r.tinderbox.spotToReach.basis).toBe("extrapolated");
      expect(r.tinderbox.sparkFirst).toBe(true); // Spark@Q move 5% comes before 7.9%
      expect(r.tinderbox.class).toBe("low");
    }
    expect(r.sentence).toMatch(/^Your 10\.0x SOL long liquidates at \$90\.26, 7\.90% below the oracle price \(\$98\.00\)\. Reaching it is beyond the measured curve/);
  });
  it("flags a position the price has already passed", () => {
    const r = viewPosition("P", pos, custody, custody, { usd: 89, source: "doves-ag", timestamp: 10 }, market, 100);
    expect(r.pastLiquidation).toBe(true);
    expect(r.sentence).toMatch(/already past it/);
  });
});
