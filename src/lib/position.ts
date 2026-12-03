// "Your position": a wallet's open Jupiter Perpetuals positions, read from Solana mainnet (read-only), each with its
// liquidation price (the program's own rule, with the custody's live fees, borrow rate and max leverage) and, for markets
// Tinderbox rates, the spot it would take to push the price there on Tinderbox's own firebreak curve.
// Server-only: called from /api/v1/position (CDN-cached per wallet), never from pages.
import { getMarket } from "./data";
import { firebreak, fuelAt, fuelMap, xMaxFor } from "./model/model";
import { CLASSES, paramsFor, type ClassId } from "./model/params";
import type { MarketFile } from "./types";
import {
  JLP_POOL, PERPS_PROGRAM, isAddress, liquidationOf, readPerpsState, symbolOf, usd6, walletPositions,
  type Custody, type Position, type PerpsState,
} from "./sources/jupperps";

/** Tinderbox's spot depth is measured to here (Coingecko's +-2% books; the Jupiter ladder stops at its $1M rung, closer in) */
export const MEASURED_TO = 0.02;

export class PositionError extends Error {
  constructor(readonly status: 400 | 502, message: string, readonly help?: Record<string, unknown>) {
    super(message);
  }
}

export type SpotToReach = {
  /** USD of spot (selling for a long, buying for a short) the Central firebreak needs to move the price to the liquidation price */
  usd: number | null;
  /** measured: inside the measured +-2%; extrapolated: beyond it, on the model's extrapolation; beyond: past the end of the curve */
  basis: "measured" | "extrapolated" | "beyond";
  measuredTo: number;
  /** firebreak at the edge of the measured span (what "more than $X" refers to) */
  measuredUsd: number;
  text: string;
};

export type TinderboxView =
  | {
      rated: true;
      coin: string; symbol: string; side: "up" | "down"; scenario: "central";
      class: ClassId; classLabel: string; k: number; spark: number; q: number; moveQ: number;
      ratedAt: number; version: string; referencePrice: number;
      spotToReach: SpotToReach;
      /** the model's estimate of other leveraged positions (all venues it traces) liquidated on the way to your price */
      fuelBefore: number;
      /** true when the market's Spark@Q move comes before your liquidation price */
      sparkFirst: boolean;
      sentence: string;
    }
  | { rated: false; reason: string };

export type PositionRow = {
  /** v1.6: which venue the position is on (the same rows are returned for a Hyperliquid address, see hl-position.ts) */
  venue: "jupiter-perps";
  address: string;
  market: string;
  side: "long" | "short";
  collateralToken: string;
  sizeUsd: number; collateralUsd: number; leverage: number;
  entryPrice: number; markPrice: number | null; markSource: string | null; markAt: number | null;
  liquidationPrice: number;
  /** distance from the mark to the liquidation price as a fraction (always >= 0 unless pastLiquidation) */
  move: number | null;
  direction: "down" | "up";
  pastLiquidation: boolean;
  pnlUsd: number | null;
  fees: { closeFeeUsd: number; borrowFeeUsd: number; closeFeeBps: number; priceImpactFeeBps: number };
  maxLeverage: number;
  /** size / max leverage: the collateral left at liquidation */
  maintenanceUsd: number;
  maxLossUsd: number;
  openedAt: number; updatedAt: number;
  tinderbox: TinderboxView;
  sentence: string;
};

export type PositionResponse = {
  wallet: string;
  chain: "solana";
  at: number;
  slot: number | null;
  program: string;
  pool: string;
  positions: PositionRow[];
  message: string;
  method: typeof METHOD;
  attribution: string;
};

export const METHOD = {
  liquidation:
    "Jupiter Perpetuals rule, with the custody's live parameters: closeFee = size x (decreasePositionBps + ceil(size x 10000 / tradeImpactFeeScalar)) / 10000; borrowFee = (cumulative interest of the collateral custody now - the position's snapshot) x size; the position is liquidated when collateral - loss = size / maxLeverage + closeFee + borrowFee, so priceDiff = |size/maxLeverage + fees - collateral| x entry / size, below entry for a long and above for a short.",
  spotToReach:
    "Tinderbox's Central firebreak for the side that hurts the position (selling for a long, buying for a short): CEX spot depth at +-2% from Coingecko, extended by (move/2%)^e, plus the Jupiter quote-ladder curve, as rated on the market page. The move is measured from Jupiter's oracle price now.",
  assumptions: [
    "Borrow fees are accrued to now at the current hourly rate; they keep growing while the position is open, so the liquidation price drifts toward the mark over time.",
    "Jupiter's price-impact buffer (an extra fee when one side dominates) is not included; it can only move the liquidation price closer.",
    "The liquidation price is where the keeper may close the position; it closes at the oracle price, not at a fill on a book.",
    "Spot past +-2% is an extrapolation of measured depth, not a measurement; it is labelled so.",
    "Tinderbox's curve is the market as a whole, the spot needed on every venue together; one trade on one venue moves its own venue further.",
  ],
} as const;

