// Public exchange APIs (no keys), used for what Coingecko does not give: the perp order book where
// liquidations execute, the venue's own index constituents, and measured long/short positioning.
// Binance and Bybit refuse US cloud addresses (HTTP 451 / 403), so every call can fail: a failure keeps the
// previously stored value (see worker/micro.ts) and is never turned into a number.
import { Gate, fetchJSON } from "./http";
import { PERP_STEPS } from "../model/model";

export type Curve = [number, number][];
const gates: Record<string, Gate> = {};
const g = (n: string) => (gates[n] ??= new Gate({ name: n, maxInFlight: 1, minSpacingMs: 250, perMinute: 120 }));
const get = <T>(source: string, url: string, ttlMs = 10 * 60_000) => fetchJSON<T>({ source, gate: g(source), url, logPath: url.replace(/^https:\/\/[^/]+/, ""), ttlMs, retries: 1, timeoutMs: 15_000 });

/** cumulative USD notional by distance from mid, at fixed distances (a book that ends earlier is flagged by `reach`) */
const STEPS = PERP_STEPS;
export type PerpBook = { venue: string; symbol: string; mid: number; up: Curve; down: Curve; reachUp: number; reachDown: number; at: number };
function curve(levels: [number, number][], mid: number, side: "up" | "down") {
  const lv = levels.filter(([p, q]) => p > 0 && q > 0).sort((x, y) => (side === "up" ? x[0] - y[0] : y[0] - x[0]));
  const mv = (p: number) => (side === "up" ? p / mid - 1 : 1 - p / mid);
  const reach = lv.length ? mv(lv[lv.length - 1][0]) : 0;
  const pts: Curve = [];
  for (const step of STEPS) {
    if (step > reach + 1e-9 && pts.length) break;
    let c = 0;
    for (const [p, q] of lv) if (mv(p) <= step) c += p * q;
    pts.push([step, c]);
  }
  return { pts, reach };
}
function book(venue: string, symbol: string, asks: [number, number][], bids: [number, number][]): PerpBook | null {
  if (!asks.length || !bids.length) return null;
  const mid = (Math.min(...asks.map((a) => a[0])) + Math.max(...bids.map((b) => b[0]))) / 2;
  const u = curve(asks, mid, "up"), d = curve(bids, mid, "down");
  return { venue, symbol, mid, up: u.pts.filter(([, s]) => s > 0), down: d.pts.filter(([, s]) => s > 0), reachUp: u.reach, reachDown: d.reach, at: Date.now() };
}

