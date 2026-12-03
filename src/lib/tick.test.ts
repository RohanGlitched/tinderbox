import { describe, expect, it } from "vitest";
import { hlMid, mergeTicks, selectMarkets } from "./tick";

const M = [
  { coin: "solana", symbol: "SOL", mint: "mSOL" },
  { coin: "bonk", symbol: "BONK", mint: "mBONK" },
  { coin: "fight", symbol: "FIGHT", mint: "mFIGHT" },
  { coin: "ghost", symbol: "GHOST", mint: "mGHOST" },
];
describe("mergeTicks", () => {
  const now = 1_000_000;
  it("prefers Jupiter, then Hyperliquid (k-prefix scaled), then the stored price, and labels age", () => {
    const { prices, missing } = mergeTicks(M, {
      jupiter: { at: now - 5000, usd: { mSOL: 63.5 } },
      hyperliquid: { at: now - 2000, mids: { SOL: "63.8", kBONK: "0.002031" } },
      stored: { fight: { price: 0.01, at: now - 600_000 } },
    }, now);
    expect(prices.map((p) => [p.symbol, p.source, p.price, p.ageSec])).toEqual([
      ["SOL", "jupiter", 63.5, 5], ["BONK", "hyperliquid", prices[1].price, 2], ["FIGHT", "stored", 0.01, 600],
    ]);
    expect(prices[1].price).toBeCloseTo(0.000002031, 12);
    expect(missing).toEqual(["GHOST"]);
  });
  it("falls through when a source is down", () => {
    const { prices } = mergeTicks(M.slice(0, 1), { jupiter: null, hyperliquid: null, stored: { solana: { price: 60, at: now } } }, now);
    expect(prices[0].source).toBe("stored");
  });
  it("hlMid ignores zero and absent mids", () => {
    expect(hlMid("X", { X: "0" })).toBeNull();
    expect(hlMid("X", {})).toBeNull();
  });
});
describe("selectMarkets", () => {
  it("matches symbols and ids, reports unknown, caps at 8, empty means all", () => {
    expect(selectMarkets(M, "sol,Fight,nope").markets.map((m) => m.symbol)).toEqual(["SOL", "FIGHT"]);
    expect(selectMarkets(M, "sol,Fight,nope").unknown).toEqual(["nope"]);
    expect(selectMarkets(M, null).markets).toHaveLength(4);
    expect(selectMarkets(M, "a,b,c,d,e,f,g,h,i").tooMany).toBe(true);
  });
});