const ATTRIBUTION = "Positions read from Solana mainnet (Jupiter Perpetuals program, read-only). Market ratings: Tinderbox, data provided by Coingecko (https://www.coingecko.com/en/api).";

export const money = (x: number) => {
  const a = Math.abs(x);
  if (a >= 1e9) return `$${(x / 1e9).toFixed(a >= 1e10 ? 0 : 1)}B`;
  if (a >= 1e6) return `$${(x / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
  if (a >= 1e3) return `$${Math.round(x / 1e3)}k`;
  return `$${Math.round(x)}`;
};
export const price = (x: number) => (x >= 1000 ? `$${x.toLocaleString("en-US", { maximumFractionDigits: 0 })}` : x >= 0.01 ? `$${x.toFixed(x >= 1 ? 2 : 6)}` : x > 0 ? `$${x.toFixed(Math.min(14, Math.ceil(-Math.log10(x)) + 2))}` : "$0");
export const pctTxt = (x: number) => `${(x * 100).toFixed(x < 0.1 ? 2 : 1)}%`;
export const r2 = (x: number) => Math.round(x * 100) / 100;
export const r6 = (x: number) => Math.round(x * 1e6) / 1e6;

/** Spot needed to move a rated market by `move` on the side that hurts the position, on the Central firebreak. */
export function spotToReach(m: Pick<MarketFile, "inputs" | "params" | "underlying" | "symbol">, side: "up" | "down", move: number): SpotToReach & { fuelBefore: number } {
  const p = m.params?.central ?? paramsFor(m.inputs.oiAggregate ?? m.underlying?.oi ?? m.inputs.oi).central;
  const F = firebreak(m.inputs, side, p, "spot");
  const measuredUsd = F(MEASURED_TO);
  const xMax = xMaxFor(side);
  const f = fuelMap(m.inputs, side, p);
  const fuelBefore = fuelAt(f, Math.min(move, xMax));
  const act = side === "down" ? "selling" : "buying";
  if (move > xMax) {
    return { usd: null, basis: "beyond", measuredTo: MEASURED_TO, measuredUsd, fuelBefore, text: `beyond the measured curve (more than ${money(measuredUsd)} of spot ${act}; the curve ends at ${side === "down" ? "-" : "+"}${pctTxt(xMax)})` };
  }
  const usd = F(move);
  if (move <= MEASURED_TO) return { usd, basis: "measured", measuredTo: MEASURED_TO, measuredUsd, fuelBefore, text: `about ${money(usd)} of spot ${act}` };
  return { usd, basis: "extrapolated", measuredTo: MEASURED_TO, measuredUsd, fuelBefore, text: `beyond the measured curve (more than ${money(measuredUsd)} of spot ${act}); the model's extrapolation puts it at about ${money(usd)}` };
}

