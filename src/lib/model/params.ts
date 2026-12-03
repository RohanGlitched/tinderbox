// Model v1 parameters. The three scenarios are the published assumption sets (SPEC §2.2–2.4).
// Rating thresholds are frozen with the pre-registration; any later change ships as v2 beside v1.

export type Side = "up" | "down"; // up: spot buying squeezes shorts; down: spot selling cascades longs
export type ScenarioId = "cautious" | "central" | "hot";

export type Params = {
  /** share of OI that is hedged (basis, market makers, delta-neutral) and won't liquidate */
  hedged: number;
  /** share of leveraged OI by effective leverage, before truncation at each venue's cap */
  levMix: Record<number, number>;
  /** entry window in days: positions are assumed opened in proportion to volume over it */
  entryDays: number;
  /** CEX depth exponent beyond the ±2% Coingecko reports: D(x) = D2 · (x / 2%)^e */
  depthExp: number;
  /** share of forced liquidation flow that reaches spot (cascade only) */
  alpha: number;
  /** depth resilience: forced flow meets refilled books, so it moves price 1/R as much (cascade only) */
  resilience: number;
  /** positions closer than this to liquidation are assumed topped up or already closed */
  brink: number;
  /** Q, the liquidation amount the spark is quoted for, as a share of leveraged OI per side */
  qShare: number;
  /** assumed max leverage on venues whose bracket table is not loaded (CEX perps) */
  cexCap: number;
  /** v1.4 index path: the most one constituent's price may deviate from the others before the index methodology drops it (an assumption; the sensitivity table moves it) */
  legCap: number;
};

const base = { brink: 0.01, qShare: 0.1, cexCap: 20, resilience: 2 };

export const SCENARIOS: Record<ScenarioId, Params> = {
  cautious: { ...base, legCap: 0.02, hedged: 0.7, levMix: { 2: 0.45, 3: 0.25, 5: 0.18, 10: 0.09, 20: 0.03 }, entryDays: 14, depthExp: 0.8, alpha: 0.4 },
  central: { ...base, legCap: 0.03, hedged: 0.5, levMix: { 2: 0.35, 3: 0.25, 5: 0.2, 10: 0.12, 20: 0.08 }, entryDays: 7, depthExp: 0.5, alpha: 0.6 },
  hot: { ...base, legCap: 0.1, hedged: 0.3, levMix: { 2: 0.2, 3: 0.2, 5: 0.25, 10: 0.2, 20: 0.15 }, entryDays: 3, depthExp: 0.3, alpha: 0.9 },
};

/**
* Per-token hedged share (v1.1, rule narrowed in v1.3). The three scenarios assume one hedged share for every token. That is
 * wrong for the deepest markets, where cash-and-carry, funding farming and market-maker hedges hold a far
 * larger share of open interest than they do in a long-tail memecoin. A market is a "major" when its
 * AGGREGATE open interest is at least $1B (today only SOL). v1.1 and v1.2 also counted a market as major when its
 * summed spot depth was at least $10M; that sum was inflated by unweighted and duplicated books (SOL: $152M against
 * $14.5M for the liquid venues), so v1.3 uses open interest only. This is an assumption, not a measurement: the
 * field guide says so, and the Hot scenario still lets 55% of a major's OI be directional.
 */
export const MAJOR_RULE = { minOi: 1_000_000_000 };
export const MAJOR_HEDGED: Record<ScenarioId, number> = { cautious: 0.85, central: 0.75, hot: 0.55 };
export function isMajor(oiAggregate: number, _depth2?: number) {
  return oiAggregate >= MAJOR_RULE.minOi;
}
/** The scenarios as they apply to one market. */
/**
 * v1.5: the hedged share cannot exceed what the float could hedge. Spot hedges against perp longs need tokens: at most the circulating market cap, so with traced
 * OI of r times the circulating market cap no more than 1/r of it can be hedged on spot (FIGHT: 1.6x, so at most 63%). The cap only binds when OI is large against
 * the float; it is the most lenient reading (every circulating token used as a hedge).
 */
