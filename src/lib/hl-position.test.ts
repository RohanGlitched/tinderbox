import { describe, expect, it } from "vitest";
import { HL_EVM_RE, hlMarketFor, hlSymbolOf, viewHlState, walletKind, type HlClearinghouse } from "./hl-position";
import { SCENARIOS } from "./model/params";
import type { MarketFile } from "./types";
import { usersOfTrades } from "../../worker/example-hl";
import { rankHlCandidates, summarisePositions } from "./example-wallet";

// recorded from Hyperliquid's clearinghouseState (an isolated kBONK long and a cross SOL short with no liquidation price; amounts trimmed)
const SAMPLE: HlClearinghouse = {
  marginSummary: { accountValue: "5.198394", totalNtlPos: "15.525575", totalMarginUsed: "5.198394" },
  assetPositions: [
    { type: "oneWay", position: { coin: "kBONK", szi: "7475.0", leverage: { type: "isolated", value: 3 }, entryPx: "0.002074", positionValue: "15.525575", unrealizedPnl: "0.022425", liquidationPx: "0.0014542765", marginUsed: "5.198394", maxLeverage: 10 } },
    { type: "oneWay", position: { coin: "ETH", szi: "0.8996", leverage: { type: "cross", value: 20 }, entryPx: "1569.61", positionValue: "1415.61056", unrealizedPnl: "3.58512", liquidationPx: null, marginUsed: "70.780528", maxLeverage: 50 } },
    { type: "oneWay", position: { coin: "SOL", szi: "-0.0", leverage: { type: "cross", value: 5 }, entryPx: "100", positionValue: "0.0", unrealizedPnl: "0.0", liquidationPx: null, marginUsed: "0.0" } },
  ],
  time: 1796307353757,
};

const bonk = {
  coin: "bonk", symbol: "BONK", mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", at: 1, version: "v1.5",
  hl: { coin: "kBONK", maxLev: 10 },
  params: { central: SCENARIOS.central },
  underlying: { oi: 5e6 },
  inputs: { coin: "bonk", symbol: "BONK", price: 0.000002, oi: 5e6, venues: [], entry: [], cex: { up: 1e6, down: 1e6 }, dex: { up: [[0, 0]], down: [[0, 0]] } },
  slat: { up: { central: { cls: "low", k: 0.3, q: 59e6, levOi: 5e8, moveQ: 0.05, spark: 177e6 } }, down: { central: { cls: "low", k: 0.3, q: 59e6, levOi: 5e8, moveQ: 0.05, spark: 177e6 } }, cannotRate: false, flags: [] },
} as unknown as MarketFile;

describe("Hyperliquid address detection", () => {
  it("tells a 0x address from a Solana wallet", () => {
    expect(walletKind("0x9d2bbf68edb31202c2584454b7013810d0c39925")).toBe("hyperliquid");
    expect(walletKind("So11111111111111111111111111111111111111112")).toBe("solana");
    expect(walletKind("0x123")).toBe("invalid");
    expect(walletKind("hello")).toBe("invalid");
    expect(HL_EVM_RE.test("0x" + "g".repeat(40))).toBe(false);
  });
  it("maps k-prefixed coins to the token with a 1000 multiplier", () => {
    expect(hlSymbolOf("kBONK")).toEqual({ symbol: "BONK", mult: 1000 });
    expect(hlSymbolOf("kPEPE")).toEqual({ symbol: "PEPE", mult: 1000 });
    expect(hlSymbolOf("SOL")).toEqual({ symbol: "SOL", mult: 1 });
    expect(hlSymbolOf("kS")).toEqual({ symbol: "kS", mult: 1 });
  });
  it("matches a market only when it lists the same Hyperliquid coin", () => {
    expect(hlMarketFor("kBONK", bonk).market).toBe(bonk);
    expect(hlMarketFor("kBONK", null).market).toBeNull();
    expect(hlMarketFor("BONK", bonk).reason).toMatch(/not the market Tinderbox rates/);
    expect(hlMarketFor("kBONK", { ...bonk, hl: null } as unknown as MarketFile).reason).toMatch(/no Hyperliquid listing/);
  });
});