export function tinderboxFor(m: MarketFile | null, sym: string, mint: string, side: "up" | "down", move: number | null): TinderboxView {
  if (!m || m.mint !== mint) return { rated: false, reason: `${sym} is not rated by Tinderbox (it rates perps on Solana-native tokens; ${sym} on Jupiter is a bridged asset)` };
  if (m.slat.cannotRate) return { rated: false, reason: `Tinderbox lists ${m.symbol} but cannot rate it today: ${(m.slat.flags ?? []).filter((f) => f.severity === "block").map((f) => f.message).join("; ") || "a blocking check failed"}` };
  const s = m.slat[side].central;
  const label = CLASSES.find((c) => c.id === s.cls)?.label ?? s.cls;
  const reach = spotToReach(m, side, Math.max(move ?? 0, 0));
  const act = side === "down" ? "selling" : "buying";
  const who = side === "down" ? "long" : "short";
  const sparkFirst = move != null && s.moveQ < move;
  const sign = side === "down" ? "-" : "+";
  const sentence =
    `${m.symbol} rates ${label} on the ${side === "down" ? "sell" : "buy"} side (Central): ${money(s.spark)} of spot ${act} puts ${money(s.q)} of leveraged ${who}s inside the liquidation range at ${sign}${pctTxt(s.moveQ)}.` +
    (move == null ? "" : sparkFirst ? ` That move is closer than your liquidation price.` : ` Your liquidation price is closer than that move.`);
  return {
    rated: true, coin: m.coin, symbol: m.symbol, side, scenario: "central", class: s.cls, classLabel: label, k: s.k, spark: s.spark, q: s.q, moveQ: s.moveQ,
    ratedAt: m.at, version: m.version, referencePrice: m.inputs.price,
    spotToReach: { usd: reach.usd == null ? null : Math.round(reach.usd), basis: reach.basis, measuredTo: reach.measuredTo, measuredUsd: Math.round(reach.measuredUsd), text: reach.text },
    fuelBefore: Math.round(reach.fuelBefore), sparkFirst, sentence,
  };
}

/** The sentence tail shared by every venue: what it takes to reach the liquidation price on Tinderbox's firebreak. */
export function reachTail(tb: TinderboxView, direction: "down" | "up", past: boolean): string {
  if (!tb.rated) return ` ${tb.reason}.`;
  if (past) return "";
  const r = tb.spotToReach, act = direction === "down" ? "selling" : "buying";
  const lead =
    r.basis === "measured" ? ` Reaching it takes about ${money(r.usd ?? 0)} of spot ${act} on Tinderbox's firebreak.`
    : r.basis === "extrapolated" ? ` Reaching it is beyond the measured curve (more than ${money(r.measuredUsd)} of spot ${act}); the model's extrapolation puts it at about ${money(r.usd ?? 0)}.`
    : ` It is beyond the measured curve (more than ${money(r.measuredUsd)} of spot ${act}).`;
  return `${lead} ${tb.sentence}`;
}

/** One position, everything computed from decoded accounts (pure; the route and the tests call it). */
export function viewPosition(
  address: string, p: Position, custody: Custody, collateralCustody: Custody, mark: { usd: number; source: string; timestamp: number } | null,
  market: MarketFile | null, nowSec: number,
): PositionRow {
  const sym = symbolOf(custody);
  const side = p.side === "short" ? "short" : "long";
  const l = liquidationOf(p, custody, collateralCustody, nowSec);
  const liq = usd6(l.liquidationPrice), entry = usd6(p.price), size = usd6(p.sizeUsd), coll = usd6(p.collateralUsd);
  const m = mark?.usd ?? null;
  const direction = side === "long" ? "down" : "up";
  const rawMove = m && m > 0 ? (side === "long" ? 1 - liq / m : liq / m - 1) : null;
  const past = rawMove != null && rawMove <= 0;
  const move = rawMove == null ? null : r6(rawMove);
  const pnl = m && entry > 0 ? (side === "long" ? 1 : -1) * size * (m / entry - 1) : null;
  const tb = tinderboxFor(market, sym, custody.mint, direction, past ? null : move);
  const lev = coll > 0 ? size / coll : 0;
  let sentence = `Your ${lev.toFixed(1)}x ${sym} ${side} liquidates at ${price(liq)}`;
  if (past) sentence += `; the oracle price (${price(m!)}) is already past it, so the keeper should close it shortly.`;
  else if (move != null) sentence += `, ${pctTxt(move)} ${side === "long" ? "below" : "above"} the oracle price (${price(m!)}).`;
  else sentence += " (no fresh oracle price to measure the distance).";
  sentence += reachTail(tb, direction, past);
  return {
    venue: "jupiter-perps", address, market: sym, side, collateralToken: symbolOf(collateralCustody),
    sizeUsd: r2(size), collateralUsd: r2(coll), leverage: r2(lev),
    entryPrice: entry, markPrice: m, markSource: mark?.source ?? null, markAt: mark ? mark.timestamp * 1000 : null,
    liquidationPrice: liq, move, direction, pastLiquidation: past, pnlUsd: pnl == null ? null : r2(pnl),
    fees: { closeFeeUsd: r2(usd6(l.closeFeeUsd)), borrowFeeUsd: r2(usd6(l.borrowFeeUsd)), closeFeeBps: Number(l.closeFeeBps), priceImpactFeeBps: Number(l.priceImpactFeeBps) },
    maxLeverage: l.maxLeverage, maintenanceUsd: r2(size / (l.maxLeverage || 1)), maxLossUsd: r2(usd6(l.maxLossUsd)),
    openedAt: p.openTime * 1000, updatedAt: p.updateTime * 1000,
    tinderbox: tb, sentence,
  };
}

