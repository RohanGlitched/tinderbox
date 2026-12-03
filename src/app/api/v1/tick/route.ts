import { NextResponse } from "next/server";
import { getBoard } from "@/lib/data";
import { getStore } from "@/lib/store";
import { apiHeaders } from "@/lib/http";
import { softLimit } from "@/lib/ratelimit";
import { mergeTicks, selectMarkets, type TickInputs, type TickMarket } from "@/lib/tick";
import type { MarketFile } from "@/lib/types";

// GET /api/v1/tick[?coin=SOL,FIGHT]: a fresh price per rated market, about every 15 s, from free sources only
// (Jupiter price API, Hyperliquid mids, else the price stored with the rating). No Coingecko call is made here.
// The CDN caches each URL for 10 s; upstream calls are made in-process and cached in module memory, so edge-cached traffic
// costs a few upstream calls a minute. Jupiter's keyless limit is 5 requests a minute per IP, so its cache is 20 s.
export const maxDuration = 20;
const H = { "cache-control": "public, s-maxage=10, stale-while-revalidate=30" };

type Slot<T> = { at: number; value: T | null; inflight?: Promise<T | null> };
const slots = new Map<string, Slot<unknown>>();
async function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T | null> {
  const s = (slots.get(key) as Slot<T> | undefined) ?? { at: 0, value: null };
  slots.set(key, s);
  if (s.value && Date.now() - s.at < ttlMs) return s.value;
  if (s.inflight) return s.inflight;
  s.inflight = fn()
    .then((v) => { s.value = v; s.at = Date.now(); return v; })
    .catch(() => (s.value && Date.now() - s.at < ttlMs * 6 ? s.value : null))
    .finally(() => { s.inflight = undefined; });
  return s.inflight;
}
const get = async (url: string, init?: RequestInit) => {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(6000), cache: "no-store" });
  if (!r.ok) throw new Error(`${r.status}`);
  return r.json();
};

const universe = () => cached<TickMarket[]>("universe", 10 * 60_000, async () => {
  const u = await getStore().getJSON<{ markets: { id: string; symbol: string; mint: string }[] }>("universe/latest.json");
  return (u?.markets ?? []).map((m) => ({ coin: m.id, symbol: m.symbol, mint: m.mint }));
});
const jupiter = (mints: string[]) => cached("jupiter", 20_000, async () => {
  const key = process.env.JUPITER_API_KEY;
  const j = (await get(`https://api.jup.ag/price/v3?ids=${mints.join(",")}`, key ? { headers: { "x-api-key": key } } : undefined)) as Record<string, { usdPrice?: number }>;
  const usd: Record<string, number> = {};
  for (const [m, v] of Object.entries(j)) if (v?.usdPrice) usd[m] = v.usdPrice;
  return { at: Date.now(), usd };
});
const hyperliquid = () => cached("hl", 10_000, async () => {
  const mids = (await get("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "allMids" }) })) as Record<string, string>;
  return { at: Date.now(), mids };
});
/** the rating's own last price: read only for markets no live source covers, and cached a minute */
const stored = (coin: string) => cached(`stored:${coin}`, 60_000, async () => {
  const m = await getStore().getJSON<MarketFile>(`markets/${coin}.json`);
  return m ? { price: m.inputs.price, at: m.at } : null;
});

export async function GET(req: Request) {
  const lim = softLimit(req);
  if (lim.blocked) return lim.blocked;
  const H2 = { ...H, ...lim.rl };
  const board = await getBoard();
  const uni = (await universe()) ?? [];
  const rated = new Set(board?.slats.filter((s) => !s.cannotRate).map((s) => s.coin) ?? uni.map((m) => m.coin));
  const all = uni.filter((m) => rated.has(m.coin));
  const sel = selectMarkets(all, new URL(req.url).searchParams.get("coin"));
  if (sel.tooMany) return NextResponse.json({ error: "At most 8 coins per request: ?coin=SOL,FIGHT, or no coin for every rated market." }, { status: 400, headers: apiHeaders(H2) });
  if (!sel.markets.length) return NextResponse.json({ error: `No rated market for ${sel.unknown.join(", ") || "that request"}.`, markets: all.map((m) => m.symbol) }, { status: 404, headers: apiHeaders(H2) });
  const [jup, hl] = await Promise.all([jupiter(all.map((m) => m.mint)), hyperliquid()]);
  const inp: TickInputs = { jupiter: jup, hyperliquid: hl, stored: {} };
  const now = Date.now();
  let r = mergeTicks(sel.markets, inp, now);
  if (r.missing.length) {
    const need = sel.markets.filter((m) => r.missing.includes(m.symbol));
    for (const m of need) { const s = await stored(m.coin); if (s) inp.stored![m.coin] = s; }
    r = mergeTicks(sel.markets, inp, now);
  }
  return NextResponse.json(
    { at: now, count: r.prices.length, prices: r.prices, ...(r.missing.length ? { missing: r.missing } : {}), ...(sel.unknown.length ? { unknown: sel.unknown } : {}), sources: { jupiter: Boolean(jup), hyperliquid: Boolean(hl) },
      note: "Prices are indicative, from free public sources (Jupiter price API, Hyperliquid mids), cached about 10 to 20 s; each row says its source and age. Ratings are not recomputed here: /api/v1/board has them. No Coingecko call is made by this endpoint." },
    { headers: apiHeaders(H2) },
  );
}
