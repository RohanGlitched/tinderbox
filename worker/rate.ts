// Rater: stored inputs + Jupiter curves → model v1 → board/latest.json, markets/{coin}.json,
// a timestamped board snapshot, the calibration log (Loop A) and the board's Merkle root.
// Makes no network calls. Usage: npx tsx worker/rate.ts
import { log } from "./env";
import { createHash } from "node:crypto";
import { getStore } from "../src/lib/store";
import { buildMarket, classRank, type StoredCurves, type StoredInputs } from "../src/lib/build";
import { merkleRoot } from "../src/lib/model/merkle";
import { leafFor } from "../src/lib/leaf";
import { CLASSES, CLASS_INDEX, DANGER_TODAY_MIN_LEV_OI, MODEL_VERSION, type ClassId } from "../src/lib/model/params";
import type { Board, CalEntry, CalibrationSummary, MarketFile } from "../src/lib/types";

const nodeHash = async (d: Uint8Array) => new Uint8Array(createHash("sha256").update(d).digest());


function summariseCal(entries: CalEntry[]): CalibrationSummary {
  const all = entries.flatMap((e) => e.rows.map((r) => ({ ...r, e })));
  const mae = (rs: typeof all) => (rs.length ? rs.reduce((a, r) => a + Math.abs(r.err), 0) / rs.length : NaN);
  const bias = (rs: typeof all) => (rs.length ? rs.reduce((a, r) => a + r.err, 0) / rs.length : NaN);
  const latest = new Map<string, CalEntry>();
  for (const e of entries) if (!latest.has(e.coin) || latest.get(e.coin)!.at < e.at) latest.set(e.coin, e);
  const types = [...new Set(entries.map((e) => e.dominant))];
  const sizes = [...new Set(all.map((r) => r.usd))].sort((a, b) => a - b);
  return {
    sweeps: new Set(entries.map((e) => Math.round(e.at / 3600_000))).size,
    entries: entries.length,
    maeAll: mae(all),
    maeTo250k: mae(all.filter((r) => r.usd <= 250_000)),
    byToken: [...latest.values()].map((e) => {
      const rs = all.filter((r) => r.e.coin === e.coin && r.usd <= 250_000);
      return { coin: e.coin, symbol: e.symbol, dominant: e.dominant, cpmmShare: e.cpmmShare, mae: mae(rs), bias: bias(rs), n: rs.length };
    }).sort((a, b) => a.mae - b.mae),
    byType: types.map((t) => {
      const rs = all.filter((r) => r.e.dominant === t && r.usd <= 250_000);
      return { type: t, mae: mae(rs), bias: bias(rs), n: rs.length };
    }),
    bySize: sizes.map((u) => {
      const rs = all.filter((r) => r.usd === u);
      return { usd: u, mae: mae(rs), bias: bias(rs), n: rs.length };
    }),
  };
}

async function main() {
  const store = getStore();
  const now = Number(process.env.PIN_NOW) || Date.now();
  const uni = await store.getJSON<{ at: number; markets: { id: string }[]; excluded: Board["excluded"]; folds: string[]; hlConvention: Board["hlConvention"] }>("universe/latest.json");
  if (!uni) throw new Error("run worker/scan.ts first");

  const markets: MarketFile[] = [];
  for (const { id } of uni.markets) {
    const s = await store.getJSON<StoredInputs>(`inputs/${id}.json`);
    if (!s || !s.chart) {
      log(`skip ${id}: inputs missing`);
      continue;
    }
    const c = await store.getJSON<StoredCurves>(`curves/${id}.json`);
    const m = buildMarket(s, c, now, uni.folds);
    markets.push(m);
    await store.putJSON(`markets/${id}.json`, m);
  }

  // calibration log: one entry per (coin, sweep)
  const logRows = (await store.getJSON<CalEntry[]>("calibration/log.jsonl")) ?? [];
  const seen = new Set(logRows.map((e) => `${e.coin}:${e.at}`));
  for (const m of markets) {
    if (m.calibration && !seen.has(`${m.coin}:${m.calibration.at}`)) {
      await store.appendLine("calibration/log.jsonl", m.calibration);
      logRows.push(m.calibration);
    }
  }
  const calibration = summariseCal(logRows);
  await store.putJSON("calibration/summary.json", { at: now, ...calibration });

  const slats = markets.map((m) => m.slat).sort(classRank);
  const counts = Object.fromEntries(CLASSES.map((c) => [c.id, 0])) as Record<ClassId, number>;
  for (const s of slats) counts[s.worst.cls]++;
  const eligible = slats.filter((s) => s.worst.levOi >= DANGER_TODAY_MIN_LEV_OI && !s.stale.some((x) => x.startsWith("no Jupiter")));
  const top = eligible.sort(classRank)[0];
  const danger = top ? { cls: top.worst.cls, coin: top.coin, symbol: top.symbol, side: top.worst.side, sentence: top.sentence } : null;

  const leaves = markets.map(leafFor).sort((a, b) => a.coin.localeCompare(b.coin));
  const mk = await merkleRoot(leaves, nodeHash);

  // call ledger for today
  const day = new Date(now).toISOString().slice(0, 10);
  const lrows = (await store.getJSON<{ source: string }[]>(`ledger/${day}.jsonl`)) ?? [];
  const callsToday: Record<string, number> = {};
  for (const r of lrows) callsToday[r.source] = (callsToday[r.source] ?? 0) + 1;

  const ladderTimes = markets.map((m) => m.ladder?.at ?? 0).filter(Boolean);
  const board: Board = {
    version: MODEL_VERSION, at: now, scanAt: uni.at,
    ladderAt: { min: Math.min(...ladderTimes), max: Math.max(...ladderTimes) },
    danger, counts, slats: markets.map((m) => m.slat).sort(classRank),
    excluded: uni.excluded, folds: uni.folds, hlConvention: uni.hlConvention, calibration,
    merkle: { root: mk.root, leaves: leaves.map((l, i) => ({ coin: l.coin, hash: mk.leaves[i] })) },
    callsToday,
  };
  await store.putJSON("board/latest.json", board);
  await store.putJSON("board/leaves-latest.json", leaves);
  const stamp = new Date(now).toISOString().slice(0, 16).replace(/[-:]/g, "");
  await store.putJSON(`board/history/${stamp}.json`, { at: now, root: mk.root, danger, counts, leaves });

  log(`board ${new Date(now).toISOString()}  danger today: ${danger ? `${CLASSES[CLASS_INDEX[danger.cls]].label} (${danger.symbol} ${danger.side})` : "none"}  root ${mk.root.slice(0, 16)}…`);
  for (const s of board.slats) {
    const w = s.worst;
    log(`${s.symbol.padEnd(10)} ${w.side === "up" ? "▲" : "▼"} lev.OI $${(w.levOi / 1e6).toFixed(1)}M  Q $${(w.q / 1e6).toFixed(2)}M at ${(w.moveQ * 100).toFixed(1)}%  spark $${(w.spark / 1e3).toFixed(0)}k (Solana ${(w.solanaShare * 100).toFixed(0)}%)  k=${w.k.toFixed(2)}  ${w.cls}  [${s.range.cautious}–${s.range.hot}]${s.stale.length ? "  STALE: " + s.stale.join("; ") : ""}`);
  }
  log(`calibration: ${calibration.entries} entries, MAE ${(calibration.maeTo250k * 100).toFixed(2)} pp (≤ $250k), ${(calibration.maeAll * 100).toFixed(2)} pp (all rungs)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
