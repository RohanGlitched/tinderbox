// Pure helpers for the live example wallet (a mainnet wallet with an open Jupiter Perps position, refreshed by worker/example-wallet.ts).
import type { PositionRow } from "./position";
import type { HlPositionRow } from "./hl-position";

export const EXAMPLE_WALLET_KEY = "solana/example-wallet.json";
/** a Hyperliquid address with an open position in a Tinderbox-rated coin, picked by worker/example-hl.ts */
export const EXAMPLE_HL_KEY = "hyperliquid/example-wallet.json";
/** positions below this are dust, above the cap are whales: the example should look like an ordinary trader */
export const MIN_SIZE_USD = 1_000;
export const WHALE_USD = 50_000;

export type Candidate = { owner: string; sizeUsd: number; side: "long" | "short" };
export type ExampleWallet = {
  wallet: string;
  picked: number;
  positions: { market: string; side: "long" | "short"; sizeUsd: number; leverage: number; entryPrice: number; liquidationPrice: number; rated: boolean }[];
  message: string;
  checkedAt: number;
};

/** Candidates ordered best first: largest inside [MIN_SIZE_USD, WHALE_USD], then anything else open (smaller first, then whales, smallest first). */
export function rankCandidates(rows: Candidate[]): Candidate[] {
  const best = new Map<string, Candidate>();
  for (const r of rows) {
    if (!(r.sizeUsd > 0)) continue;
    const have = best.get(r.owner);
    if (!have || r.sizeUsd > have.sizeUsd) best.set(r.owner, r);
  }
  const all = [...best.values()];
  const modest = all.filter((r) => r.sizeUsd >= MIN_SIZE_USD && r.sizeUsd <= WHALE_USD).sort((a, b) => b.sizeUsd - a.sizeUsd);
  const small = all.filter((r) => r.sizeUsd < MIN_SIZE_USD).sort((a, b) => b.sizeUsd - a.sizeUsd);
  const whales = all.filter((r) => r.sizeUsd > WHALE_USD).sort((a, b) => a.sizeUsd - b.sizeUsd);
  return [...modest, ...small, ...whales];
}

export function summarisePositions(rows: (PositionRow | HlPositionRow)[]): ExampleWallet["positions"] {
  return rows.map((p) => ({ market: p.market, side: p.side, sizeUsd: p.sizeUsd, leverage: p.leverage, entryPrice: p.entryPrice, liquidationPrice: p.liquidationPrice ?? 0, rated: p.tinderbox.rated }));
}

/** Hyperliquid candidates: ordered best first, only accounts with a position in a RATED coin, modest size (the same size rule as the Jupiter example). */
export type HlCandidate = { address: string; sizeUsd: number; ratedSizeUsd: number };
export function rankHlCandidates(rows: HlCandidate[]): HlCandidate[] {
  const modest = rows.filter((r) => r.ratedSizeUsd >= MIN_SIZE_USD && r.ratedSizeUsd <= WHALE_USD).sort((a, b) => b.ratedSizeUsd - a.ratedSizeUsd);
  const rest = rows.filter((r) => r.ratedSizeUsd > 0 && !(r.ratedSizeUsd >= MIN_SIZE_USD && r.ratedSizeUsd <= WHALE_USD)).sort((a, b) => a.ratedSizeUsd - b.ratedSizeUsd);
  return [...modest, ...rest];
}
