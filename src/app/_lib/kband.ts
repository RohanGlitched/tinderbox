import type { Slat } from "@/lib/types";

export type KBand = { low: number; high: number; lowerBound: boolean; source: "model" | "scenarios" };

/**
 * The k band shown beside k. Prefers the model's own band when it ships one (v1.5: `kBand`, as {low, high} or [low, high]),
 * and otherwise the range of k across the Cautious, Central and Hot scenarios on the worse side.
 * `lowerBound` is set when the model flags the index path as a lower bound (unmeasured legs cost nothing in the index cost).
 */
export function kBandOf(s: Pick<Slat, "worst" | "up" | "down">): KBand | null {
  const w = s.worst as unknown as { kBand?: { lo?: number; hi?: number; low?: number; high?: number } | [number, number] | null; lowerBound?: boolean; indexLowerBound?: boolean; pathUsed?: string };
  const flag = false; // the lower-bound flag belongs to the index path, shown beside it, not to the k band
  const b = w.kBand;
  if (b) {
    const lo = Array.isArray(b) ? b[0] : (b.lo ?? b.low), hi = Array.isArray(b) ? b[1] : (b.hi ?? b.high);
    if (typeof lo === "number" && typeof hi === "number") return { low: lo, high: hi, lowerBound: flag, source: "model" };
  }
  const side = s.worst.side === "up" ? s.up : s.down;
  const ks = (["cautious", "central", "hot"] as const).map((id) => side?.[id]?.k).filter((x): x is number => typeof x === "number" && Number.isFinite(x));
  if (ks.length < 2) return null;
  return { low: Math.min(...ks), high: Math.max(...ks), lowerBound: flag, source: "scenarios" };
}

export const kBandText = (b: KBand, f: (n: number) => string) => `band ${f(b.low)} to ${f(b.high)}`;
