// Server-side assembly of what the terminal needs: one row per rated market, with the liquidation
// ladder curve computed from the stored inputs. Used by static/ISR pages only, so the 29 market
// files are read at build or revalidation time, never per visitor.
import { solanaOverall } from "./solana";
import { kBandOf, type KBand } from "./kband";
import { cache } from "react";
import { getBoard, getMarket } from "@/lib/data";
import { fuelAt, fuelMap, firebreak, indexPath, invert, perpPath, xMaxFor } from "@/lib/model/model";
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
  /** k band across scenarios (or the model's own band) and the lower-bound flag */
  kBand: KBand | null;
  /** v1.5: an index result worse than the rating is only a lower bound (under 80% of the index weight is priced): shown, not used */
  lowerBound: boolean;
  indexMeasured: number | null;
  price: number | null;
  ratedAt: number;
  indexVenue: string | null;
  /** v1.6: the display fields: what sets the rating, how firm the class is, the Q basis and the age of the oldest input */
  v16: { setBy: string; qBasis: string; oldestMin: number; ages: Record<string, number>; stab: string; firm: boolean; flipCount: number; stabRows: number; why: string; foot: string[] } | null;
  /** v1.7: the range over the last 24 h, the smoothing of the headline and the three-scenario spread */
  r24: { n: number; spanH: number; k: { lo: number; hi: number }; spark: { lo: number; hi: number }; q: { lo: number; hi: number }; enough?: boolean; minSpanH?: number } | null;
  smooth: { n: number; windowMin: number; rawK: number; rawCls: string; held: boolean; medianCls?: string; heldReason?: string | null } | null;
  /** v1.8: how much of the traced open interest sits on Solana-native perps, and Drift's status for this token */
  solFuel: { share: number; oi: number; cexShare: number; text: string; drift: string; driftOi: number } | null;
  /** v1.8: the real age of each input, in minutes */
  fresh: { youngest: number | null; oldest: number | null; ownOi: number | null; perp: number | null; spot: number | null } | null;
  spread: { text: string; wide: boolean } | null;
  /** [spot spent in USD, liquidations triggered in USD], log-spaced */
  curve: [number, number][];
};
export type SlimRow = Omit<TermRow, "curve">;

export function curveFor(inputs: Parameters<typeof fuelMap>[0], side: Side, p: (typeof SCENARIOS)["central"], spark: number, path: "spot" | "perp" | "index" | null = "spot"): [number, number][] {
  // the curve follows the path that set the rating, so a spend read off it matches the headline and the calculator
  const pp = path === "perp" ? perpPath(inputs, side, p) : null;
  const ip = path === "index" ? indexPath(inputs, side, p) : null;
  const F = pp ? pp.F : ip ? ip.F : firebreak(inputs, side, p, "spot");
  const f = pp ? pp.f : ip ? ip.f : fuelMap(inputs, side, p);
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
      kSpot: w.kSpot ?? null, kPerp: w.kPerp ?? null, kIndex: (w as { kIndex?: number | null }).kIndex ?? null, path: ((w as { pathUsed?: string }).pathUsed ?? w.path ?? null) as TermRow["path"],
      cascadeCapped: Boolean(w.spread?.capped), solPerpOi: s.solanaPerp?.oi ?? 0, oiMcap: s.float?.oiToMcap ?? m.float?.oiToMcap ?? null, kBand: kBandOf(s), lowerBound: Boolean((w as { lowerBound?: boolean }).lowerBound), indexMeasured: (w as { indexMeasured?: number | null }).indexMeasured ?? null, price: m.underlying?.price ?? null, ratedAt: m.at, indexVenue: (w as { indexVenue?: string | null }).indexVenue ?? null,
      v16: s.v16 ? { setBy: s.v16.hero.setBy.text, qBasis: s.v16.hero.qBasis, oldestMin: s.v16.hero.oldestMin, ages: s.v16.hero.agesMin as unknown as Record<string, number>, stab: s.v16.classStability.text, firm: s.v16.classStability.firm, flipCount: s.v16.classStability.flipCount, stabRows: s.v16.classStability.rows, why: s.v16.hero.wording.why, foot: s.v16.footnotes.map((f) => f.text) } : null,
      r24: w.range24h ?? null,
      smooth: w.smoothing ? { n: w.smoothing.n, windowMin: w.smoothing.windowMin, rawK: w.smoothing.rawK, rawCls: w.smoothing.rawCls, held: w.smoothing.held, medianCls: (w.smoothing as { medianCls?: string }).medianCls, heldReason: (w.smoothing as { heldReason?: string | null }).heldReason ?? null } : null,
      solFuel: s.v16?.solanaFuel ? { share: s.v16.solanaFuel.split.solanaNative.share, oi: s.v16.solanaFuel.split.solanaNative.oi, cexShare: s.v16.solanaFuel.split.cex.share, text: s.v16.solanaFuel.split.text, drift: s.v16.solanaFuel.drift.status, driftOi: s.v16.solanaFuel.drift.oiUsd } : null,
      fresh: s.freshness ? (() => { const f = s.freshness!; const mx = (a: { ageMin: number }[]) => (a.length ? Math.max(...a.map((x) => x.ageMin)) : null); return { youngest: f.youngestMin, oldest: f.oldestMin, ownOi: mx(f.oiOwn), perp: mx(f.perpBooks), spot: mx(f.spotBooks) }; })() : null,
      spread: s.scenarioSpread ? { text: s.scenarioSpread.text, wide: s.scenarioSpread.wide } : null,
      curve: curveFor(m.inputs, w.side, p, w.spark, w.path ?? "spot"),
    });
  }
  rows.sort((a, b) => b.oi - a.oi);
  const rated = rows.filter((r) => !r.cannot);
  return { board, rows, rated, solana: solanaOverall(board) };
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
