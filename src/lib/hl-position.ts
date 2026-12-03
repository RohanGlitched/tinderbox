// "Your position" for a Hyperliquid address: the account's open perp positions from Hyperliquid's public info API
// (POST https://api.hyperliquid.xyz/info {"type":"clearinghouseState","user":"0x..."}, read-only), each with its liquidation price
// and, for the coins Tinderbox rates, the spot it takes to push the price there (same firebreak answer as the Jupiter Perps rows).
// Server-only: called from /api/v1/position (CDN-cached per address).
import type { MarketFile } from "./types";
import { PositionError, loadMarket, pctTxt, price, r2, r6, reachTail, tinderboxFor, type SpotToReach, type TinderboxView } from "./position";
import { isAddress } from "./sources/jupperps";

export const HL_INFO = "https://api.hyperliquid.xyz/info";
export const HL_EVM_RE = /^0x[0-9a-fA-F]{40}$/;
export type WalletKind = "hyperliquid" | "solana" | "invalid";

/** 0x + 40 hex is a Hyperliquid (EVM) address; base58, 32 bytes, is a Solana wallet. */
export function walletKind(w: string): WalletKind {
  if (HL_EVM_RE.test(w)) return "hyperliquid";
  return isAddress(w) ? "solana" : "invalid";
}

/** the fields of clearinghouseState that this tool reads (everything arrives as strings) */
export type HlClearinghouse = {
  marginSummary?: { accountValue: string; totalNtlPos: string; totalMarginUsed: string };
  crossMaintenanceMarginUsed?: string;
  assetPositions: {
    type?: string;
    position: {
      coin: string; szi: string; entryPx: string | null; positionValue: string; unrealizedPnl: string; liquidationPx: string | null; marginUsed: string;
      maxLeverage?: number; leverage: { type: "cross" | "isolated"; value: number };
    };
  }[];
  time?: number;
};

export type HlPositionRow = {
  venue: "hyperliquid";
  address: string;
  market: string;
  side: "long" | "short";
  collateralToken: "USDC";
  sizeUsd: number; collateralUsd: number; leverage: number;
  /** per token (a kBONK price is divided by 1000) */
  entryPrice: number; markPrice: number | null; markSource: "hyperliquid"; markAt: number | null;
  liquidationPrice: number | null;
  move: number | null;
  direction: "down" | "up";
  pastLiquidation: boolean;
  pnlUsd: number | null;
  /** Hyperliquid's own fields, in Hyperliquid's units */
  hl: { coin: string; szi: number; entryPx: number | null; liquidationPx: number | null; markPx: number | null; positionValue: number; marginUsed: number; unrealizedPnl: number; leverageType: "cross" | "isolated"; maxLeverage: number | null; unitMultiplier: number };
  tinderbox: TinderboxView;
  sentence: string;
};

export type HlPositionResponse = {
  wallet: string;
  chain: "hyperliquid";
  at: number;
  accountValueUsd: number | null;
  positions: HlPositionRow[];
  message: string;
  method: typeof HL_METHOD;
  attribution: string;
};

export const HL_METHOD = {
  positions: "Read from Hyperliquid's public info API (clearinghouseState), read-only: size, entry, liquidation price and margin are Hyperliquid's own figures. The mark is positionValue / |size|.",
  spotToReach: "Tinderbox's Central firebreak for the side that hurts the position (selling for a long, buying for a short), exactly as for Jupiter Perps rows, with the move measured from the Hyperliquid mark. Only coins Tinderbox rates and that Hyperliquid lists under the matching name are answered.",
  units: "Hyperliquid quotes some small-price tokens per 1,000 tokens (kBONK, kPEPE, kFLOKI): prices here are divided by 1,000 to match Tinderbox's per-token price; the hl block keeps Hyperliquid's own units.",
  assumptions: [
    "A cross-margin position well covered by the account's other collateral can have no liquidation price on Hyperliquid (null): the row then says so and Tinderbox gives no spot figure.",
    "The liquidation price moves with the account's other positions and funding; it is a snapshot of this read.",
    "Tinderbox's curve is the market as a whole, the spot needed on every venue together; one trade on one venue moves its own venue further.",
  ],
} as const;

