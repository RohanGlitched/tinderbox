// Loop B: freshness. How far does a stored Jupiter ladder drift between sweeps? Each time a new sweep
// lands, the previous sweep's ladder is run through the same model against the new inputs, and the two
// are compared: impact at fixed sizes, Spark@Q on the Solana leg, and whether the class would change.
// This is the measured answer to "how stale can a rating be": it feeds the age limits in params.ts.
import { ladderImpacts } from "./model/model";
import type { StoredCurves } from "./build";

export type DriftRow = { side: "up" | "down"; usd: number; prev: number; now: number; rel: number };
export type DriftEntry = {
  coin: string; symbol: string; at: number; prevAt: number; gapMin: number;
  rows: DriftRow[];
  sparkSolana: { prev: number; now: number; logRatio: number } | null;
  cls: { prev: string; now: string; changed: boolean };
};
export type DriftSummary = {
  at: number; entries: number; sweeps: number; medianGapMin: number;
  byRung: { side: "up" | "down"; usd: number; medianAbsRel: number; p90AbsRel: number; n: number }[];
  medianAbsLogSpark: number | null;
  classChangedShare: number | null;
  note: string;
};

const RUNGS = [10_000, 100_000, 250_000];
const med = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) / 2)] : NaN);
const q = (a: number[], p: number) => (a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(p * a.length))] : NaN);

export function impactRows(prev: StoredCurves, cur: StoredCurves): DriftRow[] {
  const rows: DriftRow[] = [];
  for (const side of ["up", "down"] as const) {
    const a = ladderImpacts({ buy: prev.buy, sell: prev.sell }, side);
    const b = ladderImpacts({ buy: cur.buy, sell: cur.sell }, side);
    for (const usd of RUNGS) {
      const x = a.find((r) => r.usd === usd), y = b.find((r) => r.usd === usd);
      if (!x || !y || !(x.impact > 1e-5)) continue;
      rows.push({ side, usd, prev: x.impact, now: y.impact, rel: y.impact / x.impact - 1 });
    }
  }
  return rows;
}

export function summariseDrift(entries: DriftEntry[], at: number): DriftSummary {
  const byRung = (["up", "down"] as const).flatMap((side) =>
    RUNGS.map((usd) => {
      const v = entries.flatMap((e) => e.rows.filter((r) => r.side === side && r.usd === usd).map((r) => Math.abs(r.rel)));
      return { side, usd, medianAbsRel: med(v), p90AbsRel: q(v, 0.9), n: v.length };
    }),
  );
  const ls = entries.filter((e) => e.sparkSolana).map((e) => Math.abs(e.sparkSolana!.logRatio));
  return {
    at, entries: entries.length, sweeps: new Set(entries.map((e) => e.at)).size, medianGapMin: med(entries.map((e) => e.gapMin)),
    byRung, medianAbsLogSpark: ls.length ? med(ls) : null,
    classChangedShare: entries.length ? entries.filter((e) => e.cls.changed).length / entries.length : null,
    note: "Relative change of the quoted price impact at fixed sizes between consecutive sweeps, and the change in the Solana leg of Spark@Q when the previous ladder is re-run against the new inputs.",
  };
}
