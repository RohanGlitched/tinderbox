// Rating history per market, read from the hourly board history snapshots the rater writes.
// (A per-market loader would be cleaner; requested in PROGRESS.md under "UI rebuild".)
import { cache } from "react";
import { getStore } from "@/lib/store";
import type { ClassId, Side } from "@/lib/model/params";

export type HistPoint = { at: number; cls: ClassId; k: number; spark: number; q: number; side: Side };
type Snap = { at: number; leaves?: { coin: string; at: number; side: Side; cls: ClassId; k: number; q: number; spark: number }[] };

const load = cache(async () => {
  const store = getStore();
  const keys = (await store.list("board/history")).filter((k) => k.endsWith(".json")).slice(-96);
  const snaps = await Promise.all(keys.map((k) => store.getJSON<Snap>(k)));
  return snaps.filter((s): s is Snap => !!s && Array.isArray(s.leaves));
});

export async function getRatingHistory(coin: string): Promise<HistPoint[]> {
  const snaps = await load();
  const out: HistPoint[] = [];
  for (const s of snaps) {
    const l = s.leaves!.find((x) => x.coin === coin);
    if (l) out.push({ at: l.at ?? s.at, cls: l.cls, k: l.k, spark: l.spark, q: l.q, side: l.side });
  }
  return out;
}
