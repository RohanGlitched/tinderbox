import { describe, expect, it } from "vitest";
import { decodePerpMarket, driftOiUsd, marketAddress, symbolOf } from "./drift";

function fake(opts: { name: string; idx: number; long: number; short: number; amm: number; lp: number }) {
  const b = Buffer.alloc(1216);
  const w = (o: number, v: number) => { const x = BigInt(Math.round(v * 1e9)); const m = (1n << 128n); const u = x < 0n ? m + x : x; b.writeBigUInt64LE(u & ((1n << 64n) - 1n), o); b.writeBigUInt64LE(u >> 64n, o + 8); };
  w(304, opts.long); w(320, opts.short); w(336, opts.amm); w(352, opts.lp);
  b.write(opts.name, 1000, "utf8"); b.writeUInt32LE(500, 1136); b.writeUInt16LE(opts.idx, 1160); b[1162] = 1; b[1163] = 0;
  return b;
}
describe("drift decode", () => {
  it("decodes and verifies the accounting identity", () => {
    const m = decodePerpMarket(fake({ name: "SOL-PERP", idx: 0, long: 375120.9, short: -396209.7, amm: -21088.8, lp: 0 }), 0)!;
    expect(m.symbol).toBe("SOL");
    expect(m.verified).toBe(true);
    expect(m.maxLev).toBe(20);
    expect(driftOiUsd(m, 66.8)).toBeCloseTo(((375120.9 + 396209.7) / 2) * 66.8, 0);
  });
  it("marks a broken identity or a wrong index unverified", () => {
    expect(decodePerpMarket(fake({ name: "SOL-PERP", idx: 0, long: 100, short: -90, amm: 50, lp: 0 }), 0)!.verified).toBe(false);
    expect(decodePerpMarket(fake({ name: "SOL-PERP", idx: 3, long: 100, short: -90, amm: -10, lp: 0 }), 0)!.verified).toBe(false);
  });
  it("maps names and PDAs", () => {
    expect(symbolOf("1MBONK-PERP")).toEqual({ symbol: "BONK", mult: 1e6 });
    expect(symbolOf("TRUMP-WIN-2024-BET")).toBeNull();
    expect(marketAddress(0)).toMatch(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
  });
});
