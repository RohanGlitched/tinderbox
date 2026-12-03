import { describe, expect, it } from "vitest";
import {
  DISC, KNOWN_CUSTODIES, JLP_POOL, POSITION_SIZE, b58decode, b58encode, bandLiquidations, cumulativeInterestNow, decodeCustody, decodePool,
  decodePosition, decodePriceFeed, decodeSlice, hourlyBorrowRate, isAddress, liquidationOf, usd6, type Custody, type Position,
} from "./jupperps";

// Fixtures are written at absolute byte offsets (checked against the live SOL custody and a live Position on Dec 3 2026),
// not with the decoder's own field order, so a layout slip in the decoder fails here.
const key = (k: string) => Buffer.from(b58decode(k));
const W = (b: Buffer) => ({
  pk: (o: number, k: string) => key(k).copy(b, o),
  u8: (o: number, v: number) => b.writeUInt8(v, o),
  u32: (o: number, v: number) => b.writeUInt32LE(v, o),
  u64: (o: number, v: bigint) => b.writeBigUInt64LE(v, o),
  i64: (o: number, v: bigint) => b.writeBigInt64LE(v, o),
  u128: (o: number, v: bigint) => (b.writeBigUInt64LE(v & ((1n << 64n) - 1n), o), b.writeBigUInt64LE(v >> 64n, o + 8)),
  f32: (o: number, v: number) => b.writeFloatLE(v, o),
});
const OWNER = "vjoeSRFUdqDH9nntrYeiCkBaQoRoMYqMGsckGzG3C6D";

function positionBuf(o: { side: 1 | 2; price: bigint; size: bigint; coll: bigint; snapshot: bigint; collateralCustody?: string }) {
  const b = Buffer.alloc(POSITION_SIZE);
  Buffer.from(DISC.position, "hex").copy(b, 0);
  const w = W(b);
  w.pk(8, OWNER); w.pk(40, JLP_POOL); w.pk(72, KNOWN_CUSTODIES.SOL); w.pk(104, o.collateralCustody ?? KNOWN_CUSTODIES.SOL);
  w.i64(136, 1796256607n); w.i64(144, 1796277863n); w.u8(152, o.side);
  w.u64(153, o.price); w.u64(161, o.size); w.u64(169, o.coll); w.i64(177, -5_000_000n);
  w.u128(185, o.snapshot); w.u64(201, 2730884749552n); w.u8(209, 255);
  return b;
}

function custodyBuf(o: { cumulative: bigint; lastUpdate: number; owned?: bigint; locked?: bigint; hourlyDbps?: bigint }) {
  const b = Buffer.alloc(2000);
  Buffer.from(DISC.custody, "hex").copy(b, 0);
  const w = W(b);
  w.pk(8, JLP_POOL); w.pk(40, "So11111111111111111111111111111111111111112");
  w.u8(104, 9); w.u8(105, 0);
  w.u64(151, 3_750_000_000_000_000n); // tradeImpactFeeScalar
  w.u64(175, 5_000_000n); // maxLeverage: 500x in bps
  w.u64(183, 200_000_000_000_000n); w.u64(191, 80_000_000_000_000n);
  for (let i = 199; i < 206; i++) w.u8(i, 1);
  w.u64(222, o.owned ?? 4_712_211_244_898_201n); w.u64(230, o.locked ?? 464_873_585_393_921n);
  w.u64(238, 24_539_245_882_867n); w.u64(246, 5_736_596_375_055n); w.u64(254, 70_886_254n);
  w.u128(262, o.cumulative); w.i64(278, BigInt(o.lastUpdate)); w.u64(286, o.hourlyDbps ?? 0n);
  w.u64(296, 6n); w.u64(304, 6n); w.u64(312, 0n);
  w.pk(320, "39cWjvHrpHNz2SbXv6ME4NPhqBDBd4KsjUYv5JkHEAJU");
  w.u64(352, 1000n); w.u64(360, 15000n); w.u64(368, 3500n); w.u64(376, 800_000_000n);
  w.pk(384, "4HBbPx9QJdjJ7GUe6bsiJjGybvfpDhQMMPXP1UEa7VT5");
  w.u64(904, 1n); w.f32(912, 1.25); w.u64(924, 100n);
  w.u128(1004, 0n); w.u128(1020, 0n);
  return b;
}

describe("base58", () => {
  it("round-trips an address and rejects junk", () => {
    expect(b58encode(b58decode(OWNER))).toBe(OWNER);
    expect(b58encode(Uint8Array.from([0, 0, 1]))).toBe("112");
    expect(isAddress(OWNER)).toBe(true);
    expect(isAddress("demo")).toBe(false);
    expect(isAddress("0OIl" + OWNER.slice(4))).toBe(false);
  });
});