export const HL_ATTRIBUTION = "Positions read from Hyperliquid's public info API (read-only). Market ratings: Tinderbox, data provided by Coingecko (https://www.coingecko.com/en/api).";

/** Hyperliquid names small-price tokens k<SYMBOL> (price per 1,000 tokens): kBONK is 1,000 BONK. */
export function hlSymbolOf(coin: string): { symbol: string; mult: number } {
  const m = /^k([A-Z0-9]{2,})$/.exec(coin);
  return m ? { symbol: m[1], mult: 1000 } : { symbol: coin, mult: 1 };
}

const num = (x: string | number | null | undefined) => (x == null || x === "" ? null : Number.isFinite(Number(x)) ? Number(x) : null);

/** Decide what Tinderbox can say for one Hyperliquid coin: the market file for its symbol, only if that market lists the same Hyperliquid coin. */
export function hlMarketFor(coin: string, market: MarketFile | null): { market: MarketFile | null; reason?: string } {
  const { symbol } = hlSymbolOf(coin);
  if (!market) return { market: null, reason: `${symbol} is not rated by Tinderbox (it rates perps on Solana-native tokens)` };
  if (market.hl?.coin && market.hl.coin.toLowerCase() !== coin.toLowerCase()) return { market: null, reason: `${symbol} on Hyperliquid (${coin}) is not the market Tinderbox rates (${market.symbol} lists ${market.hl.coin} there)` };
  if (!market.hl?.coin) return { market: null, reason: `Tinderbox rates ${market.symbol} but has no Hyperliquid listing for it on record, so ${coin} is not matched to it` };
  return { market };
}

/** One Hyperliquid position, everything computed (pure; the route and the tests call it). */
export function viewHlPosition(address: string, a: HlClearinghouse["assetPositions"][number]["position"], market: MarketFile | null, at: number): HlPositionRow | null {
  const szi = num(a.szi) ?? 0;
  if (!szi) return null;
  const side = szi > 0 ? "long" : "short";
  const direction = side === "long" ? "down" : "up";
  const { symbol, mult } = hlSymbolOf(a.coin);
  const posValue = Math.abs(num(a.positionValue) ?? 0);
  const markHl = posValue > 0 ? posValue / Math.abs(szi) : null;
  const liqHl = num(a.liquidationPx), entryHl = num(a.entryPx);
  const per = (x: number | null) => (x == null ? null : x / mult);
  const mark = per(markHl), liq = per(liqHl), entry = per(entryHl);
  const rawMove = mark && liq != null ? (side === "long" ? 1 - liq / mark : liq / mark - 1) : null;
  const past = rawMove != null && rawMove <= 0;
  const move = rawMove == null ? null : r6(rawMove);
  const margin = num(a.marginUsed) ?? 0;
  const lev = a.leverage?.value ?? (margin > 0 ? posValue / margin : 0);

  const hm = hlMarketFor(a.coin, market);
  let tb: TinderboxView;
  if (!hm.market) tb = { rated: false, reason: hm.reason ?? `${symbol} is not rated by Tinderbox` };
  else {
    tb = tinderboxFor(hm.market, symbol, hm.market.mint, direction, past ? null : move);
    if (tb.rated && liq == null) {
      const s: SpotToReach = { usd: null, basis: "beyond", measuredTo: tb.spotToReach.measuredTo, measuredUsd: tb.spotToReach.measuredUsd, text: "Hyperliquid reports no liquidation price for this position (it is covered by the rest of the account), so there is nothing to reach" };
      tb = { ...tb, spotToReach: s, fuelBefore: 0, sparkFirst: false };
    }
  }

  let sentence = `Your ${lev.toFixed(1)}x ${symbol} ${side} on Hyperliquid`;
  if (liq == null) sentence += " has no liquidation price right now (cross margin covered by the rest of the account).";
  else {
    sentence += ` liquidates at ${price(liq)}`;
    if (past) sentence += `; the mark (${price(mark!)}) is already past it, so Hyperliquid should liquidate it shortly.`;
    else if (move != null) sentence += `, ${pctTxt(move)} ${side === "long" ? "below" : "above"} the mark (${price(mark!)}).`;
    else sentence += ".";
  }
  if (liq != null) sentence += reachTail(tb, direction, past);
  else if (!tb.rated) sentence += ` ${tb.reason}.`;
  else sentence += ` ${tb.sentence}`;

  return {
    venue: "hyperliquid", address, market: symbol, side, collateralToken: "USDC",
    sizeUsd: r2(posValue), collateralUsd: r2(margin), leverage: r2(lev),
    entryPrice: entry ?? 0, markPrice: mark, markSource: "hyperliquid", markAt: at,
    liquidationPrice: liq, move, direction, pastLiquidation: past, pnlUsd: num(a.unrealizedPnl) == null ? null : r2(num(a.unrealizedPnl)!),
    hl: { coin: a.coin, szi, entryPx: entryHl, liquidationPx: liqHl, markPx: markHl, positionValue: posValue, marginUsed: margin, unrealizedPnl: num(a.unrealizedPnl) ?? 0, leverageType: a.leverage?.type ?? "cross", maxLeverage: a.maxLeverage ?? null, unitMultiplier: mult },
    tinderbox: tb, sentence,
  };
}

