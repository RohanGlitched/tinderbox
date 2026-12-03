// Spot depth hygiene, model v1.4. Pure: works on the stored per-book rows, so the rating and `npm run reproduce`
// recompute it from stored inputs (no new sweep is needed to apply a rule change).
//
// Order of the rules (each is listed on the market page and the book rows carry the reason):
//  1. same-exchange multi-quote: an exchange counts once. Bullish lists FIGHT/USD, /USDC and /USDT as three books of
//     one venue; the biggest by volume counts, the others weigh 0 (reason "same exchange").
//  2. twin books: two exchanges that show the same up AND down depth within 3% (both over $2k) and the same daily volume
//     within 5% are one book seen twice (WEEX and Bitunix, Kraken and Bit2Me); the bigger by volume counts.
//  3. the existing v1.3 rules stay: white-label group, equal volume + up depth, Coingecko trust weights.
//  4. venue cap: no exchange carries more than CAP_SHARE of the weighted sum (or 1.5 / n of it when fewer than 8 books count),
//     found by iterative capping; the excess is dropped, not redistributed.
// It also publishes the "liquid set" (de-duplicated books on exchanges with trust score 9 or more) as its own figure.

export type DepthRow = {
  id: string; name?: string; pair?: string; up: number; down: number; volumeUsd: number; trust?: number | null; weight?: number; dupOf?: string | null;
  oracleSet?: boolean;
  /** v1.6: the exchange's own public order book, read directly (worker/micro.ts): notional within +-2% of mid and whether the read book reached +-2% */
  own?: { up: number; down: number; reachedUp: boolean; reachedDown: boolean; at: number } | null;
  /** v1.6: Coingecko's figures before the own-book check replaced them */
  cgUp?: number; cgDown?: number; checked?: "own book" | "own book (lower bound)" | null;
};
export type DepthOut = {
  rows: (DepthRow & { dedup?: string | null; capped?: boolean; counted: number })[];
  up: number; down: number;
  rawUp: number; rawDown: number;
  liquidUp: number; liquidDown: number;
  /** share of the weighted depth carried by exchanges with trust score 7 or 8 (before capping) */
  weakShare: { up: number; down: number };
  duplicates: number;
  capped: number;
  capShare: number;
};

export const CAP_SHARE = 0.2;
export const TWIN = { depth: 0.03, volume: 0.05, minDepth: 2_000 };
/** v1.6: exchanges that each run their own matching engine and order book. Two of these never count as one book on a depth match alone (R4: Coinbase's
 * FIGHT book was folded into Bybit's because Coingecko reported both within 0.2%, while the two real books differ by a third). Twins are for the small
 * white-label clones (WEEX and Bitunix, Kraken and Bit2Me). */
export const OWN_ENGINE = new Set(["binance", "bybit_spot", "gdax", "kraken", "okex", "bitget", "kucoin", "gate", "mxc", "crypto_com", "huobi", "bitstamp", "upbit", "bitfinex", "gemini", "bithumb", "coinone", "bingx", "lbank", "bitmart", "htx", "okx"]);
/** v1.6: an own-book read older than this is dropped by the worker (worker/micro.ts), so a stored read is always recent */
export const OWN_MAX_AGE_MS = 4 * 3600_000;

export function trustWeight(score: number | null | undefined) {
  if (score == null) return 0.1;
  return score >= 9 ? 1 : score >= 7 ? 0.6 : score >= 5 ? 0.3 : 0.1;
}

const close = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol * Math.max(a, b, 1e-9);