describe("Jupiter Perpetuals decoder", () => {
  it("decodes a Position at the live offsets", () => {
    const p = decodePosition(positionBuf({ side: 1, price: 69_151_936n, size: 188_845_967_003n, coll: 67_560_982_582n, snapshot: 1_089_021_647n }));
    expect(p.owner).toBe(OWNER);
    expect(p.pool).toBe(JLP_POOL);
    expect(p.custody).toBe(KNOWN_CUSTODIES.SOL);
    expect(p.side).toBe("long");
    expect(usd6(p.price)).toBe(69.151936);
    expect(usd6(p.sizeUsd)).toBe(188845.967003);
    expect(usd6(p.collateralUsd)).toBe(67560.982582);
    expect(p.realisedPnlUsd).toBe(-5_000_000n);
    expect(p.cumulativeInterestSnapshot).toBe(1_089_021_647n);
    expect(p.lockedAmount).toBe(2730884749552n);
    expect(p.openTime).toBe(1796256607);
  });
  it("decodes the scan slice the same way as the full account", () => {
    const b = positionBuf({ side: 2, price: 76_547_312n, size: 190_310_025_908n, coll: 16_975_123_176n, snapshot: 255_824_640n, collateralCustody: KNOWN_CUSTODIES.USDC });
    const s = decodeSlice(b.subarray(104, 209));
    const p = decodePosition(b);
    expect(s.collateralCustody).toBe(KNOWN_CUSTODIES.USDC);
    expect(s.side).toBe(2);
    expect([s.price, s.sizeUsd, s.collateralUsd, s.cumulativeInterestSnapshot, s.lockedAmount]).toEqual([p.price, p.sizeUsd, p.collateralUsd, p.cumulativeInterestSnapshot, p.lockedAmount]);
  });
  it("refuses an account with another discriminator", () => {
    const b = positionBuf({ side: 1, price: 1n, size: 1n, coll: 1n, snapshot: 0n });
    b[0] ^= 0xff;
    expect(() => decodePosition(b)).toThrow(/Position/);
  });
  it("decodes a Custody at the live offsets", () => {
    const c = decodeCustody(custodyBuf({ cumulative: 1_089_116_397n, lastUpdate: 1796299965 }));
    expect(c.mint).toBe("So11111111111111111111111111111111111111112");
    expect(c.decimals).toBe(9);
    expect(c.isStable).toBe(false);
    expect(c.pricing.maxLeverage).toBe(5_000_000n);
    expect(c.pricing.tradeImpactFeeScalar).toBe(3_750_000_000_000_000n);
    expect(c.assets.owned).toBe(4_712_211_244_898_201n);
    expect(c.assets.locked).toBe(464_873_585_393_921n);
    expect(c.assets.guaranteedUsd).toBe(24_539_245_882_867n);
    expect(c.assets.globalShortSizes).toBe(5_736_596_375_055n);
    expect(c.assets.globalShortAveragePrices).toBe(70_886_254n);
    expect(c.fundingRateState.cumulativeInterestRate).toBe(1_089_116_397n);
    expect(c.decreasePositionBps).toBe(6n);
    expect(c.jumpRateState.targetUtilizationRate).toBe(800_000_000n);
    expect(c.dovesAgOracle).toBe("4HBbPx9QJdjJ7GUe6bsiJjGybvfpDhQMMPXP1UEa7VT5");
    expect(c.priceImpact.exponent).toBeCloseTo(1.25);
    expect(c.priceImpact.maxFeeBps).toBe(100n);
  });
  it("decodes the Pool and both Doves feed layouts", () => {
    const b = Buffer.alloc(400);
    Buffer.from(DISC.pool, "hex").copy(b, 0);
    const w = W(b);
    w.u32(8, 4); b.write("Pool", 12);
    w.u32(16, 2); w.pk(20, KNOWN_CUSTODIES.SOL); w.pk(52, KNOWN_CUSTODIES.USDC);
    w.u128(84, 612_103_590_408_564n);
    expect(decodePool(b)).toEqual({ name: "Pool", custodies: [KNOWN_CUSTODIES.SOL, KNOWN_CUSTODIES.USDC], aumUsd: 612_103_590_408_564n });

    const ag = Buffer.alloc(200);
    Buffer.from(DISC.agPriceFeed, "hex").copy(ag, 0);
    W(ag).u64(168, 6_259_984_000n); ag.writeInt8(-8, 176); W(ag).i64(177, 1796300006n);
    expect(decodePriceFeed(ag)).toMatchObject({ usd: 62.59984, expo: -8, timestamp: 1796300006, kind: "ag" });
    const pl = Buffer.alloc(100);
    Buffer.from(DISC.priceFeed, "hex").copy(pl, 0);
    W(pl).u64(73, 99_967_793n); pl.writeInt8(-8, 81); W(pl).i64(82, 1780621855n);
    expect(decodePriceFeed(pl)).toMatchObject({ usd: 0.99967793, kind: "plain" });
  });
});

