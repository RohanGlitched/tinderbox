// Sanity gate on every rating. Checks the inputs and the output for things that make a number
// untrustworthy and returns each as a flag with a reason. Nothing is rated silently:
//  - "block": the market is listed as Cannot rate (kept on the board, left out of the counts, the
//    Danger-today line and the Merkle leaves, so it is never scored);
//  - "warn":  rated, with the reason shown beside the rating;
//  - "info":  rated, context for a reader.
// Pure: used by buildMarket on stored inputs, so reproduce-board recomputes it too.
import type { StoredCurves, StoredInputs } from "./build";
import type { SideSummary } from "./types";
import { STALE_BY_SOURCE, STALE_MS } from "./model/params";
import { COVERAGE_FLOOR, tracedOiOf } from "./oi";

export type FlagCode =
  | "no_firebreak_evidence" | "no_spot_listing" | "few_spot_venues" | "perp_only_on_binance" | "depth_thin_vs_oi" | "depth_implausible"
  | "price_mismatch" | "price_gap" | "solana_route_exhausted" | "solana_only_firebreak" | "phantom_pool_dropped"
  | "oi_mostly_unscanned" | "coverage_below_floor" | "oi_unattributed" | "stale_input" | "no_oi" | "ladder_errors" | "perp_books_missing" | "skew_assumed" | "depth_deduplicated" | "price_stale";
export type Flag = { code: FlagCode; severity: "block" | "warn" | "info"; message: string };

export const GATE = {
  /** fewer usable spot books than this: warn */
  minSpotVenues: 3,
  /** total +-2% depth (CEX + Solana) as a share of aggregate OI: below warn, below block */
  thinWarn: 5e-4,
  thinBlock: 2e-5,
  /** Jupiter price vs Coingecko price */
  priceWarnPct: 5,
  priceBlockPct: 15,
  /** an input this many times past its age limit blocks the rating */
  staleBlockFactor: 4,
  /** v1.3: the rating uses traced OI, so an untraced share is context, not a block; above this it is flagged as a warning */
  unscannedWarn: 0.5,
  /** kept for the docs page: nothing is blocked for an untraced share any more; only a market with no traced OI at all cannot be rated (no_oi) */
  unscannedBlock: 1,
};

const usd = (x: number) => (x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `$${(x / 1e3).toFixed(1)}k` : `$${Math.round(x)}`);