export const exch = {
  async gateBook(symbol: string): Promise<PerpBook | null> {
    const [b, c] = await Promise.all([
      get<{ asks: { p: string; s: number }[]; bids: { p: string; s: number }[] }>("gate", `https://api.gateio.ws/api/v4/futures/usdt/order_book?contract=${symbol}&limit=100`, 4 * 60_000),
      get<{ quanto_multiplier: string }>("gate", `https://api.gateio.ws/api/v4/futures/usdt/contracts/${symbol}`, 6 * 3600_000),
    ]);
    const m = Number(c.data.quanto_multiplier) || 1;
    return book("gate_futures", symbol, b.data.asks.map((x) => [Number(x.p), x.s * m]), b.data.bids.map((x) => [Number(x.p), x.s * m]));
  },
  async bitgetBook(symbol: string): Promise<PerpBook | null> {
    const b = await get<{ data: { asks: [string | number, string | number][]; bids: [string | number, string | number][] } }>("bitget", `https://api.bitget.com/api/v2/mix/market/merge-depth?symbol=${symbol}&productType=USDT-FUTURES&limit=100`, 4 * 60_000);
    const f = (r: [string | number, string | number][]) => r.map((x) => [Number(x[0]), Number(x[1])] as [number, number]);
    return book("bitget_futures", symbol, f(b.data.data.asks), f(b.data.data.bids));
  },
  async binanceBook(symbol: string): Promise<PerpBook | null> {
    const b = await get<{ asks: [string, string][]; bids: [string, string][] }>("binance", `https://fapi.binance.com/fapi/v1/depth?symbol=${symbol}&limit=1000`, 4 * 60_000);
    const f = (r: [string, string][]) => r.map((x) => [Number(x[0]), Number(x[1])] as [number, number]);
    return book("binance_futures", symbol, f(b.data.asks), f(b.data.bids));
  },
  async bybitBook(symbol: string): Promise<PerpBook | null> {
    const b = await get<{ result: { a: [string, string][]; b: [string, string][] } }>("bybit", `https://api.bybit.com/v5/market/orderbook?category=linear&symbol=${symbol}&limit=500`, 4 * 60_000);
    const f = (r: [string, string][]) => r.map((x) => [Number(x[0]), Number(x[1])] as [number, number]);
    return book("bybit", symbol, f(b.data.result.a), f(b.data.result.b));
  },

  /** v1.4: each venue's published maximum leverage for the contract (public contract specs) */
  async gateSpec(symbol: string) {
    const r = await get<{ leverage_max: string }>("gate", `https://api.gateio.ws/api/v4/futures/usdt/contracts/${symbol}`, 6 * 3600_000);
    return Number(r.data.leverage_max) || null;
  },
  async kucoinSpec(symbol: string) {
    const r = await get<{ data: { maxLeverage?: number; initialMargin?: number } }>("kucoin", `https://api-futures.kucoin.com/api/v1/contracts/${symbol}`, 6 * 3600_000);
    return r.data.data.maxLeverage || (r.data.data.initialMargin ? Math.round(1 / r.data.data.initialMargin) : null);
  },
  async mexcSpec(symbol: string) {
    const r = await get<{ data: { maxLeverage?: number } }>("mexc", `https://contract.mexc.com/api/v1/contract/detail?symbol=${symbol}`, 6 * 3600_000);
    return r.data.data.maxLeverage || null;
  },
  async bitgetSpec(symbol: string) {
    const r = await get<{ data: { maxLever?: string }[] }>("bitget", `https://api.bitget.com/api/v2/mix/market/contracts?symbol=${symbol}&productType=USDT-FUTURES`, 6 * 3600_000);
    return Number(r.data.data[0]?.maxLever) || null;
  },
  /** Gate's hourly measured liquidations (long_liq_usd, short_liq_usd) for a contract: the ground truth for the forward test */
  async gateLiq(symbol: string, limit = 48) {
    const r = await get<{ time: number; long_liq_usd: number; short_liq_usd: number; mark_price: number; open_interest_usd: number }[]>("gate", `https://api.gateio.ws/api/v4/futures/usdt/contract_stats?contract=${symbol}&interval=1h&limit=${limit}`, 20 * 60_000);
    return r.data.map((x) => ({ t: x.time * 1000, longLiqUsd: Number(x.long_liq_usd) || 0, shortLiqUsd: Number(x.short_liq_usd) || 0, mark: Number(x.mark_price) || 0, oiUsd: Number(x.open_interest_usd) || 0 }));
  },

  /** Binance's hourly open interest in tokens (futures data, public, no key): the independent check on deleveraging (scripts/liq-check.ts) */
  async binanceOiHist(symbol: string, limit = 500) {
    const r = await get<{ sumOpenInterest: string; timestamp: number }[]>("binance", `https://fapi.binance.com/futures/data/openInterestHist?symbol=${symbol}&period=1h&limit=${limit}`, 30 * 60_000);
    return r.data.map((x) => ({ t: x.timestamp, tokens: Number(x.sumOpenInterest) })).filter((x) => x.tokens > 0);
  },

  /** Binance's index constituents (exchange name and weight) */
  async binanceIndex(symbol: string) {
    const r = await get<{ constituents: { exchange: string; weight: string }[] }>("binance", `https://fapi.binance.com/fapi/v1/constituents?symbol=${symbol}`, 6 * 3600_000);
    return r.data.constituents.map((c) => ({ exchange: c.exchange, weight: Number(c.weight) }));
  },
  async bybitIndex(symbol: string) {
    const r = await get<{ result: { components: { exchange: string; weight: string }[] } }>("bybit", `https://api.bybit.com/v5/market/index-price-components?indexName=${symbol}`, 6 * 3600_000);
    return r.data.result.components.map((c) => ({ exchange: c.exchange, weight: Number(c.weight) }));
  },

  /** measured positioning: share of long positions among top traders (Binance), Gate's top-trader sizes, account-count shares */
  async binanceLs(symbol: string) {
    const [pos, acc] = await Promise.all([
      get<{ longAccount: string }[]>("binance", `https://fapi.binance.com/futures/data/topLongShortPositionRatio?symbol=${symbol}&period=1h&limit=1`, 30 * 60_000),
      get<{ longAccount: string }[]>("binance", `https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=${symbol}&period=1h&limit=1`, 30 * 60_000),
    ]);
    return { topPositionsLong: Number(pos.data[0]?.longAccount), accountsLong: Number(acc.data[0]?.longAccount) };
  },
  async gateLs(symbol: string) {
    const r = await get<{ top_long_size: number; top_short_size: number; long_users: number; short_users: number }[]>("gate", `https://api.gateio.ws/api/v4/futures/usdt/contract_stats?contract=${symbol}&interval=1h&limit=1`, 30 * 60_000);
    const x = r.data[r.data.length - 1];
    if (!x) return null;
    return { topPositionsLong: x.top_long_size / (x.top_long_size + x.top_short_size), accountsLong: x.long_users / (x.long_users + x.short_users) };
  },
  async bybitLs(symbol: string) {
    const r = await get<{ result: { list: { buyRatio: string }[] } }>("bybit", `https://api.bybit.com/v5/market/account-ratio?category=linear&symbol=${symbol}&period=1h&limit=1`, 30 * 60_000);
    return { accountsLong: Number(r.data.result.list[0]?.buyRatio) };
  },
};

