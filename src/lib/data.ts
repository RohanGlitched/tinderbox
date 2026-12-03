// Server-side readers for the stored JSON. Pages never call upstream APIs per visitor.
import { getStore } from "./store";
import type { Board, CalEntry, CalibrationSummary, MarketFile } from "./types";

export async function getBoard() {
  return getStore().getJSON<Board>("board/latest.json");
}

export async function getMarket(idOrSymbol: string) {
  const store = getStore();
  const direct = await store.getJSON<MarketFile>(`markets/${idOrSymbol.toLowerCase()}.json`);
  if (direct) return direct;
  const board = await getBoard();
  const hit = board?.slats.find((s) => s.symbol.toLowerCase() === idOrSymbol.toLowerCase());
  return hit ? store.getJSON<MarketFile>(`markets/${hit.coin}.json`) : null;
}

export async function getCalibration() {
  const store = getStore();
  const [summary, log] = await Promise.all([
    store.getJSON<CalibrationSummary & { at: number }>("calibration/summary.json"),
    store.getJSON<CalEntry[]>("calibration/log.jsonl"),
  ]);
  return { summary, log: log ?? [] };
}

export async function getHistory() {
  const store = getStore();
  const keys = (await store.list("board/history")).slice(-72);
  const rows = await Promise.all(keys.map((k) => store.getJSON<{ at: number; root: string; danger: Board["danger"]; counts: Board["counts"] }>(k)));
  return rows.filter(Boolean) as { at: number; root: string; danger: Board["danger"]; counts: Board["counts"] }[];
}

export type Commit = { date: string; root: string; signature: string; cluster: string; memo: string; slot?: number; at: number; boardAt: number; leaves: number };
export async function getCommits() {
  return (await getStore().getJSON<Commit[]>("record/commits.json")) ?? [];
}

export async function getLedgerTotals() {
  const store = getStore();
  const keys = (await store.list("ledger")).filter((x) => x.endsWith(".jsonl"));
  const byDay = new Map<string, Record<string, number>>();
  for (const k of keys) {
    const day = k.split("/").pop()!.slice(0, 10);
    const by = byDay.get(day) ?? {};
    for (const r of (await store.getJSON<{ source: string }[]>(k)) ?? []) by[r.source] = (by[r.source] ?? 0) + 1;
    byDay.set(day, by);
  }
  return [...byDay].sort().map(([day, bySource]) => ({ day, bySource }));
}

/** Forward test (Loop C): counts, base rates, groups, events. Written by worker/forward.ts. */
export type { ForwardResult } from "./forward";
export async function getForward() {
  return getStore().getJSON<import("./forward").ForwardResult>("record/forward.json");
}

/** The pre-registration: file hash, the devnet memo that holds it, and when it was frozen. */
export type Prereg = { version: string; sha256: string; file: string; frozenAt: number; memoSignature: string | null; memo: string; cluster: string; slot?: number };
export async function getPrereg() {
  return getStore().getJSON<Prereg>("record/prereg.json");
}

/** Loop B: how far a stored Jupiter ladder drifts between sweeps. */
export async function getDrift() {
  return getStore().getJSON<import("./drift").DriftSummary>("calibration/driftSummary.json");
}

/** Coingecko spend meter, as last read from /key by the worker. */
export async function getCgKey() {
  return getStore().getJSON<Record<string, number>>("record/cgkey.json");
}

/** Pre-registration addenda (addendum 1 = model v1.2, addendum 2 = model v1.3 and the scoring additions, addendum 3 = model v1.4 and the float baselines, addendum 4 = model v1.5, addendum 5 = model v1.6), each with its devnet memo. */
export async function getAddenda() {
  const st = getStore();
  const rows = await Promise.all([st.getJSON<Prereg>("record/prereg-addendum.json"), st.getJSON<Prereg>("record/prereg-addendum-2.json"), st.getJSON<Prereg>("record/prereg-addendum-3.json"), st.getJSON<Prereg>("record/prereg-addendum-4.json"), st.getJSON<Prereg>("record/prereg-addendum-5.json"), st.getJSON<Prereg>("record/prereg-addendum-6.json"), st.getJSON<Prereg>("record/prereg-addendum-7.json")]);
  return rows.filter(Boolean) as Prereg[];
}

/** Network calls made on one UTC day, per source, summed over every host that uploaded a ledger. */
export async function getCallsOn(day: string) {
  const store = getStore();
  const out: Record<string, number> = {};
  for (const k of (await store.list("ledger")).filter((x) => x.startsWith(`ledger/${day}`) && x.endsWith(".jsonl")))
    for (const r of (await store.getJSON<{ source: string }[]>(k)) ?? []) out[r.source] = (out[r.source] ?? 0) + 1;
  return out;
}
export const CG_DAILY_CAP = 2600;

export { getWatchStatus, subscriptionsFor } from "./watch";
