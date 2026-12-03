// Rating history per market from the hourly board snapshots, with the model version on every point (v1.4).
// A leaf written before v1.3 carries no version field: it is marked "pre-v1.3" (v1.0 to v1.2) so a reader never compares ks across models.
import { getStore } from "./store";
import type { ClassId, Side } from "./model/params";

export type HistoryPoint = { at: number; v: string; cls: ClassId; k: number; spark: number; q: number; side: Side; path?: string };
type Snap = { at: number; leaves?: { v?: string; coin: string; at: number; side: Side; cls: ClassId; k: number; q: number; spark: number; path?: string }[] };

export const PRE_VERSION = "pre-v1.3";

export async function ratingHistory(coin: string, limit = 96): Promise<HistoryPoint[]> {
  const store = getStore();
  const keys = (await store.list("board/history")).filter((k) => k.endsWith(".json")).slice(-limit);
  const snaps = await Promise.all(keys.map((k) => store.getJSON<Snap>(k)));
  const out: HistoryPoint[] = [];
  for (const s of snaps) {
    const l = s?.leaves?.find((x) => x.coin === coin);
    if (l) out.push({ at: l.at ?? s!.at, v: l.v ?? PRE_VERSION, cls: l.cls, k: l.k, spark: l.spark, q: l.q, side: l.side, path: l.path });
  }
  return out;
}

/** Points grouped into runs of one model version: a chart draws a break where the version changes. */
export function versionRuns(points: HistoryPoint[]) {
  const runs: { v: string; from: number; to: number; points: HistoryPoint[] }[] = [];
  for (const p of points) {
    const last = runs[runs.length - 1];
    if (last && last.v === p.v) (last.points.push(p), (last.to = p.at));
    else runs.push({ v: p.v, from: p.at, to: p.at, points: [p] });
  }
  return runs;
}