/** v1.6: notional within +-2% of mid on each side of a spot book, and whether the read book reached +-2% (else the figure is a lower bound) */
export type OwnBook = { up: number; down: number; reachedUp: boolean; reachedDown: boolean; at: number };
export function ownFromLevels(asks: [number, number][], bids: [number, number][]): OwnBook | null {
  const a = asks.filter(([p, q]) => p > 0 && q > 0).sort((x, y) => x[0] - y[0]);
  const b = bids.filter(([p, q]) => p > 0 && q > 0).sort((x, y) => y[0] - x[0]);
  if (!a.length || !b.length) return null;
  const mid = (a[0][0] + b[0][0]) / 2;
  let up = 0, down = 0;
  for (const [p, q] of a) if (p <= mid * 1.02) up += p * q;
  for (const [p, q] of b) if (p >= mid * 0.98) down += p * q;
  return { up, down, reachedUp: a[a.length - 1][0] > mid * 1.02, reachedDown: b[b.length - 1][0] < mid * 0.98, at: Date.now() };
}
const lv = (r: unknown[][]) => r.map((x) => [Number(x[0]), Number(x[1])] as [number, number]);
/** the exchange's own public spot book for base/target, for the exchanges whose public API answers from the worker; null where it does not */
export const spotOwn: Record<string, (base: string, target: string) => Promise<OwnBook | null>> = {
  gate: async (b, t) => { const d = (await get<{ asks: string[][]; bids: string[][] }>("gate", `https://api.gateio.ws/api/v4/spot/order_book?currency_pair=${b}_${t}&limit=100`, 4 * 60_000)).data; return ownFromLevels(lv(d.asks), lv(d.bids)); },
  kucoin: async (b, t) => { const d = (await get<{ data: { asks: string[][]; bids: string[][] } }>("kucoin", `https://api.kucoin.com/api/v1/market/orderbook/level2_100?symbol=${b}-${t}`, 4 * 60_000)).data.data; return ownFromLevels(lv(d.asks), lv(d.bids)); },
  bitget: async (b, t) => { const d = (await get<{ data: { asks: string[][]; bids: string[][] } }>("bitget", `https://api.bitget.com/api/v2/spot/market/orderbook?symbol=${b}${t}&type=step0&limit=150`, 4 * 60_000)).data.data; return ownFromLevels(lv(d.asks), lv(d.bids)); },
  mxc: async (b, t) => { const d = (await get<{ asks: string[][]; bids: string[][] }>("mexc", `https://api.mexc.com/api/v3/depth?symbol=${b}${t}&limit=1000`, 4 * 60_000)).data; return ownFromLevels(lv(d.asks), lv(d.bids)); },
  gdax: async (b, t) => { const d = (await get<{ asks: string[][]; bids: string[][] }>("coinbase", `https://api.exchange.coinbase.com/products/${b}-${t}/book?level=3`, 4 * 60_000)).data; return ownFromLevels(lv(d.asks), lv(d.bids)); },
  bybit_spot: async (b, t) => { const d = (await get<{ result: { a: string[][]; b: string[][] } }>("bybit", `https://api.bybit.com/v5/market/orderbook?category=spot&symbol=${b}${t}&limit=200`, 4 * 60_000)).data.result; return ownFromLevels(lv(d.a), lv(d.b)); },
  binance: async (b, t) => { const d = (await get<{ asks: string[][]; bids: string[][] }>("binance", `https://api.binance.com/api/v3/depth?symbol=${b}${t}&limit=1000`, 4 * 60_000)).data; return ownFromLevels(lv(d.asks), lv(d.bids)); },
};