describe("liquidation price", () => {
  const custody = (cum = 1_000_000_000n, last = 1_800_000_000) => decodeCustody(custodyBuf({ cumulative: cum, lastUpdate: last }));
  const pos = (side: "long" | "short", coll: bigint, snapshot = 1_000_000_000n): Position => ({
    owner: OWNER, pool: JLP_POOL, custody: KNOWN_CUSTODIES.SOL, collateralCustody: KNOWN_CUSTODIES.SOL, openTime: 0, updateTime: 0, side,
    price: 100_000_000n, sizeUsd: 10_000_000_000n, collateralUsd: coll, realisedPnlUsd: 0n, cumulativeInterestSnapshot: snapshot, lockedAmount: 0n,
  });

  it("follows the program's rule on a worked example", () => {
    // $10,000 at $100 with $1,000 collateral, 500x max leverage, 6 bps close fee + 1 bps price impact, no borrow fee:
    // maxLoss = 10,000 / 500 + 7 = $27, priceDiff = (1,000 - 27) x 100 / 10,000 = $9.73
    const c = custody();
    const long = liquidationOf(pos("long", 1_000_000_000n), c, c, 1_800_000_000);
    expect(long.priceImpactFeeBps).toBe(1n);
    expect(long.closeFeeUsd).toBe(7_000_000n);
    expect(long.borrowFeeUsd).toBe(0n);
    expect(long.maxLossUsd).toBe(27_000_000n);
    expect(long.liquidationPrice).toBe(90_270_000n);
    expect(long.maxLeverage).toBe(500);
    expect(liquidationOf(pos("short", 1_000_000_000n), c, c, 1_800_000_000).liquidationPrice).toBe(109_730_000n);
  });

  it("puts the liquidation price beyond entry when fees already exceed the collateral", () => {
    const c = custody();
    // collateral $10 < maxLoss $27: diff = 17 x 100 / 10,000 = $0.17, on the wrong side of entry
    expect(liquidationOf(pos("long", 10_000_000n), c, c, 1_800_000_000).liquidationPrice).toBe(100_170_000n);
    expect(liquidationOf(pos("short", 10_000_000n), c, c, 1_800_000_000).liquidationPrice).toBe(99_830_000n);
  });

  it("charges the borrow fee from the cumulative interest, which moves the liquidation price toward the mark", () => {
    const c = custody(1_000_100_000n); // 100,000 / 1e9 = 0.01% of size since the snapshot: $1
    const l = liquidationOf(pos("long", 1_000_000_000n), c, c, 1_800_000_000);
    expect(l.borrowFeeUsd).toBe(1_000_000n);
    expect(l.liquidationPrice).toBe(90_280_000n);
  });

  it("matches Jupiter's own figure on a live SOL long (Dec 3 2026, perps-api.jup.ag liquidationPrice 44.61)", () => {
    const c = decodeCustody(custodyBuf({ cumulative: 1_089_021_647n + 95_846n, lastUpdate: 1796300200 }));
    const p = decodePosition(positionBuf({ side: 1, price: 69_151_936n, size: 188_845_967_003n, coll: 67_560_982_582n, snapshot: 1_089_021_647n }));
    const l = liquidationOf(p, c, c, 1796300200);
    expect(usd6(l.borrowFeeUsd)).toBeCloseTo(18.1, 1); // Jupiter: borrowFeesUsd 18.10
    expect(Math.round(usd6(l.liquidationPrice) * 100) / 100).toBe(44.61);
  });

  it("accrues interest on the jump-rate curve between updates", () => {
    // owned 1000, locked 500: utilisation 50% under the 80% target -> yearly = ceil(2500 x 0.5 / 0.8) + 1000 = 2563 bps
    const c: Custody = decodeCustody(custodyBuf({ cumulative: 0n, lastUpdate: 0, owned: 1000n, locked: 500n }));
    expect(hourlyBorrowRate(c)).toBe((2563n * 1_000_000_000n) / 10_000n / 8760n);
    expect(cumulativeInterestNow(c, 3600)).toBe(hourlyBorrowRate(c));
    expect(cumulativeInterestNow(c, 0)).toBe(0n);
  });
});

describe("liquidation bands", () => {
  it("bands longs below and shorts above the mark, and skips positions already past their price", () => {
    const b = bandLiquidations([
      { side: "long", liq: 95.5, sizeUsd: 100 }, // 4.5% below
      { side: "long", liq: 101, sizeUsd: 50 }, // past
      { side: "short", liq: 101.5, sizeUsd: 30 }, // 1.5% above
    ], 100);
    expect(b.down[4]).toBe(100);
    expect(b.up[1]).toBe(30);
    expect(b.within.down["5"]).toBe(100);
    expect(b.within.down["2"]).toBe(0);
    expect(b.within.up["2"]).toBe(30);
  });
});
