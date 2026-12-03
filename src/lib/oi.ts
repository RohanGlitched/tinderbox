// Open-interest conventions, shared by the rater and the gate. Pure.
//
// Bitget (v1.4, resolved with evidence; docs/NUMBERS-AUDIT.md section "Bitget"): Coingecko reports Bitget's open interest at exactly half of
// Bitget's own API figure (size x mark): measured ratios 0.4994 to 0.5005 on FIGHT, SOON, PIPPIN, BTC, ETH and DOGE. Bitget publishes the
// field without a side convention; against the other venues the API figure is the one-sided notional (Bitget / Bybit open interest is
// 0.51, 0.89, 0.73 and 0.85 on BTC, ETH, SOL and DOGE with the API figure, and a quarter to a half of that with Coingecko's, which would
// put Bitget below Gate and MEXC on BTC). So v1.4 counts Bitget at twice Coingecko's figure. It is a convention, shown as an ablation
// on every market ("Bitget as Coingecko reports it") and listed in the addendum.
export const OI_CONVENTION: Record<string, number> = { bitget_futures: 2 };

type V = { id: string; oi: number };
export function adjustedVenues<T extends V>(venues: T[]): T[] {
  return venues.map((v) => (OI_CONVENTION[v.id] ? { ...v, oi: v.oi * OI_CONVENTION[v.id] } : v));
}

/** OI on the venues we can read, never above the aggregate... except that the aggregate is Coingecko's, which holds Bitget at half: the cap is raised by that correction. */
export function tracedOiOf(venues: V[], aggregate: number) {
  const adj = adjustedVenues(venues);
  const t = adj.reduce((a, v) => a + v.oi, 0);
  const extra = venues.reduce((a, v) => a + (OI_CONVENTION[v.id] ? v.oi * (OI_CONVENTION[v.id] - 1) : 0), 0);
  const agg = aggregate + extra;
  return t > 0 ? (agg > 0 ? Math.min(t, agg) : t) : 0;
}

/** Coverage floor (v1.4): under this share of traced to aggregate OI a market is not rated. */
export const COVERAGE_FLOOR = 0.25;
