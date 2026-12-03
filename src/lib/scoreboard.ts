// Interim forward-test scoreboard (R5): what the scored windows say so far, whatever it says. Pure: reads the stored forward result (worker/forward.ts).
// Scoring starts with the first board of 5 Dec 00:05 UTC (docs/PREREGISTRATION.md); nothing here changes a definition, a threshold or a baseline.
import { PREREG, type ForwardResult, type Summary2, type Score2 } from "./forward";

export type Scoreboard = {
  asOf: number;
  state: "waiting" | "open" | "scoring";
  scoredFrom: number;
  /** plain sentence for the home page and the film */
  headline: string;
  boards: { total: number; scored: number; dryRun: number; firstScoredBoardAt: number | null };
  windows: { horizonH: number; total: number; open: number; scored: number; excluded: number; nextCloseAt: number | null }[];
  primary: {
    event: string; horizonH: number; scored: number; events: number; days: number;
    baseRate: number | null; baseRateCI: { lo: number | null; hi: number | null };
    groups: Summary2["groups"];
    auc: { k: Score2; oiDepth: Score2; vol: Score2; oiMcap?: Score2; oiVol?: Score2 };
    kMinusVol: Summary2["kMinusVol"];
    note: string;
  } | null;
  secondary: { event: string; horizonH: number; scored: number; events: number; auc: Score2 }[];
  recentEvents: { coin: string; symbol?: string; kind: string; t: number; move: number; ratedAt: number; cls: string; k: number; horizonH: number }[];
  recentWindows: { coin: string; ratedAt: number; horizonH: number; cls: string; k: number; side: string; status: string; hardMove: boolean }[];
  honesty: string;
};

const num = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? null : x);
const f2 = (x: number | null | undefined) => (x == null ? "n/a" : x.toFixed(2));

export function buildScoreboard(f: ForwardResult | null, now: number): Scoreboard {
  const first = PREREG.scoredFrom;
  const scoredUnits = (f?.units ?? []).filter((u) => u.ratedAt >= first);
  const wins = f?.windows ?? [];
  const windows = PREREG.horizonsH.map((h) => {
    const w = wins.filter((x) => x.horizonH === h);
    const open = w.filter((x) => x.status === "open");
    return { horizonH: h, total: w.length, open: open.length, scored: w.filter((x) => x.status === "scored").length, excluded: w.filter((x) => x.status === "excluded").length, nextCloseAt: open.length ? Math.min(...open.map((x) => x.ratedAt + h * 3600_000)) : null };
  });
  const prim = f?.v2?.summaries.find((s) => s.kind === f.v2!.primary.kind && s.horizonH === f.v2!.primary.horizonH) ?? null;
  const scoredPrimary = prim?.scored ?? 0;
  const state: Scoreboard["state"] = scoredPrimary > 0 ? "scoring" : scoredUnits.length > 0 ? "open" : "waiting";
  const primary: Scoreboard["primary"] = prim
    ? {
        event: "a hard move (8% in an hour) in the rated direction within 24 h of the rating", horizonH: prim.horizonH, scored: prim.scored, events: prim.events, days: prim.days,
        baseRate: num(prim.baseRate), baseRateCI: { lo: prim.baseLo, hi: prim.baseHi }, groups: prim.groups,
        auc: { k: prim.k, oiDepth: prim.oiDepth, vol: prim.vol, oiMcap: prim.oiMcap, oiVol: prim.oiVol }, kMinusVol: prim.kMinusVol, note: prim.note,
      }
    : null;
  const secondary = (f?.v2?.summaries ?? []).filter((s) => s !== prim && s.scored > 0).map((s) => ({ event: s.kind, horizonH: s.horizonH, scored: s.scored, events: s.events, auc: s.k }));
  let headline: string;
  if (state === "waiting") headline = `No scored window yet. The first scored board is ${new Date(first).toISOString().slice(0, 16).replace("T", " ")} UTC; its first 24 h window closes a day later. This page fills in from then, whatever the result is.`;
  else if (state === "open") headline = `${scoredUnits.length} scored board${scoredUnits.length === 1 ? "" : "s"}, no window closed yet. The first 24 h window closes ${windows[0].nextCloseAt ? new Date(windows[0].nextCloseAt).toISOString().slice(0, 16).replace("T", " ") + " UTC" : "a day after the first scored board"}.`;
  else {
    const p = prim!;
    headline = `${p.scored} windows scored, ${p.events} with a hard move in the rated direction. k ranks them at AUC ${f2(p.k.auc)} (interval ${f2(p.k.lo)} to ${f2(p.k.hi)}); OI over depth ${f2(p.oiDepth.auc)}, volatility ${f2(p.vol.auc)}. ${p.events < 5 ? "Fewer than 5 events: not a result yet." : "Intervals resample whole UTC days."}`;
  }
  const recentWindows = wins.filter((x) => x.status !== "open" || true).sort((a, b) => b.ratedAt - a.ratedAt || a.coin.localeCompare(b.coin)).slice(0, 24).map((x) => ({ coin: x.coin, ratedAt: x.ratedAt, horizonH: x.horizonH, cls: x.cls, k: x.k, side: x.side, status: x.status, hardMove: Boolean(x.dirMove) }));
  return {
    asOf: now, state, scoredFrom: first, headline,
    boards: { total: f?.units.length ?? 0, scored: scoredUnits.length, dryRun: f?.dryRun.windows ?? 0, firstScoredBoardAt: scoredUnits.length ? Math.min(...scoredUnits.map((u) => u.ratedAt)) : null },
    windows, primary, secondary,
    recentEvents: (f?.events ?? []).sort((a, b) => b.t - a.t).slice(0, 12),
    recentWindows,
    honesty: "Scored exactly as frozen in docs/PREREGISTRATION.md and addenda 2 to 6, from the first board of 5 Dec 00:05 UTC. One board a day is scored, windows are 24 h and 72 h, intervals resample whole UTC days. Results are published whatever they show, with OI over depth, volatility and the float ratios beside k.",
  };
}
