import { describe, expect, it } from "vitest";
import { cannotRate, gateMarket } from "./gate";
import { depthSet } from "../../worker/pipeline";
import type { StoredInputs } from "./build";

const NOW = Date.UTC(2026, 11, 3, 12);
const worst = (f2: number, over = false) => ({ firebreak2: f2, solanaOnlyOverride: over }) as never;
const inputs = (o: Partial<{ oi: number; usable: number; listed: number; binanceSpot: boolean; price: number }> = {}) =>
  ({
    underlying: { oi: o.oi ?? 10e6, price: o.price ?? 1, at: NOW },
    venues: [{ id: "binance_futures", oi: 1e6, symbols: ["XUSDT"] }],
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
  it("blocks when 90% or more of the OI cannot be traced, warns above 50%", () => {
    expect(cannotRate(gateMarket(inputs(), null, worst(1e6), NOW, 0.94))).toBe(true);
    const w = gateMarket(inputs(), null, worst(1e6), NOW, 0.6);
    expect(codes(w)).toContain("oi_mostly_unscanned");
    expect(cannotRate(w)).toBe(false);
  });
  it("blocks a Jupiter price far from Coingecko's", () => {
    const c = { at: NOW, errors: [], buy: [{ usd: 100, out: 100e6 / 2 }] } as never; // Jupiter price 2.0 vs 1.0
    expect(cannotRate(gateMarket(inputs(), c, worst(1e6), NOW, 0))).toBe(true);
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
    expect(r.up).toBe(150);
    expect(r.down).toBe(260);
    expect(r.oracleUp).toBe(100);
    expect(r.usable).toBe(2);
    expect(r.binanceSpot).toBe(false);
  });
});
