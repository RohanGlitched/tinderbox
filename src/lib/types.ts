// Stored JSON shapes shared by the worker and the web app.
import type { ClassId, Params, ScenarioId, Side } from "./model/params";
import type { MarketInputs } from "./model/model";
import type { Flag } from "./gate";
export type { Flag } from "./gate";

export type SideSummary = {
  side: Side;
  cls: ClassId;
  k: number;
  q: number;
  levOi: number;
  moveQ: number;
  spark: number;
  sparkSolana: number;
  sparkCex: number;
  solanaShare: number;
  firebreak2: number;
  firebreak5: number;
  solana2: number;
  fuelRatio5: number;
  spread: { finalMove: number; burn: number; steps: number; capped: boolean };
  solanaOnlyOverride: boolean;
  /** v1.3: which firebreak set the rating (the worse of the two), and both ks */
  path?: "spot" | "perp" | "index";
  /** v1.4: the index path: k from the cost of moving the venue's index, the venue, and the cheapest door ("all legs" or one constituent, e.g. binance_alpha) */
  kIndex?: number | null;
  sparkIndex?: number | null;
  indexVenue?: string | null;
  indexLeg?: string | null;
  /** v1.5: share of the reported venue index priced from a book or pool; under 0.8 the index result is a lower bound and cannot set the rating */
  indexMeasured?: number | null;
  /** v1.5: the path that set the rating, and whether an index result that is worse is only a lower bound (shown, but not used) */
  pathUsed?: "spot" | "perp" | "index";
  lowerBound?: boolean;
  /** v1.5: k across the reference-price window (the venues' last, mark and index prices) and across the window plus every sensitivity row; spark band is Q divided by those ks */
  kRef?: { lo: number; hi: number } | null;
  kBand?: { lo: number; hi: number } | null;
  sparkBand?: { lo: number; hi: number } | null;
  /** v1.7: the headline is a smoothed snapshot: median k of the last 3 h of rating passes, class held past edges by a 10% margin; the raw reading is kept here */
  smoothing?: { n: number; windowMin: number; rawK: number; rawCls: ClassId; rawSpark: number; rawQ: number; rawSide: Side; from: number | null; held: boolean; pub?: { up: ClassId; down: ClassId } };
  /** v1.7: range of the headline side's k, spark and Q over the last 24 h of rating passes (n points over spanH hours) */
  range24h?: { n: number; spanH: number; k: { lo: number; hi: number }; spark: { lo: number; hi: number }; q: { lo: number; hi: number }; enough?: boolean; minSpanH?: number };
  kSpot?: number;
  kPerp?: number | null;
  sparkPerp?: number | null;
  perpOi?: number | null;
};

