import { describe, expect, it } from "vitest";
import { cleanDepth, type DepthRow } from "./depth";

const row = (id: string, up: number, down: number, volumeUsd: number, extra: Partial<DepthRow> = {}): DepthRow => ({ id, up, down, volumeUsd, trust: 9, ...extra });

describe("twin books (v1.6)", () => {
  it("does not fold two exchanges that each run their own engine, even when Coingecko reports the same depth (R4: Coinbase and Bybit on FIGHT)", () => {
    const out = cleanDepth([row("bybit_spot", 16606, 13540, 7_041_499), row("gdax", 16635, 13513, 6_348_958)]);
    expect(out.rows.every((r) => !r.dedup)).toBe(true);
    expect(out.duplicates).toBe(0);
  });
  it("still folds two small white-label clones that show the same depth", () => {
    const out = cleanDepth([row("weex", 9_000, 9_100, 70_000), row("bitunix", 9_050, 9_120, 60_000)]);
    expect(out.duplicates).toBe(1);
  });
  it("still folds identical volume and depth on two real exchanges (a repeated listing)", () => {
    const out = cleanDepth([row("kucoin", 5_000, 4_000, 123_400), row("gate", 5_100, 4_900, 123_450)]);
    expect(out.duplicates).toBe(1);
  });
});

describe("own book check (v1.6)", () => {
  it("replaces Coingecko's figure with the exchange's own book when the read book reached +-2%", () => {
    const out = cleanDepth([row("gate", 4121, 332, 48_262, { own: { up: 282, down: 114, reachedUp: true, reachedDown: true, at: 1 } })]);
    const r = out.rows[0];
    expect(r.up).toBe(282);
    expect(r.down).toBe(114);
    expect(r.cgUp).toBe(4121);
    expect(r.checked).toBe("own book");
  });
  it("treats a short read book as a lower bound: the larger of the two stands", () => {
    const out = cleanDepth([row("kucoin", 3000, 3000, 50_000, { own: { up: 5000, down: 1000, reachedUp: false, reachedDown: false, at: 1 } })]);
    const r = out.rows[0];
    expect(r.up).toBe(5000);
    expect(r.down).toBe(3000);
    expect(r.checked).toBe("own book (lower bound)");
  });
});
