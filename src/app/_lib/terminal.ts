// Server-side assembly of what the terminal needs: one row per rated market, with the liquidation
// ladder curve computed from the stored inputs. Used by static/ISR pages only, so the 29 market
// files are read at build or revalidation time, never per visitor.
import { cache } from "react";
import { getBoard, getMarket } from "@/lib/data";
import { fuelAt, fuelMap, firebreak, invert, xMaxFor } from "@/lib/model/model";
import { SCENARIOS, CLASSES, type ClassId, type Side } from "@/lib/model/params";
import type { Board, Flag } from "@/lib/types";

export type TermRow = {
  coin: string;
  symbol: string;
  name: string;
  image: string;
  oi: number;
  /** v1.3: the part of the open interest the rating uses (traced to venues we read) */
  tracedOi: number;
  cls: ClassId;
  side: Side;
  k: number;
  q: number;
  spark: number;
  moveQ: number;
  sparkSolana: number;
  solanaShare: number;
  levOi: number;
  firebreak2: number;
  range: { cautious: ClassId; central: ClassId; hot: ClassId };
  venues: string[];
  oiCap: number | null;
  stale: string[];
  /** the sanity gate: block flags make the market Cannot rate, warn flags show a marker */
  cannot: boolean;
  flags: Flag[];
  /** the three firebreak paths: spot, perp books, and (model v1.4) the index constituents; the rating is the worst */
  kSpot: number | null;
  kPerp: number | null;
  kIndex: number | null;
  path: string | null;
  cascadeCapped: boolean;
  /** open interest on Solana perp venues (Pacifica, Phoenix, Backpack, Jupiter perps) */
  solPerpOi: number;
  /** aggregate open interest divided by circulating market cap, when known */
  oiMcap: number | null;
  /** [spot spent in USD, liquidations triggered in USD], log-spaced */
  curve: [number, number][];
};
/** Circulating market cap, wherever the stored market file carries it (model v1.4 adds it); null until then. */
export function mcapOf(m: object): number | null {
  const o = m as Record<string, unknown>;
  const u = (o.underlying ?? {}) as Record<string, unknown>;
  const i = (o.inputs ?? {}) as Record<string, unknown>;
  for (const v of [o.mcap, o.marketCap, u.mcap, u.marketCap, i.mcap, i.marketCap]) if (typeof v === "number" && v > 0) return v;
  return null;
}

export type SlimRow = Omit<TermRow, "curve">;

export function curveFor(inputs: Parameters<typeof fuelMap>[0], side: Side, p: (typeof SCENARIOS)["central"], spark: number): [number, number][] {
  const F = firebreak(inputs, side, p, "spot");
  const f = fuelMap(inputs, side, p);
  const hi = Math.pow(10, Math.max(7, Math.ceil(Math.log10(Math.max(spark, 1) * 6))));
  const lo = 1e3;
  const n = 44;
  const out: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const usd = lo * Math.pow(hi / lo, i / n);
    const x = invert(F, usd, xMaxFor(side));
    out.push([Math.round(usd), Math.round(fuelAt(f, x))]);
  }
  return out;
}

export const getTerminal = cache(async () => {
  const board = await getBoard();
  if (!board) return null;
  const rows: TermRow[] = [];
  for (const s of board.slats) {
    const m = await getMarket(s.coin);
    if (!m) continue;
    const w = s.worst;
    const p = m.params?.central ?? SCENARIOS.central;
    rows.push({
      coin: s.coin, symbol: s.symbol, name: s.name, image: s.image, oi: s.oi, tracedOi: s.tracedOi ?? s.oi,
      cls: w.cls, side: w.side, k: w.k, q: w.q, spark: w.spark, moveQ: w.moveQ, sparkSolana: w.sparkSolana,
      solanaShare: w.solanaShare, levOi: w.levOi, firebreak2: w.firebreak2, range: s.range,
      venues: s.venues, oiCap: m.oiCap.cap, stale: s.stale, cannot: Boolean(s.cannotRate), flags: s.flags ?? [],
      kSpot: w.kSpot ?? null, kPerp: w.kPerp ?? null, kIndex: (w as { kIndex?: number | null }).kIndex ?? null, path: w.path ?? null,
      cascadeCapped: Boolean(w.spread?.capped), solPerpOi: s.solanaPerp?.oi ?? 0, oiMcap: mcapOf(m) ? s.oi / (mcapOf(m) as number) : null,
      curve: curveFor(m.inputs, w.side, p, w.spark),
    });
  }
  rows.sort((a, b) => b.oi - a.oi);
  const rated = rows.filter((r) => !r.cannot);
  return { board, rows, rated };
});

export const slim = (rows: TermRow[]): SlimRow[] => rows.map(({ curve: _c, ...r }) => r);

export const CLASS_ORDER: ClassId[] = ["extreme", "veryhigh", "high", "moderate", "low"];
export const classMeta = CLASSES;

export type Ctx = NonNullable<Awaited<ReturnType<typeof getTerminal>>>;
export type { Board };

/** The sentence every surface uses: dollars in, dollars out, in plain words. */
export function sparkWords(r: { spark: number; q: number; side: Side }) {
  const up = r.side === "up";
  return { act: up ? "spot buying" : "spot selling", out: up ? "short" : "long" };
}
