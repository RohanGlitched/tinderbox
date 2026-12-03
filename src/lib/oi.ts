// Open-interest conventions per venue, shared by the rater and the gate. Pure.
//
// Model v1.5, docs/NUMBERS-AUDIT.md "Round 3: OI convention table". Coingecko's per-venue figure against each venue's own API figure
// (scripts/oi-convention.ts, contracts x size x mark): Binance 1.0 (0.99 to 1.05 on single-quote coins), Gate 1.00, Bybit 1.94, Bitget 1.95,
// KuCoin 1.97, MEXC 1.90, Hyperliquid 2.00. Coingecko applies one halving rule to the venues whose raw figure is double. Where the venue labels the
// side, the halving is right: Bybit publishes singleOpenInterestValue (= Coingecko's figure) and Hyperliquid's API figure moved by exactly 2.00x the
// contracts in four isolated trades. Bitget, KuCoin and MEXC publish no label, so each is decided by cross-venue size against Bybit's one-sided
// figure on BTC, ETH and SOL:
//   Bitget  raw = 1.01x, 1.80x, 1.49x of Bybit one-sided  -> plausible one-sided: counted at the raw figure (2x Coingecko)
//   KuCoin  raw = 0.29x, 0.46x, 0.49x                     -> plausible one-sided for a smaller venue: counted at the raw figure (2x Coingecko)
//   MEXC    raw = 2.40x, 0.98x, 1.13x (BTC $4.70B on a venue with less volume than Bybit) -> implausible as one-sided: counted as Coingecko reports
// Every market shows the other readings as ablations ("as Coingecko reports", "all three doubled").
export const OI_CONVENTION: Record<string, number> = { bitget_futures: 2, kumex: 2 };

type V = { id: string; oi: number };
type Conv = Record<string, number>;
export function adjustedVenues<T extends V>(venues: T[], conv: Conv = OI_CONVENTION): T[] {
  return venues.map((v) => (conv[v.id] ? { ...v, oi: v.oi * conv[v.id] } : v));
}

/** OI on the venues we can read, never above the aggregate... except that the aggregate is Coingecko's, which holds the doubled venues at half: the cap is raised by that correction. */
export function tracedOiOf(venues: V[], aggregate: number, conv: Conv = OI_CONVENTION) {
  const adj = adjustedVenues(venues, conv);
  const t = adj.reduce((a, v) => a + v.oi, 0);
  const extra = venues.reduce((a, v) => a + (conv[v.id] ? v.oi * (conv[v.id] - 1) : 0), 0);
  const agg = aggregate + extra;
  return t > 0 ? (agg > 0 ? Math.min(t, agg) : t) : 0;
}

/** Coverage floor (v1.4): under this share of traced to aggregate OI a market is not rated. */
export const COVERAGE_FLOOR = 0.25;