export function cleanDepth(input: DepthRow[]): DepthOut {
  const rows: DepthOut["rows"] = input.map((r) => ({ ...r, dedup: null, capped: false, counted: 0 }));
  // v1.6: where the exchange's own book was read (fresh), it replaces Coingecko's figure: the own value when the read book reached +-2%; when it did not,
  // the own value is a lower bound and the larger of the two stands. Coingecko's figure is kept on the row as cgUp / cgDown.
  for (const r of rows) {
    const o = r.own;
    if (!o || !(o.at > 0)) continue;
    r.cgUp = r.up; r.cgDown = r.down;
    r.up = o.reachedUp ? o.up : Math.max(o.up, r.up);
    r.down = o.reachedDown ? o.down : Math.max(o.down, r.down);
    r.checked = o.reachedUp && o.reachedDown ? "own book" : "own book (lower bound)";
  }
  // v1.5: an exchange that lists the token against several quote currencies keeps its DEEPEST book (v1.4 kept the biggest by volume, which on Binance was the
  // smaller USDC book); order books are tried deepest first within an exchange, and by volume across exchanges
  const depthOf = (r: DepthRow) => r.up + r.down;
  const bestOfEx = new Map<string, DepthRow>();
  for (const r of rows) { const b = bestOfEx.get(r.id); if (!b || depthOf(r) > depthOf(b)) bestOfEx.set(r.id, r); }
  const byVol = [...rows].sort((a, b) => (bestOfEx.get(a.id) === a ? 0 : 1) - (bestOfEx.get(b.id) === b ? 0 : 1) || b.volumeUsd - a.volumeUsd);
  const kept: typeof rows = [];
  for (const v of byVol) {
    let reason: string | null = null;
    const sameEx = kept.find((k) => k.id === v.id);
    const twin = kept.find(
      (k) => k.id !== v.id &&
        ((!(OWN_ENGINE.has(k.id) && OWN_ENGINE.has(v.id)) && k.up >= TWIN.minDepth && v.up >= TWIN.minDepth && k.down >= TWIN.minDepth && v.down >= TWIN.minDepth && close(k.up, v.up, TWIN.depth) && close(k.down, v.down, TWIN.depth)) ||
          (Math.abs(k.volumeUsd - v.volumeUsd) <= 100 && close(k.up, v.up, 0.1))),
    );
    // white-label clones keep the v1.3 group rule through dupOf set by the sweep
    if (v.dupOf) reason = `repeats ${v.dupOf}`;
    else if (sameEx) reason = "same exchange, another quote currency";
    else if (twin) reason = `same book as ${twin.id}`;
    if (reason) {
      v.dedup = reason;
      continue;
    }
    kept.push(v);
  }
  const w = (v: (typeof rows)[number]) => (v.dedup ? 0 : trustWeight(v.trust));
  let up = kept.reduce((a, v) => a + v.up * w(v), 0);
  let down = kept.reduce((a, v) => a + v.down * w(v), 0);
  const weak = kept.filter((v) => (v.trust ?? 0) >= 7 && (v.trust ?? 0) < 9);
  const weakShare = { up: up > 0 ? weak.reduce((a, v) => a + v.up * w(v), 0) / up : 0, down: down > 0 ? weak.reduce((a, v) => a + v.down * w(v), 0) / down : 0 };
  // venue cap, applied per side by iterating: c = max(CAP_SHARE, 1.5 / n) of the capped sum
  const share = Math.max(CAP_SHARE, kept.length ? 1.5 / kept.length : 1);
  const capSide = (side: "up" | "down") => {
    const vals = kept.map((v) => v[side] * w(v));
    let total = vals.reduce((a, b) => a + b, 0);
    for (let it = 0; it < 20; it++) {
      const lim = share * total;
      let changed = false;
      for (let i = 0; i < vals.length; i++) if (vals[i] > lim * (1 + 1e-9)) (vals[i] = lim, changed = true);
      const nt = vals.reduce((a, b) => a + b, 0);
      if (!changed || Math.abs(nt - total) < 1e-9 * total) { total = nt; break; }
      total = nt;
    }
    return { vals, total };
  };
  const U = capSide("up"), D = capSide("down");
  let capped = 0;
  kept.forEach((v, i) => {
    v.counted = Math.max(U.vals[i] / Math.max(v.up, 1e-9), D.vals[i] / Math.max(v.down, 1e-9)) > 0 ? 1 : 0;
    const full = w(v) * Math.max(v.up, v.down);
    if (full > 0 && (U.vals[i] < v.up * w(v) * 0.999 || D.vals[i] < v.down * w(v) * 0.999)) (v.capped = true, capped++);
  });
  up = U.total;
  down = D.total;
  const liq = kept.filter((v) => (v.trust ?? 0) >= 9);
  return {
    rows,
    up, down,
    rawUp: input.reduce((a, v) => a + v.up, 0), rawDown: input.reduce((a, v) => a + v.down, 0),
    liquidUp: liq.reduce((a, v) => a + v.up, 0), liquidDown: liq.reduce((a, v) => a + v.down, 0),
    weakShare, duplicates: rows.length - kept.length, capped, capShare: share,
  };
}
