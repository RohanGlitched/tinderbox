// v1.5 reference price: a short robust median of the prices the data already holds at about the same time: Coingecko's underlying price, each perp
// venue's last and index price (the 15-minute derivatives read) and Hyperliquid's mark and oracle. One 5-minute Coingecko tick is no longer the
// reference for the whole fuel map (FIGHT: the model price was 3.3% above Binance's mark five minutes after the read, and the spark moved $68k to $125k).
import type { StoredInputs } from "./build";

export type RefPart = { src: string; px: number; at: number };
export type RefPrice = { price: number; lo: number; hi: number; n: number; parts: RefPart[]; method: string };

/** values older than this behind the newest one are left out */
export const REF_WINDOW_MS = 25 * 60_000;
/** values further than this from the median of the rest are dropped as outliers (a stale or mis-quoted venue) */
export const REF_OUTLIER = 0.08;

const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export function referencePrice(s: Pick<StoredInputs, "underlying" | "venues" | "venuesAt" | "hl">): RefPrice | null {
  const parts: RefPart[] = [];
  if (s.underlying.price > 0) parts.push({ src: "Coingecko underlying", px: s.underlying.price, at: s.underlying.at });
  for (const v of s.venues) {
    if (v.px && v.px > 0) parts.push({ src: `${v.name} last`, px: v.px, at: s.venuesAt });
    if (v.idx && v.idx > 0) parts.push({ src: `${v.name} index`, px: v.idx, at: s.venuesAt });
  }
  if (s.hl?.markPx && s.hl.markPx > 0) parts.push({ src: "Hyperliquid mark", px: s.hl.markPx, at: s.hl.at });
  if (s.hl?.oraclePx && s.hl.oraclePx > 0) parts.push({ src: "Hyperliquid oracle", px: s.hl.oraclePx, at: s.hl.at });
  if (!parts.length) return null;
  const newest = Math.max(...parts.map((p) => p.at));
  let use = parts.filter((p) => newest - p.at <= REF_WINDOW_MS);
  if (use.length >= 3) {
    const m = median(use.map((p) => p.px));
    const kept = use.filter((p) => Math.abs(p.px / m - 1) <= REF_OUTLIER);
    if (kept.length >= 3) use = kept;
  }
  const px = use.map((p) => p.px);
  const price = median(px);
  // the window the price sits in: the middle half of the values (a few outliers cannot widen it)
  const sorted = [...px].sort((a, b) => a - b);
  const q = (p: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))))];
  const lo = use.length >= 4 ? q(0.25) : sorted[0];
  const hi = use.length >= 4 ? q(0.75) : sorted[sorted.length - 1];
  return { price, lo: Math.min(lo, price), hi: Math.max(hi, price), n: use.length, parts: use, method: `median of ${use.length} prices within ${Math.round(REF_WINDOW_MS / 60000)} min (outliers beyond ${REF_OUTLIER * 100}% dropped); window = middle half` };
}