export function gateMarket(s: StoredInputs, c: StoredCurves | null, worst: SideSummary, now: number, unscannedShare: number): Flag[] {
  const f: Flag[] = [];
  const oi = tracedOiOf(s.venues, s.underlying.oi); // traced OI, what the rating uses
  if (!(oi > 0)) f.push({ code: "no_oi", severity: "block", message: "No open interest reported, so there is nothing to rate." });

  // --- spot listing and venue count
  const usable = s.depth.usable ?? s.depth.venues.length;
  const listed = s.depth.listed ?? usable;
  const hasLadder = Boolean(c && c.buy.length);
  if (usable === 0 && listed === 0) f.push({ code: "no_spot_listing", severity: hasLadder ? "warn" : "block", message: "No centralised spot book is listed for this token; the firebreak is Solana DEX liquidity only." });
  else if (usable === 0) f.push({ code: "no_spot_listing", severity: hasLadder ? "warn" : "block", message: `${listed} spot tickers are listed but none is usable (anomalous, stale or under $5k of daily volume); the firebreak is Solana DEX liquidity only.` });
  else if (usable < GATE.minSpotVenues) f.push({ code: "few_spot_venues", severity: "warn", message: `Only ${usable} usable spot book${usable === 1 ? "" : "s"} (${s.depth.venues.map((v) => v.name).join(", ")}); the spot firebreak rests on little.` });
  if (!hasLadder && usable === 0) f.push({ code: "no_firebreak_evidence", severity: "block", message: "No spot depth and no Jupiter ladder: the firebreak cannot be measured." });
  const binancePerp = s.venues.find((v) => v.id === "binance_futures" && v.oi > 0);
  if (binancePerp && s.depth.binanceSpot === false) f.push({ code: "perp_only_on_binance", severity: "info", message: `Binance lists the perp (${usd(binancePerp.oi)} OI) but no spot market, so its index is built from other exchanges' spot books and an on-chain leg. v1.4 rates that index path (the cost of moving the constituents, weighted as the venue publishes them) beside the spot and perp paths.` });

  // --- plausibility of depth against open interest
  const f2 = worst.firebreak2;
  const ratio = oi > 0 ? f2 / oi : 1;
  if (oi > 0 && ratio < GATE.thinBlock) f.push({ code: "depth_implausible", severity: "block", message: `Depth for a 2% move is ${usd(f2)} against ${usd(oi)} of OI (${(ratio * 100).toFixed(4)}%): too thin to be a measurement, more likely missing data.` });
  else if (oi > 0 && ratio < GATE.thinWarn) f.push({ code: "depth_thin_vs_oi", severity: "warn", message: `Depth for a 2% move is ${usd(f2)} against ${usd(oi)} of OI (${(ratio * 100).toFixed(3)}%): very thin; check the books before relying on the class.` });

  // --- Solana leg
  if (c) {
    const noRoute = c.errors.filter((e) => / 400 /.test(e)).map((e) => Number(e.split(" ")[1].replace(":", ""))).filter(Number.isFinite);
    if (noRoute.length) {
      const first = Math.min(...noRoute);
      f.push({ code: "solana_route_exhausted", severity: first <= 10_000 ? "warn" : "info", message: `Jupiter finds no route above ${usd(first - 1 > 0 ? first : 0)} on at least one side: Solana liquidity is exhausted at that size.` });
    }
    const hard = c.errors.filter((e) => !/ 400 /.test(e));
    if (hard.length >= 4) f.push({ code: "ladder_errors", severity: "warn", message: `${hard.length} Jupiter quotes failed for reasons other than "no route" (${hard[0].slice(0, 60)}).` });
  }
  if (worst.solanaOnlyOverride) f.push({ code: "solana_only_firebreak", severity: "info", message: `Oracle-venue spot depth on this side is under $10k, so the firebreak is read from Solana alone (the Extreme override).` });
  const dropped = (s as unknown as { poolsDropped?: unknown[] }).poolsDropped;
  if (dropped?.length) f.push({ code: "phantom_pool_dropped", severity: "info", message: `${dropped.length} pool${dropped.length === 1 ? "" : "s"} with an implausible reserve (over $20M on under 0.1% daily turnover) ${dropped.length === 1 ? "was" : "were"} dropped from the pool data.` });

  // --- price agreement (wrong mint, dead pool, wrong oracle). v1.3: the Jupiter ladder price is compared with Coingecko's price AT THE
  // TIME OF THE SWEEP (stored with the ladder), not with the live price an hour later; a ladder without that stamp is compared only if it is under 15 minutes old.
  if (c && s.underlying.price > 0) {
    let gap: number | null = null;
    if (c.jupPrice && c.refPrice) gap = (c.jupPrice / c.refPrice - 1) * 100;
    else if (c.buy.length && s.mintInfo?.decimals != null && now - c.at < 15 * 60_000) {
      const ref = c.buy.find((x) => x.usd === 100) ?? c.buy[0];
      gap = (ref.usd / (ref.out / 10 ** s.mintInfo.decimals) / s.underlying.price - 1) * 100;
    }
    if (gap != null && Number.isFinite(gap)) {
      if (Math.abs(gap) > GATE.priceBlockPct) f.push({ code: "price_mismatch", severity: "block", message: `Jupiter prices the token ${gap.toFixed(1)}% away from Coingecko's price at the same time: the mint, the pool data or the price feed is wrong.` });
      else if (Math.abs(gap) > GATE.priceWarnPct) f.push({ code: "price_gap", severity: "warn", message: `Jupiter's price is ${gap.toFixed(1)}% from Coingecko's at the time of the Jupiter sweep.` });
    }
  }

  // --- perp books, measured positioning, duplicate books (v1.3 inputs)
  if (!s.perp?.books?.length && !(s.book && s.book.up.length)) f.push({ code: "perp_books_missing", severity: "info", message: "No perp order book was read for this market, so the rating rests on the spot firebreak alone." });
  if (!(Object.keys(s.ls?.topPositionsLong ?? {}).length)) f.push({ code: "skew_assumed", severity: "info", message: "Long and short positioning is not available from a public API for this market: the long/short split is assumed even." });
  if ((s.depth.duplicates ?? 0) > 0) f.push({ code: "depth_deduplicated", severity: "info", message: `${s.depth.duplicates} spot book${s.depth.duplicates === 1 ? "" : "s"} counted once because they repeat another listing's book (white-label copies).` });

  if (oi > 0 && s.underlying.oi > 0 && oi / s.underlying.oi < COVERAGE_FLOOR) f.push({ code: "coverage_below_floor", severity: "block", message: `Only ${Math.round((oi / s.underlying.oi) * 100)}% of the open interest (${usd(oi)} of ${usd(s.underlying.oi)}) sits on venues Tinderbox reads. Under ${Math.round(COVERAGE_FLOOR * 100)}% a rating would rest on a sliver, so none is made: the market stays on the board as Cannot rate.` });
  else if (oi > 0 && unscannedShare > GATE.unscannedWarn) f.push({ code: "oi_mostly_unscanned", severity: "warn", message: `${Math.round(unscannedShare * 100)}% of the aggregate open interest (${usd(s.underlying.oi)}) cannot be traced to a venue Tinderbox reads. The rating uses the ${usd(oi)} it can trace; the rest is shown as context, and the true fuel may be larger.` });

  // --- stale inputs: past the limit the rating is greyed; far past it, it is not made
  const ages: Record<string, number> = { underlyings: s.underlying.at, venues: s.venuesAt, depth: s.depth.at, pools: s.poolsAt, prices: s.chartAt, ...(c ? { jupiter: c.at } : {}), ...(s.hl ? { hyperliquid: s.hl.at } : {}) };
  for (const [k, t] of Object.entries(ages)) {
    const limit = STALE_BY_SOURCE[k] ?? STALE_MS, age = now - t;
    if (age > limit) f.push({ code: "stale_input", severity: age > limit * GATE.staleBlockFactor ? "block" : "warn", message: `${k} is ${age < 2 * 3600_000 ? Math.round(age / 60_000) + " minutes" : Math.round(age / 3600_000) + " hours"} old (limit ${limit >= 3600_000 ? limit / 3600_000 + " h" : limit / 60_000 + " min"}).` });
  }
  return f;
}

export const cannotRate = (flags: Flag[]) => flags.some((x) => x.severity === "block");