export const DEMO_HELP = {
  demo: true,
  note: "No positions are made up here. Pass a real wallet that has an open Jupiter Perpetuals position.",
  howToFindOne: [
    "Your own wallet, if it has an open position on jup.ag/perps.",
    "Any trader on Jupiter's public leaderboard: https://perps-api.jup.ag/v1/top-traders?marketMint=So11111111111111111111111111111111111111112&year=<year>&week=<ISO week> lists owners by PnL and volume (not every one still holds a position).",
    `Or scan the program yourself (read-only): getProgramAccounts on ${PERPS_PROGRAM} with filters dataSize 216, memcmp offset 72 = the SOL custody 7xS2gz2bTp3fwCC7knJvUWTEU9Tycczu6VhJYKgi1wdz and dataSlice {offset: 8, length: 161}; the first 32 bytes are the owner, and sizeUsd (u64 little-endian at slice offset 153) is non-zero for an open position. Add memcmp offset 147 = one byte of the update time to keep the response small.`,
  ],
  example: "/api/v1/position?wallet=<base58 address>",
};

export async function loadMarket(sym: string): Promise<MarketFile | null> {
  try {
    return await getMarket(sym.toLowerCase());
  } catch {
    return null;
  }
}

/** Read a wallet's open positions and compute every field. Throws PositionError (400 bad wallet, 502 RPC failure). */
export async function positionsFor(wallet: string, opts: { now?: number; state?: PerpsState } = {}): Promise<PositionResponse> {
  const base = { wallet, chain: "solana" as const, program: PERPS_PROGRAM, pool: JLP_POOL, method: METHOD, attribution: ATTRIBUTION };
  if (!isAddress(wallet)) throw new PositionError(400, "That is not a Solana address (base58, 32 bytes).", { usage: "/api/v1/position?wallet=<base58 address>", demo: "/api/v1/position?wallet=demo explains how to find a wallet with an open position" });
  const rpcOpts = { retries: 1, timeoutMs: 15_000 };
  let rows: Awaited<ReturnType<typeof walletPositions>>;
  try {
    rows = await walletPositions(wallet, rpcOpts);
  } catch (e) {
    throw new PositionError(502, `Solana RPC failed while reading positions: ${(e as Error).message.slice(0, 160)}`);
  }
  const open = rows.filter((r) => r.position.sizeUsd > 0n && r.position.pool === JLP_POOL);
  const at = opts.now ?? Date.now();
  if (!open.length) return { ...base, at, slot: null, positions: [], message: rows.length ? `No open Jupiter Perpetuals positions for this wallet (${rows.length} closed position account${rows.length === 1 ? "" : "s"} found).` : "No Jupiter Perpetuals positions for this wallet." };
  let st: PerpsState;
  try {
    st = opts.state ?? (await readPerpsState(rpcOpts));
  } catch (e) {
    throw new PositionError(502, `Solana RPC failed while reading the Jupiter pool: ${(e as Error).message.slice(0, 160)}`);
  }
  const nowSec = Math.floor(at / 1000);
  const markets = new Map<string, MarketFile | null>();
  const positions: PositionRow[] = [];
  for (const { address, position: p } of open) {
    const c = st.custodies.get(p.custody), cc = st.custodies.get(p.collateralCustody);
    if (!c || !cc) continue;
    const sym = symbolOf(c);
    if (!markets.has(sym)) markets.set(sym, await loadMarket(sym));
    positions.push(viewPosition(address, p, c, cc, st.prices.get(p.custody) ?? null, markets.get(sym) ?? null, nowSec));
  }
  positions.sort((a, b) => b.sizeUsd - a.sizeUsd);
  return { ...base, at, slot: st.slot, positions, message: `${positions.length} open position${positions.length === 1 ? "" : "s"}.` };
}