/** Pure: every open position of a clearinghouseState reply, largest first. `markets` maps a lowercase symbol to its market file. */
export function viewHlState(address: string, st: HlClearinghouse, markets: Map<string, MarketFile | null>, at: number): HlPositionResponse {
  const positions = (st.assetPositions ?? [])
    .map((x) => viewHlPosition(address, x.position, markets.get(hlSymbolOf(x.position.coin).symbol.toLowerCase()) ?? null, st.time ?? at))
    .filter((x): x is HlPositionRow => x != null)
    .sort((a, b) => b.sizeUsd - a.sizeUsd);
  return {
    wallet: address, chain: "hyperliquid", at, accountValueUsd: num(st.marginSummary?.accountValue),
    positions, message: positions.length ? `${positions.length} open position${positions.length === 1 ? "" : "s"}.` : "No open Hyperliquid perp positions for this address.",
    method: HL_METHOD, attribution: HL_ATTRIBUTION,
  };
}

export async function fetchClearinghouse(address: string, f: typeof fetch = fetch): Promise<HlClearinghouse> {
  const r = await f(HL_INFO, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "clearinghouseState", user: address.toLowerCase() }), signal: AbortSignal.timeout(12_000), cache: "no-store" });
  if (!r.ok) throw new Error(`Hyperliquid info API answered ${r.status}`);
  const j = (await r.json()) as HlClearinghouse;
  if (!j || !Array.isArray(j.assetPositions)) throw new Error("Hyperliquid info API returned an unexpected shape");
  return j;
}

/** Read an address's open positions from Hyperliquid and compute every field. Throws PositionError (400 bad address, 502 upstream failure). */
export async function positionsForHl(address: string, opts: { now?: number; fetchImpl?: typeof fetch } = {}): Promise<HlPositionResponse> {
  if (!HL_EVM_RE.test(address)) throw new PositionError(400, "That is not a Hyperliquid address (0x followed by 40 hex characters).", { usage: "/api/v1/position?wallet=<0x address or Solana wallet>" });
  let st: HlClearinghouse;
  try {
    st = await fetchClearinghouse(address, opts.fetchImpl);
  } catch (e) {
    throw new PositionError(502, `Hyperliquid read failed: ${(e as Error).message.slice(0, 160)}`);
  }
  const markets = new Map<string, MarketFile | null>();
  for (const x of st.assetPositions) {
    const s = hlSymbolOf(x.position.coin).symbol.toLowerCase();
    if (!markets.has(s)) markets.set(s, await loadMarket(s));
  }
  return viewHlState(address, st, markets, opts.now ?? Date.now());
}