describe("viewHlState on a recorded clearinghouseState", () => {
  const r = viewHlState("0x9d2bbf68edb31202c2584454b7013810d0c39925", SAMPLE, new Map([["bonk", bonk]]), 1);
  it("returns the open positions only, largest first, tagged with the venue and chain", () => {
    expect(r.chain).toBe("hyperliquid");
    expect(r.positions.map((p) => p.market)).toEqual(["ETH", "BONK"]); // the zero-size SOL row is dropped
    expect(r.positions.every((p) => p.venue === "hyperliquid")).toBe(true);
    expect(r.accountValueUsd).toBeCloseTo(5.198394, 6);
  });
  it("scales a kBONK position to the per-token price and measures the move to its liquidation price", () => {
    const p = r.positions.find((x) => x.market === "BONK")!;
    expect(p.side).toBe("long");
    expect(p.direction).toBe("down");
    expect(p.entryPrice).toBeCloseTo(0.000002074, 12);
    expect(p.liquidationPrice).toBeCloseTo(0.0000014542765, 12);
    expect(p.markPrice).toBeCloseTo(15.525575 / 7475 / 1000, 12);
    expect(p.move).toBeCloseTo(1 - 0.0014542765 / (15.525575 / 7475), 5);
    expect(p.hl.unitMultiplier).toBe(1000);
    expect(p.leverage).toBe(3);
    expect(p.collateralUsd).toBeCloseTo(5.2, 1);
    expect(p.tinderbox.rated).toBe(true);
    if (p.tinderbox.rated) {
      expect(p.tinderbox.spotToReach.basis).toMatch(/measured|extrapolated|beyond/);
      expect(p.tinderbox.symbol).toBe("BONK");
    }
    expect(p.sentence).toMatch(/BONK long on Hyperliquid liquidates at/);
    expect(p.sentence).toMatch(/of spot selling|measured curve/);
  });
  it("says so when the coin is not a Tinderbox market, and when Hyperliquid gives no liquidation price", () => {
    const e = r.positions.find((x) => x.market === "ETH")!;
    expect(e.tinderbox.rated).toBe(false);
    if (!e.tinderbox.rated) expect(e.tinderbox.reason).toMatch(/not rated by Tinderbox/);
    expect(e.liquidationPrice).toBeNull();
    expect(e.move).toBeNull();
    expect(e.sentence).toMatch(/no liquidation price/);
    const b = viewHlState("0x" + "1".repeat(40), { ...SAMPLE, assetPositions: [{ ...SAMPLE.assetPositions[0], position: { ...SAMPLE.assetPositions[0].position, coin: "kBONK", liquidationPx: null } }] }, new Map([["bonk", bonk]]), 1).positions[0];
    expect(b.tinderbox.rated).toBe(true);
    if (b.tinderbox.rated) expect(b.tinderbox.spotToReach.usd).toBeNull();
  });
  it("summarises for the example file", () => {
    const s = summarisePositions(r.positions);
    expect(s[1]).toMatchObject({ market: "BONK", side: "long", rated: true });
    expect(s[0].liquidationPrice).toBe(0);
  });
});

describe("example picking helpers", () => {
  it("reads users out of recentTrades, lowercased and de-duplicated", () => {
    const a = "0x9D2BBF68EDB31202C2584454B7013810D0C39925";
    expect(usersOfTrades([{ users: [a, "0x010461c14e146ac35fe42271bdc1134ee31c703a"] }, { users: [a.toLowerCase(), "bad"] }])).toEqual([a.toLowerCase(), "0x010461c14e146ac35fe42271bdc1134ee31c703a"]);
  });
  it("prefers a modest rated position over a whale or dust", () => {
    const rows = [{ address: "w", sizeUsd: 9e6, ratedSizeUsd: 9e6 }, { address: "m", sizeUsd: 5e3, ratedSizeUsd: 5e3 }, { address: "d", sizeUsd: 15, ratedSizeUsd: 15 }, { address: "n", sizeUsd: 1e4, ratedSizeUsd: 0 }];
    expect(rankHlCandidates(rows).map((r) => r.address)).toEqual(["m", "d", "w"]);
  });
});
