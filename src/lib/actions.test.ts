import { describe, expect, it } from "vitest";


import { ACTION_HEADERS, blockchainId, TEST_USDC_DEVNET, usdcMint } from "./solana-actions";
import { describe as describeRow, memoText, pickPosition, plainPrice, dialTo } from "./liquidation-action";
import type { PositionRow } from "./position";
import { GET as liqGET, POST as liqPOST, OPTIONS as liqOPTIONS } from "../app/api/actions/liquidation/route";
import { POST as nextPOST } from "../app/api/actions/liquidation/next/route";
import { GET as faucetGET, POST as faucetPOST } from "../app/api/actions/faucet/route";
import { GET as rulesGET } from "../app/actions.json/route";

const row = (o: Partial<PositionRow> = {}): PositionRow => ({
  venue: "jupiter-perps", address: "x", market: "SOL", side: "long", collateralToken: "USDC", sizeUsd: 1000, collateralUsd: 209, leverage: 4.78,
  entryPrice: 80, markPrice: 68.8, markSource: "pyth", markAt: 0, liquidationPrice: 60.23, move: 0.1245, direction: "down", pastLiquidation: false, pnlUsd: -10,
  fees: { closeFeeUsd: 1, borrowFeeUsd: 1, closeFeeBps: 6, priceImpactFeeBps: 0 }, maxLeverage: 100, maintenanceUsd: 10, maxLossUsd: 200, openedAt: 0, updatedAt: 0,
  tinderbox: { rated: true, coin: "solana", symbol: "SOL", side: "down", scenario: "central", class: "high", classLabel: "High", k: 3, spark: 1e6, q: 1e7, moveQ: 0.05, ratedAt: 0, version: "t", referencePrice: 68.8,
    spotToReach: { usd: 4_200_000, basis: "measured", measuredTo: 0.02, measuredUsd: 1e6, text: "" }, fuelBefore: 0, sparkFirst: false, sentence: "" },
  sentence: "", ...o,
});
const post = (url: string, body: unknown) => new Request(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("Solana Actions spec shape", () => {
  it("uses the devnet CAIP-2 chain id and the CORS headers the spec requires", () => {
    expect(blockchainId("devnet")).toBe("solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1");
    expect(ACTION_HEADERS["Access-Control-Allow-Origin"]).toBe("*");
    expect(ACTION_HEADERS["Access-Control-Allow-Headers"]).toMatch(/X-Action-Version/);
    expect(ACTION_HEADERS["Access-Control-Allow-Headers"]).toMatch(/X-Blockchain-Ids/);
    expect(ACTION_HEADERS["X-Action-Version"]).toBeTruthy();
  });
  it("devnet payments use the test mint the faucet hands out", () => {
    delete process.env.USDC_MINT_DEVNET;
    expect(usdcMint("devnet").toBase58()).toBe(TEST_USDC_DEVNET);
  });
  it("actions.json maps the site paths to Action paths, with CORS and the chain id", async () => {
    const r = await rulesGET();
    const j = await r.json();
    const map = Object.fromEntries(j.rules.map((x: { pathPattern: string; apiPath: string }) => [x.pathPattern, x.apiPath]));
    expect(map["/faucet"]).toBe("/api/actions/faucet");
    expect(map["/position"]).toBe("/api/actions/liquidation");
    expect(map["/api/actions/**"]).toBe("/api/actions/**");
    expect(r.headers.get("access-control-allow-origin")).toBe("*");
    expect(r.headers.get("x-blockchain-ids")).toBe(blockchainId("devnet"));
  });
  it("OPTIONS answers preflight with CORS", async () => {
    const r = await liqOPTIONS();
    expect(r.status).toBe(200);
    expect(r.headers.get("access-control-allow-methods")).toMatch(/POST/);
  });
});

describe("Check my liquidation: GET and POST shapes", () => {
  it("GET is an action card with a transaction link, a wallet parameter and the right headers", async () => {
    const r = await liqGET(new Request("https://t.test/api/actions/liquidation"));
    expect(r.headers.get("x-action-version")).toBeTruthy();
    expect(r.headers.get("x-blockchain-ids")).toBe(blockchainId("devnet"));
    const j = await r.json();
    expect(j.type).toBe("action");
    expect(j.title).toBe("Check my liquidation");
    for (const k of ["icon", "description", "label"]) expect(typeof j[k]).toBe("string");
    const tx = j.links.actions.filter((a: { type: string }) => a.type === "transaction");
    expect(tx.length).toBeGreaterThanOrEqual(2);
    expect(tx.find((a: { parameters?: { name: string }[] }) => a.parameters?.[0]?.name === "wallet").href).toContain("{wallet}");
  });
  it("POST without an account is a 400 with a message", async () => {
    const r = await liqPOST(post("https://t.test/api/actions/liquidation", {}));
    expect(r.status).toBe(400);
    expect((await r.json()).message).toMatch(/account/);
  });
  it("POST with a bad wallet parameter is a 400", async () => {
    const r = await liqPOST(post("https://t.test/api/actions/liquidation?wallet=nope", { account: "11111111111111111111111111111111" }));
    expect(r.status).toBe(400);
  });
  it("the next step rejects a missing signature", async () => {
    const r = await nextPOST(post("https://t.test/api/actions/liquidation/next?coin=solana", { account: "11111111111111111111111111111111" }));
    expect(r.status).toBe(400);
  });
});

describe("liquidation text", () => {
  it("memo reads: watch my liquidation: <market> <side> liq <price>", () => {
    expect(memoText(row())).toBe("watch my liquidation: SOL long liq 60.23");
    expect(plainPrice(0.000012345678)).toBe("0.0000123457");
  });
  it("picks the position closest to liquidation", () => {
    const a = row({ market: "A", move: 0.3 }), b = row({ market: "B", move: 0.05 }), c = row({ market: "C", move: 0.01, pastLiquidation: true });
    expect(pickPosition([a, b, c])?.market).toBe("B");
    expect(pickPosition([])).toBeNull();
  });
  it("the message names leverage, liquidation price and the spot needed", () => {
    const s = describeRow(row(), 2);
    expect(s).toContain("SOL long at 4.78×");
    expect(s).toContain("liquidates at $60.23");
    expect(s).toContain("Measured: about $4.2M of spot selling moves the price that far");
    expect(s).toContain("+1 more open position");
  });
  it("says when a market is not rated, and when the price is already past", () => {
    expect(describeRow(row({ tinderbox: { rated: false, reason: "ETH is not rated by Tinderbox" } }))).toContain("not rated");
    expect(describeRow(row({ pastLiquidation: true }))).toContain("already past it");
  });
  it("builds a dial.to link on the devnet cluster", () => {
    const u = dialTo("https://x.test/api/actions/faucet");
    expect(u).toContain("cluster=devnet");
    expect(decodeURIComponent(u)).toContain("solana-action:https://x.test/api/actions/faucet");
  });
});

describe("faucet Action", () => {
  it("GET is an action card with a transaction link", async () => {
    const r = await faucetGET(new Request("https://t.test/api/actions/faucet"));
    expect(r.headers.get("x-blockchain-ids")).toBe(blockchainId("devnet"));
    const j = await r.json();
    expect(j.type).toBe("action");
    expect(j.links.actions[0].type).toBe("transaction");
    expect(j.description).toMatch(/no value/i);
  });
  it("POST refuses cleanly when the faucet key is not configured", async () => {
    delete process.env.FAUCET_SECRET_KEY;
    const r = await faucetPOST(post("https://t.test/api/actions/faucet", { account: "11111111111111111111111111111111" }));
    expect(r.status).toBe(503);
    expect((await r.json()).message).toMatch(/not configured/);
  });
});
