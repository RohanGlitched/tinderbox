// Live example address for /api/v1/position on Hyperliquid: an address with an open perp position in a coin Tinderbox rates, TODAY (read-only).
// Each run: keep the stored address while it still holds a rated position, otherwise sample addresses that traded a rated coin
// in the last minutes (Hyperliquid recentTrades `users`), read each one's clearinghouseState, and rotate to the largest modest account.
// Stores `hyperliquid/example-wallet.json`. Called from worker/jupperps.ts next to the Jupiter example (every 2 h);
// `STORE=gcs GCS_BUCKET=... npx tsx worker/example-hl.ts` runs it alone.
import { log } from "./env";
import { getStore } from "../src/lib/store";
import { getBoard, getMarket } from "../src/lib/data";
import { HL_EVM_RE, HL_INFO, fetchClearinghouse, hlSymbolOf, viewHlState, type HlPositionResponse } from "../src/lib/hl-position";
import { EXAMPLE_HL_KEY, rankHlCandidates, summarisePositions, type ExampleWallet, type HlCandidate } from "../src/lib/example-wallet";
import type { MarketFile } from "../src/lib/types";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const MAX_COINS = 8;
const MAX_CHECKS = 40;

export const ratedSizeOf = (r: HlPositionResponse) => r.positions.filter((p) => p.tinderbox.rated && p.liquidationPrice != null && !p.pastLiquidation).reduce((a, p) => a + p.sizeUsd, 0);

/** Pure: addresses out of a recentTrades reply (both sides of every trade), lowercased and de-duplicated, in first-seen order. */
export function usersOfTrades(trades: { users?: string[] }[]): string[] {
  const seen = new Set<string>();
  for (const t of trades) for (const u of t.users ?? []) if (HL_EVM_RE.test(u)) seen.add(u.toLowerCase());
  return [...seen];
}

async function markets(): Promise<Map<string, MarketFile | null>> {
  const board = await getBoard();
  const out = new Map<string, MarketFile | null>();
  for (const s of board?.slats ?? []) {
    if (s.cannotRate) continue;
    const m = await getMarket(s.coin);
    if (m?.hl?.coin) out.set(s.symbol.toLowerCase(), m);
  }
  return out;
}

async function view(address: string, mk: Map<string, MarketFile | null>) {
  const st = await fetchClearinghouse(address);
  return viewHlState(address, st, mk, Date.now());
}

const asExample = (r: HlPositionResponse, picked: number): ExampleWallet => ({ wallet: r.wallet, picked, positions: summarisePositions(r.positions), message: r.message, checkedAt: Date.now() });

async function recentUsers(coin: string): Promise<string[]> {
  const r = await fetch(HL_INFO, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "recentTrades", coin }), signal: AbortSignal.timeout(12_000) });
  if (!r.ok) throw new Error(`recentTrades ${coin} ${r.status}`);
  return usersOfTrades((await r.json()) as { users?: string[] }[]);
}

export async function pickHyperliquidExample(): Promise<ExampleWallet | null> {
  const store = getStore();
  const mk = await markets();
  if (!mk.size) { log("hl example: no rated markets with a Hyperliquid listing"); return null; }
  const prev = await store.getJSON<ExampleWallet>(EXAMPLE_HL_KEY);
  if (prev?.wallet) {
    try {
      const r = await view(prev.wallet, mk);
      if (ratedSizeOf(r) > 0) {
        const out = asExample(r, prev.picked || Date.now());
        await store.putJSON(EXAMPLE_HL_KEY, out);
        log(`hl example ${prev.wallet} still holds a rated position, kept`);
        return out;
      }
    } catch (e) {
      log(`hl example recheck failed (${(e as Error).message.slice(0, 120)}), sampling`);
    }
  }
  // the coins to sample: rated markets' Hyperliquid names, most liquid last-resort order does not matter: a few are enough
  const coins = [...mk.values()].map((m) => m!.hl!.coin).slice(0, MAX_COINS);
  const users: string[] = [];
  for (const c of coins) {
    try { for (const u of await recentUsers(c)) if (!users.includes(u)) users.push(u); } catch (e) { log(`hl recentTrades ${c}: ${(e as Error).message.slice(0, 100)}`); }
    await sleep(250);
  }
  const found = new Map<string, { r: HlPositionResponse; c: HlCandidate }>();
  for (const u of users.slice(0, MAX_CHECKS)) {
    try {
      const r = await view(u, mk);
      const rated = ratedSizeOf(r);
      if (rated > 0) found.set(u, { r, c: { address: u, sizeUsd: r.positions.reduce((a, p) => a + p.sizeUsd, 0), ratedSizeUsd: rated } });
    } catch (e) {
      log(`hl candidate ${u} failed: ${(e as Error).message.slice(0, 100)}`);
    }
    await sleep(200);
  }
  const best = rankHlCandidates([...found.values()].map((x) => x.c))[0];
  if (!best) { log("no Hyperliquid example found; the stored one (if any) is unchanged"); return null; }
  const out = asExample(found.get(best.address)!.r, Date.now());
  await store.putJSON(EXAMPLE_HL_KEY, out);
  log(`hl example picked ${best.address}: ${out.message}`);
  return out;
}

if (require.main === module) {
  pickHyperliquidExample().then((r) => { console.log(JSON.stringify(r, null, 1)); process.exit(0); }).catch((e) => { console.error(e); process.exit(1); });
}
