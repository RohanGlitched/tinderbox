// Rating history per market, read from the hourly board history snapshots the rater writes.
// (A per-market loader would be cleaner; requested in PROGRESS.md under "UI rebuild".)
import { cache } from "react";
import { getStore } from "@/lib/store";
import type { ClassId, Side } from "@/lib/model/params";

export type HistPoint = { at: number; cls: ClassId; k: number; spark: number; q: number; side: Side; oi?: number; funding?: number; price?: number };
type Snap = { at: number; leaves?: { coin: string; at: number; side: Side; cls: ClassId; k: number; q: number; spark: number }[] };

const load = cache(async () => {
  const store = getStore();
  const keys = (await store.list("board/history")).filter((k) => k.endsWith(".json")).slice(-96);
  const snaps = await Promise.all(keys.map((k) => store.getJSON<Snap>(k)));
  return snaps.filter((s): s is Snap => !!s && Array.isArray(s.leaves));
});

type Fine = { oi?: number; oiAgg?: number; funding?: number; price?: number; t: number; up: { k: number; spark: number; q: number; cls: ClassId }; down: { k: number; spark: number; q: number; cls: ClassId }; pub?: { up: ClassId; down: ClassId } };

/** The raw 15-minute reads of the last 26 hours (rating/hist/<coin>.json): the worse side at each read. */
async function fine(coin: string): Promise<HistPoint[]> {
  const rows = (await getStore().getJSON<Fine[]>(`rating/hist/${coin}.json`).catch(() => null)) ?? [];
  return rows.filter((r) => r?.up && r?.down).map((r) => {
    const side: Side = r.down.k >= r.up.k ? "down" : "up";
    const x = r[side];
    return { at: r.t, cls: (r.pub?.[side] ?? x.cls) as ClassId, k: x.k, spark: x.spark, q: x.q, side, oi: r.oi ?? r.oiAgg, funding: r.funding, price: r.price };
  });
}

export async function getRatingHistory(coin: string): Promise<HistPoint[]> {
  const f = await fine(coin);
  const coarse = await getCoarse(coin);
  // the finer series where it has more points than the hourly snapshots; the older snapshots before it are kept
  if (f.length < 3) return coarse.length >= f.length ? coarse : f;
  const first = f[0].at;
  return [...coarse.filter((p) => p.at < first - 15 * 60_000), ...f];
}

async function getCoarse(coin: string): Promise<HistPoint[]> {
  const snaps = await load();
  const out: HistPoint[] = [];
  for (const s of snaps) {
    const l = s.leaves!.find((x) => x.coin === coin);
    if (l) out.push({ at: l.at ?? s.at, cls: l.cls, k: l.k, spark: l.spark, q: l.q, side: l.side });
  }
  return out;
}