export function floatHedgeCap(marketCap: number | null | undefined, tracedOi: number) {
  return marketCap && marketCap > 0 && tracedOi > 0 ? Math.min(1, marketCap / tracedOi) : 1;
}

export function paramsFor(oi: number, _depth2?: number, hedgeCap = 1): Record<ScenarioId, Params> {
  const major = isMajor(oi);
  const out = {} as Record<ScenarioId, Params>;
  for (const sc of Object.keys(SCENARIOS) as ScenarioId[]) {
    const p = major ? { ...SCENARIOS[sc], hedged: MAJOR_HEDGED[sc] } : SCENARIOS[sc];
    out[sc] = p.hedged > hedgeCap ? { ...p, hedged: hedgeCap } : p;
  }
  return out;
}

export const SCENARIO_LABEL: Record<ScenarioId, string> = { cautious: "Cautious", central: "Central", hot: "Hot" };

export type ClassId = "low" | "moderate" | "high" | "veryhigh" | "extreme";
export const CLASSES: { id: ClassId; label: string; min: number; meaning: string }[] = [
  { id: "low", label: "Low", min: 0, meaning: "Spot spark costs more than twice the liquidations it starts" },
  { id: "moderate", label: "Moderate", min: 0.5, meaning: "About $1 of liquidations per $1 of spot" },
  { id: "high", label: "High", min: 1.5, meaning: "Spot buys liquidations at a discount" },
  { id: "veryhigh", label: "Very High", min: 4, meaning: "One wallet can start a fire" },
  { id: "extreme", label: "Extreme", min: 10, meaning: "A squeeze pays for itself many times over" },
];
export const CLASS_INDEX: Record<ClassId, number> = { low: 0, moderate: 1, high: 2, veryhigh: 3, extreme: 4 };

/** Extreme override: a Solana-only firebreak (no oracle-venue CEX depth) with a small spark */
export const EXTREME_SOLANA_ONLY = { maxSpark: 100_000, minQ: 1_000_000, minCexDepth: 10_000 };

/** "Danger today" counts markets with at least this much leveraged OI per side (Central) */
export const DANGER_TODAY_MIN_LEV_OI = 5_000_000;
/** v1.7: the hero market must also put at least this much leveraged OI inside the move (a market whose Q is a few hundred thousand dollars is not the day's headline) */
export const DANGER_TODAY_MIN_Q = 1_000_000;

/** A rating input older than this greys the market out */
export const STALE_MS = 2 * 3600_000;

/** Age limits per input, by how often the worker refreshes it (an input older than its limit greys the rating). */
export const STALE_BY_SOURCE: Record<string, number> = {
  underlyings: 30 * 60_000, venues: 60 * 60_000, hyperliquid: 60 * 60_000,
  depth: 3 * 3600_000, pools: 3 * 3600_000, jupiter: 3 * 3600_000, prices: 3 * 3600_000,
};

export const MODEL_VERSION = "v1.7";

/** v1.7: an exchange's own open interest (read every 15 minutes for the top markets) replaces the aggregator's figure while it is younger than this */
export const OI_OWN_MAX_AGE_MS = 20 * 60_000;
/** v1.7: the own figure is used only when it is within this ratio of the aggregator's (a different contract convention is never silently adopted) */
export const OI_OWN_SANITY: [number, number] = [0.6, 1.6];
/** v1.7: how many markets the 15-minute fast refresh covers (the hero first, then the highest classes by Q) */
export const FAST_TOP_N = 6;

/** v1.8: Drift open interest (read on-chain, worker/drift.ts) is a Solana-native venue row in traced OI when its decode verifies (exact accounting identity); set false to read and show it without rating on it */
export const DRIFT_IN_RATING = true;
/** v1.8: Drift markets under this one-sided open interest are dust and are not added as a venue row */
export const DRIFT_MIN_OI = 10_000;
