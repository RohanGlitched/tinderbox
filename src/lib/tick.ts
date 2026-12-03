// Light price tick for /api/v1/tick: a fresh price per rated market from free sources only (never Coingecko).
// Order: Jupiter price API (Solana mint, on-chain spot) -> Hyperliquid mid (perp, per-token via the k-prefix multiplier)
// -> the last price stored with the rating. Every price says where it came from and how old it is.
export type TickMarket = { coin: string; symbol: string; mint: string };
export type TickSource = "jupiter" | "hyperliquid" | "stored";
export type TickPrice = { coin: string; symbol: string; price: number; source: TickSource; at: number; ageSec: number };
export type TickInputs = {
  jupiter?: { at: number; usd: Record<string, number> } | null;
  hyperliquid?: { at: number; mids: Record<string, string> } | null;
  stored?: Record<string, { price: number; at: number }>;
};

/** Hyperliquid quotes some small-cap perps per 1000 tokens, as `k<SYMBOL>`. */
export function hlMid(symbol: string, mids: Record<string, string>): number | null {
  const direct = Number(mids[symbol]);
  if (mids[symbol] != null && direct > 0) return direct;
  const k = Number(mids[`k${symbol}`]);
  if (mids[`k${symbol}`] != null && k > 0) return k / 1000;
  return null;
}

/** Pure merge: one TickPrice per market that any source covers; markets no source covers are returned in `missing`. */
export function mergeTicks(markets: TickMarket[], inp: TickInputs, now: number): { prices: TickPrice[]; missing: string[] } {
  const prices: TickPrice[] = [];
  const missing: string[] = [];
  const mk = (m: TickMarket, price: number, source: TickSource, at: number): TickPrice => ({
    coin: m.coin, symbol: m.symbol, price, source, at, ageSec: Math.max(0, Math.round((now - at) / 1000)),
  });
  for (const m of markets) {
    const j = inp.jupiter?.usd[m.mint];
    if (inp.jupiter && j != null && j > 0) { prices.push(mk(m, j, "jupiter", inp.jupiter.at)); continue; }
    const h = inp.hyperliquid ? hlMid(m.symbol, inp.hyperliquid.mids) : null;
    if (inp.hyperliquid && h != null) { prices.push(mk(m, h, "hyperliquid", inp.hyperliquid.at)); continue; }
    const s = inp.stored?.[m.coin];
    if (s && s.price > 0) { prices.push(mk(m, s.price, "stored", s.at)); continue; }
    missing.push(m.symbol);
  }
  return { prices, missing };
}

/** Pick markets by symbol or Coingecko id (case-insensitive); at most `max`. */
export function selectMarkets(all: TickMarket[], coinParam: string | null, max = 8): { markets: TickMarket[]; unknown: string[]; tooMany: boolean } {
  if (!coinParam?.trim()) return { markets: all, unknown: [], tooMany: false };
  const want = [...new Set(coinParam.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean))];
  if (want.length > max) return { markets: [], unknown: [], tooMany: true };
  const markets: TickMarket[] = [];
  const unknown: string[] = [];
  for (const w of want) {
    const hit = all.find((m) => m.symbol.toLowerCase() === w || m.coin.toLowerCase() === w);
    if (hit) { if (!markets.includes(hit)) markets.push(hit); } else unknown.push(w);
  }
  return { markets, unknown, tooMany: false };
}
