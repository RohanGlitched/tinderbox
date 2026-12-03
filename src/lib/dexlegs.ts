// v1.5: index constituents that are not spot exchanges. A constituent such as PancakeSwap v3 (31% of Binance's SOON index) cost nothing in v1.4,
// which made the index result a lower bound. Here each one is priced: an off-Solana DEX from Coingecko's onchain pools (any network, depth from the
// pool's reserve as constant product), a perp used as a reference (Binance or Bybit futures) from that venue's own stored perp book.

/** Coingecko platform id -> GeckoTerminal network id */
export const PLATFORM_NETWORK: Record<string, string> = {
  "binance-smart-chain": "bsc", ethereum: "eth", base: "base", "arbitrum-one": "arbitrum", "polygon-pos": "polygon_pos", "optimistic-ethereum": "optimism", avalanche: "avax",
  solana: "solana", sui: "sui-network", "the-open-network": "ton", tron: "tron", "mantle": "mantle", linea: "linea", scroll: "scroll", blast: "blast",
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** A constituent name that is a DEX, with the pattern its GeckoTerminal dex id must match (e.g. pancakeswap_v3 or pancakeswap-v3-bsc). */
const DEX_FAMILIES: { test: RegExp; dex: RegExp; label: string }[] = [
  { test: /pancake.*v?3/, dex: /pancakeswap.*v3/, label: "PancakeSwap v3" },
  { test: /pancake.*v?2/, dex: /pancakeswap.*v2/, label: "PancakeSwap v2" },
  { test: /pancake/, dex: /pancakeswap/, label: "PancakeSwap" },
  { test: /uniswap.*v?4/, dex: /uniswap.*v4/, label: "Uniswap v4" },
  { test: /uniswap.*v?3/, dex: /uniswap.*v3/, label: "Uniswap v3" },
  { test: /uniswap.*v?2/, dex: /uniswap.*v2/, label: "Uniswap v2" },
  { test: /uniswap/, dex: /uniswap/, label: "Uniswap" },
  { test: /sushi/, dex: /sushi/, label: "SushiSwap" },
  { test: /aerodrome/, dex: /aerodrome/, label: "Aerodrome" },
  { test: /velodrome/, dex: /velodrome/, label: "Velodrome" },
  { test: /curve/, dex: /curve/, label: "Curve" },
  { test: /balancer/, dex: /balancer/, label: "Balancer" },
  { test: /raydium/, dex: /raydium/, label: "Raydium" },
  { test: /orca/, dex: /orca/, label: "Orca" },
  { test: /meteora/, dex: /meteora/, label: "Meteora" },
  { test: /camelot/, dex: /camelot/, label: "Camelot" },
];

export function dexFamily(exchange: string) {
  const k = norm(exchange);
  if (/alpha/.test(k)) return null; // Binance Alpha is the Solana leg (Jupiter curve)
  return DEX_FAMILIES.find((f) => f.test.test(k)) ?? null;
}

/** perp venue ids (as in the stored venue rows and perp books) a constituent name refers to when the index uses a perp as a reference */
export function perpVenueOf(exchange: string): string | null {
  const k = norm(exchange);
  if (/binancefuture/.test(k)) return "binance_futures";
  if (/bybitfuture|bybitperp|bybitlinear/.test(k)) return "bybit";
  if (/gatefuture/.test(k)) return "gate_futures";
  if (/bitgetfuture/.test(k)) return "bitget_futures";
  return null;
}

export type DexPool = { address: string; dex: string; name: string; reserveUsd: number; volume24h: number };
export type DexLeg = { exchange: string; label: string; network: string; token: string; reserveUsd: number; volume24h: number; pools: DexPool[]; at: number };

/** Pools of the token on one network that belong to the DEX family; summed (parallel pools at the same price act like one pool with the summed reserves). */
export function matchPools(pools: { address: string; dex: string; name: string; reserveUsd: number; volume24h: number }[], family: { dex: RegExp }): DexPool[] {
  return pools.filter((p) => family.dex.test(p.dex.toLowerCase().replace(/[^a-z0-9]/g, "")) || family.dex.test(p.dex.toLowerCase())).filter((p) => p.reserveUsd > 0);
}

/** per-side reserve (USD) of a DEX leg: the pools' reserves are two-sided, so half each side */
export const perSideReserve = (l: Pick<DexLeg, "reserveUsd">) => l.reserveUsd / 2;
