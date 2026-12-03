// Re-derive Coingecko's +-2% "cost to move" for a few venues from the exchanges' own public order books.
// Usage: npx tsx scripts/book-check.ts   (writes data/evidence/book-check-<date>.json)
import "../worker/env";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { cg } from "../src/lib/sources/cg";

type Book = { asks: [number, number][]; bids: [number, number][] };
const j = async (u: string) => (await fetch(u, { headers: { "user-agent": "tinderbox-audit" }, signal: AbortSignal.timeout(15_000) })).json();
const num = (l: unknown[][]) => l.map((r) => [Number(r[0]), Number(r[1])] as [number, number]);
const books: Record<string, (c: string) => Promise<Book>> = {
  gate: async (c) => { const d = await j(`https://api.gateio.ws/api/v4/spot/order_book?currency_pair=${c}_USDT&limit=100`); return { asks: num(d.asks), bids: num(d.bids) }; },
  kucoin: async (c) => { const d = (await j(`https://api.kucoin.com/api/v1/market/orderbook/level2_100?symbol=${c}-USDT`)).data; return { asks: num(d.asks), bids: num(d.bids) }; },
  bitget: async (c) => { const d = (await j(`https://api.bitget.com/api/v2/spot/market/orderbook?symbol=${c}USDT&type=step0&limit=150`)).data; return { asks: num(d.asks), bids: num(d.bids) }; },
  mxc: async (c) => { const d = await j(`https://api.mexc.com/api/v3/depth?symbol=${c}USDT&limit=1000`); return { asks: num(d.asks), bids: num(d.bids) }; },
  bybit_spot: async (c) => { const d = (await j(`https://api.bybit.com/v5/market/orderbook?category=spot&symbol=${c}USDT&limit=200`)).result; return { asks: num(d.a), bids: num(d.b) }; },
};
function cost(b: Book) {
  const ba = b.asks[0][0], bb = b.bids[0][0], mid = (ba + bb) / 2;
  let up = 0, down = 0, upReached = false, downReached = false;
  for (const [p, q] of b.asks) { if (p > mid * 1.02) { upReached = true; break; } up += p * q; }
  for (const [p, q] of b.bids) { if (p < mid * 0.98) { downReached = true; break; } down += p * q; }
  return { up: Math.round(up), down: Math.round(down), bookCoversUp: upReached, bookCoversDown: downReached, spreadPct: ((ba / bb - 1) * 100) };
}
async function main() {
  const targets: [string, string, string[]][] = [["soon-2", "SOON", ["gate", "kucoin", "bitget", "mxc"]], ["fight-2", "FIGHT", ["bybit_spot", "kucoin", "mxc"]], ["swarms", "SWARMS", ["gate", "kucoin", "mxc"]]];
  const out: unknown[] = [];
  for (const [id, sym, venues] of targets) {
    const tk = (await cg<{ tickers: { base: string; target: string; market: { identifier: string }; cost_to_move_up_usd: number | null; cost_to_move_down_usd: number | null; last_fetch_at: string }[] }>(`/coins/${id}/tickers?depth=true&order=volume_desc`, 0)).data.tickers;
    for (const v of venues) {
      const t = tk.find((x) => x.market.identifier === v && x.base.toUpperCase() === sym && x.target === "USDT");
      try {
        const own = cost(await books[v](sym));
        const row = { coin: sym, venue: v, checkedAt: new Date().toISOString(), coingecko: t ? { up: Math.round(t.cost_to_move_up_usd ?? 0), down: Math.round(t.cost_to_move_down_usd ?? 0), at: t.last_fetch_at } : null, exchangeBook: own };
        out.push(row);
        console.log(JSON.stringify(row));
      } catch (e) { console.log(sym, v, "failed", (e as Error).message); }
    }
  }
  writeFileSync(path.join(process.env.TINDERBOX_ROOT!, "data", "evidence", `book-check-${new Date().toISOString().slice(0, 10)}.json`), JSON.stringify(out, null, 1));
}
main().catch((e) => { console.error(e); process.exit(1); });
