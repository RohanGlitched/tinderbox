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
  const keys = await store.list("ledger");
  const out: { day: string; bySource: Record<string, number> }[] = [];
  for (const k of keys.filter((x) => x.endsWith(".jsonl"))) {
    const rows = (await store.getJSON<{ source: string }[]>(k)) ?? [];
    const by: Record<string, number> = {};
    for (const r of rows) by[r.source] = (by[r.source] ?? 0) + 1;
    out.push({ day: k.split("/").pop()!.replace(".jsonl", ""), bySource: by });
  }
  return out;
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

export { getWatchStatus, subscriptionsFor } from "./watch";
