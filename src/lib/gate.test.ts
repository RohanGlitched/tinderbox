import { describe, expect, it } from "vitest";
import { cannotRate, gateMarket } from "./gate";
import { depthSet } from "../../worker/pipeline";
import type { StoredInputs } from "./build";

const NOW = Date.UTC(2026, 11, 3, 12);
const worst = (f2: number, over = false) => ({ firebreak2: f2, solanaOnlyOverride: over }) as never;
const inputs = (o: Partial<{ oi: number; usable: number; listed: number; binanceSpot: boolean; price: number }> = {}) =>
  ({
    underlying: { oi: o.oi ?? 10e6, price: o.price ?? 1, at: NOW },
    venues: [{ id: "binance_futures", oi: o.oi ?? 10e6, symbols: ["XUSDT"] }],
    perp: { books: [{}] }, ls: { topPositionsLong: { binance: 0.5 } },
    venuesAt: NOW, poolsAt: NOW, chartAt: NOW,
    depth: { venues: Array.from({ length: o.usable ?? 5 }, (_, i) => ({ id: `v${i}`, name: `V${i}` })), up: 0, down: 0, at: NOW, usable: o.usable ?? 5, listed: o.listed ?? o.usable ?? 5, binanceSpot: o.binanceSpot },
    mintInfo: { decimals: 6 },
  }) as unknown as StoredInputs;
const codes = (f: { code: string }[]) => f.map((x) => x.code);

describe("sanity gate", () => {
  it("passes a market with healthy inputs", () => {
    expect(gateMarket(inputs(), null, worst(1e6), NOW, 0.1)).toEqual([]);
  });
  it("blocks when there is no spot listing and no Jupiter ladder", () => {
    const f = gateMarket(inputs({ usable: 0, listed: 0 }), null, worst(1e6), NOW, 0);
    expect(codes(f)).toContain("no_spot_listing");
    expect(cannotRate(f)).toBe(true);
  });
  it("warns on few venues, blocks on implausible depth against OI", () => {
    expect(codes(gateMarket(inputs({ usable: 2 }), null, worst(1e6), NOW, 0))).toContain("few_spot_venues");
    const f = gateMarket(inputs(), null, worst(100), NOW, 0);
    expect(codes(f)).toContain("depth_implausible");
    expect(cannotRate(f)).toBe(true);
    const w = gateMarket(inputs(), null, worst(2000), NOW, 0);
    expect(codes(w)).toContain("depth_thin_vs_oi");
    expect(cannotRate(w)).toBe(false);
  });
  it("does not block on an untraced share (the rating uses traced OI), warns above 50%", () => {
    const hi = gateMarket(inputs(), null, worst(1e6), NOW, 0.94);
    expect(codes(hi)).toContain("oi_mostly_unscanned");
    expect(cannotRate(hi)).toBe(false);
    const w = gateMarket(inputs(), null, worst(1e6), NOW, 0.6);
    expect(codes(w)).toContain("oi_mostly_unscanned");
    expect(cannotRate(w)).toBe(false);
  });
  it("blocks a Jupiter price far from Coingecko's", () => {
    const c = { at: NOW, errors: [], buy: [{ usd: 100, out: 100e6 / 2 }], jupPrice: 2, refPrice: 1 } as never; // Jupiter price 2.0 vs 1.0 at the same time
    expect(cannotRate(gateMarket(inputs(), c, worst(1e6), NOW, 0))).toBe(true);
  });
  it("does not compare an old ladder with today's live price (v1.3: the price moved, the ladder did not)", () => {
    const old = { at: NOW - 2 * 3600_000, errors: [], buy: [{ usd: 100, out: 100e6 / 1.1 }] } as never; // no stamp, 2 h old
    expect(codes(gateMarket(inputs(), old, worst(1e6), NOW, 0))).not.toContain("price_gap");
    const stamped = { at: NOW - 2 * 3600_000, errors: [], buy: [{ usd: 100, out: 100e6 }], jupPrice: 1.07, refPrice: 1 } as never;
    expect(codes(gateMarket(inputs(), stamped, worst(1e6), NOW, 0))).toContain("price_gap");
  });
  it("blocks an input far past its age limit, warns just past it", () => {
    const s = inputs();
    s.depth.at = NOW - 40 * 86_400_000;
    const f = gateMarket(s, null, worst(1e6), NOW, 0);
    expect(codes(f)).toContain("stale_input");
    expect(cannotRate(f)).toBe(true);
  });
  it("notes a Binance perp with no Binance spot book", () => {
    expect(codes(gateMarket(inputs({ binanceSpot: false }), null, worst(1e6), NOW, 0))).toContain("perp_only_on_binance");
  });
});

describe("depthSet", () => {
  const t = (id: string, target: string, up: number | null, down: number | null, extra: object = {}) =>
    ({ base: "X", target, coin_id: "x", market: { identifier: id, name: id }, converted_volume: { usd: 50_000 }, cost_to_move_up_usd: up, cost_to_move_down_usd: down, is_anomaly: false, is_stale: false, ...extra }) as never;
  it("sums usable USD-stable books, drops anomalies, thin volume and non-stable quotes, and splits the oracle set", () => {
    const r = depthSet([t("a", "USDT", 100, 200), t("b", "USDC", 50, 60), t("c", "USDT", 9, 9, { is_anomaly: true }), t("d", "USDT", 9, 9, { converted_volume: { usd: 10 } }), t("e", "BTC", 9, 9), t("a", "USDT", 7, 7)], "x", "X", ["a"]);
    expect(r.rawUp).toBe(150);
    expect(r.rawDown).toBe(260);
    expect(r.oracleUp).toBe(100);
    expect(r.usable).toBe(2);
    expect(r.binanceSpot).toBe(false);
  });
  it("counts white-label copies once and weights by exchange trust (v1.3)", () => {
    const trust = new Map([["a", 10], ["b", 3], ["h1", 3], ["h2", 4]]);
    const r = depthSet([t("a", "USDT", 100, 100), t("b", "USDT", 100, 100, { converted_volume: { usd: 9_000 } }), t("h1", "USDT", 3800, 3400, { converted_volume: { usd: 15_422_000 } }), t("h2", "USDT", 3797, 3454, { converted_volume: { usd: 15_422_000 } })], "x", "X", [], trust);
    expect(r.duplicates).toBe(1);
    expect(r.usable).toBe(3);
    expect(r.rawUp).toBe(100 + 100 + 3800 + 3797);
    expect(r.up).toBeCloseTo(100 * 1 + 100 * 0.1 + 3800 * 0.1 + 0, 5); // a full, b 0.1, h1 0.1, h2 dropped as a copy
    expect(r.liquidUp).toBe(100);
  });
});