export type Slat = {
  coin: string;
  symbol: string;
  name: string;
  image: string;
  oi: number;
  /** the worse side (Central) */
  worst: SideSummary;
  up: Record<ScenarioId, SideSummary>;
  down: Record<ScenarioId, SideSummary>;
  range: { cautious: ClassId; central: ClassId; hot: ClassId };
  book: { up: BookSummary | null; down: BookSummary | null };
  venues: string[];
  stale: string[];
  ages: Record<string, number>;
  sentence: string;
  /** share of the aggregate OI that sits on venues Tinderbox does not scan (counted in the rating, flagged here) */
  /** v1.7: k and class per scenario on the headline side (Cautious, Central, Hot), so a stability line cannot hide a Low-to-Extreme spread */
  /** v1.8: the own reads behind this rating: the exchanges' own open interest in use (oiOwn), each own book's read time, and the age of the Mumbai leg (Binance and Bybit) */
  freshness?: { oiOwn: { venue: string; usd: number; aggregatorUsd: number | null; at: number; ageMin: number }[]; perpBooks: { venue: string; at: number; ageMin: number }[]; spotBooks: { venue: string; pair: string; at: number; ageMin: number }[]; youngestMin: number | null; oldestMin: number | null; indiaLeg: { newestAt: number; ageMin: number; oldestAt: number; oldestAgeMin: number } | null };
  scenarioSpread?: { side: Side; cautious: { k: number; cls: ClassId }; central: { k: number; cls: ClassId }; hot: { k: number; cls: ClassId }; text: string; wide: boolean };
  unscannedShare?: number;
  /** v1.3: the rating uses traced OI (the ten venues we read); the aggregate is context. tracedShare = traced / aggregate */
  tracedOi?: number;
  aggregateOi?: number;
  tracedShare?: number;
  /** v1.3: OI on Solana perp venues (Pacifica, Phoenix, Backpack) and their share of traced OI */
  solanaPerp?: { oi: number; share: number; venues: { id: string; name: string; oi: number }[]; /** v1.4: Jupiter Perps long and short OI read from the pool's custody accounts (mainnet, read-only) */ jupiter?: { longOi: number; shortOi: number; at: number } | null };
  /** v1.3: long/short skew was measured (source) or assumed 50/50 */
  skew?: { measured: boolean; longShare: number | null; source: string | null };
  /** v1.4: circulating float. OI over market cap and over 24 h volume (Coingecko), traced and aggregate */
  float?: FloatInfo | null;
  /** v1.4: set when the aggregate OI sums more than one Coingecko underlying (BONK + 1000BONK), with the parts */
  mergeNote?: string | null;
  /** v1.4: the class on the liquid set only (de-duplicated books on exchanges with trust score 9 or more), published beside the headline */
  liquid?: { cls: ClassId; k: number; up2: number; down2: number; worseThanHeadline: boolean } | null;
  /** v1.4: traced coverage and the floor under which a market is not rated */
  coverage?: { tracedShare: number; floor: number; rated: boolean };
  /** sanity-gate findings, each with a reason; empty means nothing was flagged */
  flags?: Flag[];
  /** v1.6: the hero sentence with its basis and data ages, class stability, the venue-correct cap, Solana fuel, footnotes */
  v16?: {
    hero: import("./v16").Hero; classStability: import("./v16").ClassStability; capView: import("./v16").CapView; solanaFuel: import("./v16").SolanaFuel;
    footnotes: import("./v16").Footnote[]; conventionNote: string;
  };
  /** true when a blocking flag applies: the market is shown as Cannot rate, not counted, not committed, not scored */
  cannotRate?: boolean;
};

export type FloatInfo = {
  marketCap: number | null; fdv: number | null; circulating: number | null; volume24h: number | null;
  /** traced OI divided by circulating market cap, and the aggregate OI divided by it */
  oiToMcap: number | null; oiToMcapAggregate: number | null;
  /** v1.5: the most spot can hedge (circulating market cap / traced OI, at most 1); the hedged share of every scenario is capped at it */
  hedgeCap?: number;
  /** traced OI divided by Coingecko's 24 h volume for the coin (all markets) */
  oiToVolume: number | null;
  at: number | null;
};

export type BookSummary = { levOi: number; q: number; moveQ: number; spark: number; k: number; cls: ClassId };

export type Board = {
  version: string;
  at: number;
  scanAt: number;
  ladderAt: { min: number; max: number };
  danger: { cls: ClassId; coin: string; symbol: string; side: Side; sentence: string; rule?: string } | null;
  counts: Record<ClassId, number>;
  slats: Slat[];
  excluded: { id: string; symbol: string; oi: number; reason: string }[];
  folds: string[];
  hlConvention: { n: number; median: number; p10: number; p90: number; at: number };
  calibration: CalibrationSummary;
  merkle: { root: string; leaves: { coin: string; hash: string }[] };
  callsToday: Record<string, number>;
  /** v1.6: how the wording of Q was checked against realised liquidations (docs/LIQ-CHECK.md); null until scripts/liq-check.ts has run */
  liqCheck?: import("./v16").LiqCheckSummary | null;
  /** v1.6: the no-model baseline ranking beside k, the door that sets each rating, and why no market rates Low */
  baselineCheck?: import("./v16").BaselineCheck;
  /** v1.7: BTC and ETH rated by the same function as reference anchors, outside the ranking, the counts, the hero and the sealed root */
  anchors?: { coin: string; symbol: string; name: string; image: string; cls: ClassId; k: number; q: number; spark: number; moveQ: number; levOi: number; side: Side; oi: number; held?: boolean; heldReason?: string | null; rawCls?: ClassId; cannotRate: boolean; reasons: string[]; at: number; label: string }[];
  /** markets the gate refused to rate, with every reason */
  unrated?: { coin: string; symbol: string; reasons: string[] }[];
};

