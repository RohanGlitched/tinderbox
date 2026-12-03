// Coingecko client (Pro/Analyst). Server/worker only. One gate per process: at most 2 in flight,
// 350 ms between starts, and a hard cap of 90 requests per rolling minute (the product's share is
// 100 rpm of the 500 rpm the four entries share). Cached on disk keyed on the exact request.
import { Gate, fetchJSON } from "./http";

const gate = new Gate({ name: "coingecko", maxInFlight: 2, minSpacingMs: 350, perMinute: 90 });

function base() {
  return process.env.COINGECKO_BASE || "https://pro-api.coingecko.com/api/v3";
}
function headers(): Record<string, string> {
  const key = process.env.COINGECKO_API_KEY;
  if (!key) return {};
  return base().includes("pro-api") ? { "x-cg-pro-api-key": key } : { "x-cg-demo-api-key": key };
}

export const MIN = 60_000;
export const HOUR = 60 * MIN;

/** Daily ceiling on Coingecko calls from this install (UTC day). The hosted worker sets CG_DAILY_CAP=2600. */
function dailyCap() {
  const n = Number(process.env.CG_DAILY_CAP);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

export async function cg<T>(pathAndQuery: string, ttlMs: number) {
  return fetchJSON<T>({ source: "coingecko", gate, url: base() + pathAndQuery, logPath: pathAndQuery, headers: headers(), ttlMs, dailyCap: dailyCap() });
}

// ---- typed helpers (only the fields Tinderbox reads) ----
export type Underlying = {
  id: string; symbol: string; name: string; current_price: number; price_change_percentage_24h: number | null;
  open_interest: number | null; open_interest_change_percentage_1h: number | null; open_interest_change_percentage_24h: number | null;
  funding_rate: number | null; total_volume: number | null;
};
export type DxTicker = {
  symbol: string; base: string; target: string; coin_id: string | null; target_coin_id: string | null; trade_url?: string;
  price: string | number; index: number | null; basis: number | null; spread: number | null; funding_rate: number | null;
  open_interest_usd: number | null; h24_volume: number | null; contract_type: string; expired_at: unknown; last_traded: number | null;
};
export type SpotTicker = {
  base: string; target: string; market: { name: string; identifier: string }; last: number;
  cost_to_move_up_usd: number | null; cost_to_move_down_usd: number | null; converted_volume: { usd: number };
  bid_ask_spread_percentage: number | null; is_anomaly: boolean; is_stale: boolean; last_fetch_at: string; coin_id: string; target_coin_id?: string; trust_score?: string | null;
};
export type GtPool = {
  id: string;
  attributes: { address: string; name: string; reserve_in_usd: string; base_token_price_usd: string; volume_usd: { h24: string }; pool_created_at: string };
  relationships: { base_token: { data: { id: string } }; quote_token: { data: { id: string } }; dex: { data: { id: string } } };
};

export const cgApi = {
  underlyingsTop: () => cg<Underlying[]>(`/derivatives/underlyings?underlying_type=coin&per_page=250`, 4 * MIN),
  underlyings: (ids: string[]) => cg<Underlying[]>(`/derivatives/underlyings?coin_ids=${ids.join(",")}&per_page=250`, 4 * MIN),
  /** the coins we rate (and their folded parts) in one call: the 5-minute fuel refresh */
  underlyingsFresh: (ids: string[]) => cg<Underlying[]>(`/derivatives/underlyings?coin_ids=${ids.join(",")}&per_page=250`, 2 * MIN),
  exchangeTickers: (id: string) =>
    cg<{ name: string; tickers: DxTicker[] }>(`/derivatives/exchanges/${id}?include_tickers=all`, 14 * MIN),
  coinsList: () => cg<{ id: string; symbol: string; name: string; platforms: Record<string, string> }[]>(`/coins/list?include_platform=true`, 23 * HOUR),
  coin: (id: string) =>
    cg<{ id: string; symbol: string; name: string; asset_platform_id: string | null; image: { small: string; large: string; thumb: string } }>(
      `/coins/${id}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false&sparkline=false`, 6 * 24 * HOUR),
  /** the coin's identity plus its market data (market cap, FDV, circulating supply, 24 h volume), refreshed with the depth job */
  coinMarket: (id: string) =>
    cg<{
      id: string; symbol: string; name: string; asset_platform_id: string | null; image: { small: string; large: string; thumb: string };
      market_data?: { market_cap?: { usd?: number }; fully_diluted_valuation?: { usd?: number }; circulating_supply?: number; total_volume?: { usd?: number } };
    }>(`/coins/${id}?localization=false&tickers=false&market_data=true&community_data=false&developer_data=false&sparkline=false`, 110 * MIN),
  depthTickers: (id: string, exchanges: string[]) =>
    cg<{ tickers: SpotTicker[] }>(`/coins/${id}/tickers?depth=true&order=volume_desc&exchange_ids=${exchanges.join(",")}`, 110 * MIN),
  /** every spot ticker Coingecko lists for the coin (page 1, by volume), with the +-2% cost to move */
  depthAll: (id: string) => cg<{ tickers: SpotTicker[] }>(`/coins/${id}/tickers?depth=true&order=volume_desc`, 110 * MIN),
  /** Coingecko's exchange trust scores (0 to 10), two pages of 250, refreshed daily */
  exchanges: (page: number) => cg<{ id: string; name: string; trust_score: number | null }[]>(`/exchanges?per_page=250&page=${page}`, 23 * HOUR),
  /** v1.5: a token's pools on any network (index constituents that are off-Solana DEXs) */
  tokenPools: (network: string, address: string) => cg<{ data: GtPool[] }>(`/onchain/networks/${network}/tokens/${address}/pools?page=1&include=dex`, 110 * MIN),
  solanaPools: (mint: string) => cg<{ data: GtPool[] }>(`/onchain/networks/solana/tokens/${mint}/pools?page=1&include=dex`, 110 * MIN),
  chart14: (id: string) => cg<{ prices: [number, number][]; total_volumes: [number, number][] }>(`/coins/${id}/market_chart?vs_currency=usd&days=14`, 100 * MIN),
  chartRange: (id: string, from: number, to: number) =>
    cg<{ prices: [number, number][]; total_volumes: [number, number][]; market_caps: [number, number][] }>(
      `/coins/${id}/market_chart/range?vs_currency=usd&from=${from}&to=${to}`, 365 * 24 * HOUR),
  poolOhlcv: (pool: string, timeframe: "minute" | "hour" | "day", aggregate: number, beforeTs: number, limit = 1000) =>
    cg<{ data: { attributes: { ohlcv_list: [number, number, number, number, number, number][] } } }>(
      `/onchain/networks/solana/pools/${pool}/ohlcv/${timeframe}?aggregate=${aggregate}&before_timestamp=${beforeTs}&limit=${limit}&currency=usd`, 365 * 24 * HOUR),
  key: () => cg<Record<string, number>>(`/key`, 55 * MIN),
};
