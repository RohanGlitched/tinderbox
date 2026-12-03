// Forward-test scoring (Loop C). Reads the committed daily boards and the 5-minute samples, applies the
// frozen definitions in src/lib/forward.ts and writes record/forward.json. No network calls.
// Usage: npx tsx worker/forward.ts
import { log } from "./env";
import { getStore } from "../src/lib/store";
import { ADDENDUM2, ADDENDUM3, KINDS2, PREREG, type ForwardResult, gateLiqWindow, summariseLiq, scoreWindow, seriesByCoin, summarise, summarise2, type DaySamples, type RatedLeaf, type WindowResult } from "../src/lib/forward";

export async function scoreForward(now = Date.now()) {
  const store = getStore();
  const archives = (await store.list("record/boards")).filter((k) => k.endsWith(".json"));
  const commits = (await store.getJSON<{ date: string; root: string; archive?: string }[]>("record/commits.json")) ?? [];
  const prereg = await store.getJSON<{ sha256: string; memoSignature: string | null }>("record/prereg.json");
  // one unit per UTC day: the earliest committed board of that day
  const byDate = new Map<string, { at: number; leaves: RatedLeaf[] }>();
  for (const k of archives) {
    const a = await store.getJSON<{ at: number; leaves: RatedLeaf[] }>(k);
    if (!a) continue;
    const d = new Date(a.at).toISOString().slice(0, 10);
    if (!byDate.has(d) || byDate.get(d)!.at > a.at) byDate.set(d, a);
  }
  const days = (await store.list("samples")).filter((k) => k.endsWith(".jsonl")).sort();
  const samples: DaySamples[] = [];
  for (const k of days) samples.push(...((await store.getJSON<DaySamples[]>(k)) ?? []));
  const series = seriesByCoin(samples);

  const liqCache = new Map<string, Awaited<ReturnType<typeof readLiq>>>();
  const readLiq = (coin: string) => store.getJSON<{ t: number; longLiqUsd: number; shortLiqUsd: number }[]>(`liq/gate/${coin}.json`);
  const windows: WindowResult[] = [];
  const units: ForwardResult["units"] = [];
  let dry = 0;
  for (const [date, u] of [...byDate].sort()) {
    units.push({ date, ratedAt: u.at, markets: u.leaves.length, committed: commits.some((c) => c.date === date) });
    for (const leaf of u.leaves) {
      for (const h of PREREG.horizonsH) {
        const w = scoreWindow({ ...leaf, at: u.at }, series.get(leaf.coin) ?? [], h, now);
        if (u.at >= PREREG.scoredFrom) {
          if (!liqCache.has(leaf.coin)) liqCache.set(leaf.coin, await readLiq(leaf.coin));
          w.gateLiq = gateLiqWindow(liqCache.get(leaf.coin) ?? [], { ...leaf, at: u.at }, h);
        }
        if (u.at < PREREG.scoredFrom) dry++;
        else windows.push(w);
      }
    }
  }
  const summaries = PREREG.horizonsH.flatMap((h) => (["flare", "move"] as const).map((kind) => summarise(windows, kind, h)));
  const events = windows.flatMap((w) =>
    (["flare", "move"] as const).filter((k) => w[k]).map((k) => ({ coin: w.coin, kind: k, t: w[k]!.t, move: w[k]!.move, oiCh1h: w[k]!.oiCh1h, ratedAt: w.ratedAt, cls: w.cls, k: w.k, horizonH: w.horizonH })),
  );
  const out: ForwardResult = {
    at: now,
    prereg: { version: PREREG.version, sha256: prereg?.sha256 ?? null, memoSignature: prereg?.memoSignature ?? null, scoredFrom: PREREG.scoredFrom },
    units, windows, summaries,
    dryRun: { windows: dry, note: "Boards committed before the scoring start are collected but never scored." },
    events,
    samples: { days: days.length, first: samples[0]?.t ?? null, last: samples[samples.length - 1]?.t ?? null, lines: samples.length },
    v3: { version: ADDENDUM3.version, baselines: ADDENDUM3.baselines, groundTruth: ADDENDUM3.groundTruth, liq: PREREG.horizonsH.map((h) => ({ horizonH: h, groups: summariseLiq(windows, h) })) },
    v2: { version: ADDENDUM2.version, primary: ADDENDUM2.primary, draws: ADDENDUM2.draws, summaries: PREREG.horizonsH.flatMap((h) => KINDS2.map((k) => summarise2(windows, k, h))) },
  };
  await store.putJSON("record/forward.json", out);
  const s = summaries[0];
  log(`forward: ${units.length} daily boards, ${windows.length} windows, 24 h flare-ups ${s.events}/${s.scored} scored`);
  return out;
}

if (require.main === module) {
  scoreForward().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