export type Wind = {
  oiChange1hPct: number | null;
  oiChange24hPct: number | null;
  /** funding as Coingecko reports it for each venue (percent per that venue's funding interval) */
  venueFunding: { id: string; name: string; ratePct: number }[];
  /** Hyperliquid's own funding, per hour, as a percent */
  hlFundingHourlyPct: number | null;
  note: string;
};

export type CalRow = { side: Side; usd: number; model: number; jup: number; err: number };
export type CalEntry = { coin: string; symbol: string; at: number; dominant: string; cpmmShare: number; perSide: number; rows: CalRow[] };
export type CalibrationSummary = {
  sweeps: number;
  entries: number;
  maeAll: number;
  maeTo250k: number;
  byToken: { coin: string; symbol: string; dominant: string; cpmmShare: number; mae: number; bias: number; n: number }[];
  byType: { type: string; mae: number; bias: number; n: number }[];
  bySize: { usd: number; mae: number; bias: number; n: number }[];
  /** v1.4: the same error (rungs up to $250k) for each sweep hour, in total and by pool type, so a reader sees whether the figure is stable across hours */
  byHour?: { hour: number; entries: number; mae: number; bias: number; byType: { type: string; mae: number; n: number }[] }[];
};

export type MarketFile = {
  version: string;
  at: number;
  /** the scenarios as applied to this market (per-token hedged share), what the rating used */
  params?: Record<ScenarioId, Params>;
  coin: string;
  symbol: string;
  name: string;
  image: string;
  mint: string;
  mintInfo: { decimals: number; mintAuthority: string | null; freezeAuthority: string | null; supply: string; program: string } | null;
  inputs: MarketInputs;
  slat: Slat;
  underlying: { oi: number; oiCh1h: number | null; oiCh24h: number | null; funding: number | null; volume: number | null; price: number; parts: { id: string; oi: number; multiplier: number }[]; at: number };
  venues: { id: string; name: string; oi: number; maxLev: number | null; solana: boolean; funding: number | null; symbols: string[]; /** v1.5: the venue's last price and index price from the 15-minute derivatives read (not set for folded underlyings quoted per 1000) */ px?: number | null; idx?: number | null; maxLevSource?: string | null; /** R5 (v1.7): the exchange's own open interest in dollars from the 15-minute fast job (top markets only); it replaces oi while under 20 minutes old, oiCg keeps the aggregator's figure */ oiOwn?: { usd: number; at: number } | null; oiCg?: number | null }[];
  depth: {
    venues: { id: string; name: string; pair: string; up: number; down: number; volumeUsd: number; spreadPct: number | null; lastFetch: string; oracleSet?: boolean; trust?: number | null; weight?: number; dupOf?: string | null; dedup?: string | null; capped?: boolean; own?: { up: number; down: number; reachedUp: boolean; reachedDown: boolean; at: number } | null; cgUp?: number; cgDown?: number; checked?: "own book" | "own book (lower bound)" | null }[];
    /** v1.3: deduplicated, trust-weighted sum over the usable CEX spot books (what the rating uses) */
    up: number; down: number; at: number;
    /** the same sum over Hyperliquid's oracle venue set only (the old rule, kept as an ablation) */
    oracleUp?: number; oracleDown?: number;
    /** v1.3: the plain sum of every usable book (v1.2) and the deduplicated books on exchanges with trust score 9 or more */
    rawUp?: number; rawDown?: number; liquidUp?: number; liquidDown?: number; duplicates?: number;
    /** how many spot tickers Coingecko lists, how many were usable, and whether Binance lists spot */
    listed?: number; usable?: number; binanceSpot?: boolean;
  };
  pools: { address: string; name: string; dex: string; type: string; reserveUsd: number; vol24: number }[];
  ladder: { at: number; source: string; buy: { usd: number; impact: number; route: string[] }[]; sell: { usd: number; impact: number; route: string[] }[]; errors: string[] } | null;
  hl: { coin: string; maxLev: number; oiApiUsd: number; oiCgUsd: number | null; markPx: number; oraclePx: number; funding: number; at: number } | null;
  ablations: { label: string; up: { cls: ClassId; k: number }; down: { cls: ClassId; k: number } }[];
  oiCap: {
    targetK: number; cap: number | null; capCautious: number | null; capHot: number | null; tracedOi: number; aggregateOi: number; current: number; basis: string;
    /** v1.4: no cap is needed when the worse side already rates at or under the target (Low markets): cap is then null */
    noCapNeeded?: boolean;
    /** v1.4: the cap split by venue, in proportion to each venue's traced OI (a per-venue limit needs its own leverage tier and fee data; this is the share, not the tier) */
    perVenue?: { id: string; name: string; oi: number; share: number; cap: number | null }[];
    /** v1.4: lowest and highest cap over the three scenarios and every sensitivity row, null when no cap is needed in that row */
    band?: { low: number | null; high: number | null; rows: number; saturated: number };
  };
  /** v1.4: float (circulating market cap, 24 h volume) and the OI ratios */
  float?: FloatInfo | null;
  /** v1.5: the reference price (median of the venues' last, index and mark prices and Coingecko's), its window, and what went into it */
  reference?: { price: number; lo: number; hi: number; n: number; coingeckoPrice: number; method: string; parts: { src: string; px: number; at: number }[] } | null;
  /** v1.4: the index path per venue: legs, weights and the cost of moving the mark */
  indexPath?: {
    venue: string; oi: number; unmeasured: number;
    legs: { id: string; name: string; w: number; kind: "cex" | "chain" | "dex" | "perp"; up2: number | null; down2: number | null }[];
    /** v1.5: share of the index weight that is priced; under 0.8 the venue's index result is a lower bound */
    measured?: number;
    lowerBound?: boolean;
    up: { spark: number; k: number; door: string; chainShare: number; moveQ: number } | null;
    down: { spark: number; k: number; door: string; chainShare: number; moveQ: number } | null;
  }[];
  /** v1.4: depth hygiene summary (what was dropped and why) */
  hygiene?: { duplicates: number; capped: number; capShare: number; weakShare: { up: number; down: number }; liquidUp: number; liquidDown: number };
  /** v1.3: perp books of the venues we can read (the second firebreak) */
  perp?: { venues: { id: string; name: string; oi: number; up2: number; down2: number; reach: number; at: number }[]; oi: number; up2: number; down2: number } | null;
  /** v1.3: measured positioning where public */
  ls?: StoredLs | null;
  /** v1.3: each perp venue's index constituents where public, with the spot depth on those venues */
  index?: { venue: string; constituents: { exchange: string; weight: number }[]; depthUp: number; depthDown: number }[];
  /** v1.3: where the class flips when an assumption moves */
  sensitivity?: SensitivityRow[];
  fuelBands: { up: number[]; down: number[] };
  /** Wind: context only, never part of the rating. Funding is per venue, in each venue's own interval, because the aggregate figure from Coingecko mixes intervals. */
  wind?: Wind;
  calibration: CalEntry | null;
  folds: string[];
  timestamps: Record<string, number>;
};

export type StoredLs = {
  at: number;
  /** share of long positions among top traders, by source (Binance top-trader positions, Gate top-trader sizes) */
  topPositionsLong: Record<string, number>;
  /** share of accounts that are long, by source */
  accountsLong: Record<string, number>;
};
export type SensitivityRow = { group: string; label: string; up: { cls: ClassId; k: number; spark?: number }; down: { cls: ClassId; k: number; spark?: number }; flips: boolean };
