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

export type FlagCode =
  | "no_firebreak_evidence" | "no_spot_listing" | "few_spot_venues" | "perp_only_on_binance" | "depth_thin_vs_oi" | "depth_implausible"
  | "price_mismatch" | "price_gap" | "solana_route_exhausted" | "solana_only_firebreak" | "phantom_pool_dropped"
  | "oi_mostly_unscanned" | "oi_unattributed" | "stale_input" | "no_oi" | "ladder_errors";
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
  unscannedWarn: 0.5,
  /** this share of aggregate OI or more cannot be traced to any venue we read: block */
  unscannedBlock: 0.9,
};

const usd = (x: number) => (x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `$${(x / 1e3).toFixed(1)}k` : `$${Math.round(x)}`);

export function gateMarket(s: StoredInputs, c: StoredCurves | null, worst: SideSummary, now: number, unscannedShare: number): Flag[] {
  const f: Flag[] = [];
  const oi = s.underlying.oi;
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
  if (binancePerp && s.depth.binanceSpot === false) f.push({ code: "perp_only_on_binance", severity: "info", message: `Binance lists the perp (${usd(binancePerp.oi)} OI) but no spot market, so its index is built from other venues; those are the books counted.` });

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

  // --- price agreement (wrong mint, dead pool, wrong oracle)
  if (c?.buy.length && s.mintInfo?.decimals != null && s.underlying.price > 0) {
    const ref = c.buy.find((b) => b.usd === 100) ?? c.buy[0];
    const jp = ref.usd / (ref.out / 10 ** s.mintInfo.decimals);
    const gap = (jp / s.underlying.price - 1) * 100;
    if (Number.isFinite(gap)) {
      if (Math.abs(gap) > GATE.priceBlockPct) f.push({ code: "price_mismatch", severity: "block", message: `Jupiter prices the token ${gap.toFixed(1)}% away from Coingecko: the mint, the pool data or the price feed is wrong.` });
      else if (Math.abs(gap) > GATE.priceWarnPct) f.push({ code: "price_gap", severity: "warn", message: `Jupiter's price is ${gap.toFixed(1)}% from Coingecko's.` });
    }
  }

  if (unscannedShare >= GATE.unscannedBlock) f.push({ code: "oi_unattributed", severity: "block", message: `${Math.round(unscannedShare * 100)}% of the aggregate open interest (${usd(oi)}) cannot be traced to any of the ten venues we read (${usd(s.venues.reduce((a, v) => a + v.oi, 0))} can). The rating would rest on OI we cannot verify.` });
  else if (unscannedShare > GATE.unscannedWarn) f.push({ code: "oi_mostly_unscanned", severity: "warn", message: `${Math.round(unscannedShare * 100)}% of the open interest sits on venues Tinderbox does not scan; it is counted, but its leverage and entry mix are assumed.` });

  // --- stale inputs: past the limit the rating is greyed; far past it, it is not made
  const ages: Record<string, number> = { underlyings: s.underlying.at, venues: s.venuesAt, depth: s.depth.at, pools: s.poolsAt, prices: s.chartAt, ...(c ? { jupiter: c.at } : {}), ...(s.hl ? { hyperliquid: s.hl.at } : {}) };
  for (const [k, t] of Object.entries(ages)) {
    const limit = STALE_BY_SOURCE[k] ?? STALE_MS, age = now - t;
    if (age > limit) f.push({ code: "stale_input", severity: age > limit * GATE.staleBlockFactor ? "block" : "warn", message: `${k} is ${age < 2 * 3600_000 ? Math.round(age / 60_000) + " minutes" : Math.round(age / 3600_000) + " hours"} old (limit ${limit >= 3600_000 ? limit / 3600_000 + " h" : limit / 60_000 + " min"}).` });
  }
  return f;
}

export const cannotRate = (flags: Flag[]) => flags.some((x) => x.severity === "block");
