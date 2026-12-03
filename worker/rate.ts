// Rater: stored inputs + Jupiter curves → model v1 → board/latest.json, markets/{coin}.json,
// a timestamped board snapshot, the calibration log (Loop A) and the board's Merkle root.
// Makes no network calls. Usage: npx tsx worker/rate.ts
import { log } from "./env";
import { createHash } from "node:crypto";
import { getStore } from "../src/lib/store";
import { buildMarket, classRank, type StoredCurves, type StoredInputs } from "../src/lib/build";
import { callsOn, syncLedger } from "./ledger";
import { merkleRoot } from "../src/lib/model/merkle";
import { leafFor } from "../src/lib/leaf";
import { CLASSES, CLASS_INDEX, DANGER_TODAY_MIN_LEV_OI, DANGER_TODAY_MIN_Q, MODEL_VERSION, type ClassId } from "../src/lib/model/params";
import { appendPoint, type HistPoint } from "../src/lib/smooth";
import { baselineCheck, type LiqCheckSummary } from "../src/lib/v16";
import { impactRows, summariseDrift, type DriftEntry } from "../src/lib/drift";
import type { Board, CalEntry, CalibrationSummary, MarketFile, SideSummary } from "../src/lib/types";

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
    byHour: [...new Set(entries.map((e) => Math.round(e.at / 3600_000)))].sort((a, b) => a - b).map((h) => {
      const hs = all.filter((r) => Math.round(r.e.at / 3600_000) === h && r.usd <= 250_000);
      return {
        hour: h * 3600_000, entries: new Set(hs.map((r) => r.e.coin)).size, mae: mae(hs), bias: bias(hs),
        byType: types.map((t) => { const rs = hs.filter((r) => r.e.dominant === t); return { type: t, mae: mae(rs), n: rs.length }; }).filter((x) => x.n > 0),
      };
    }),
    bySize: sizes.map((u) => {
      const rs = all.filter((r) => r.usd === u);
      return { usd: u, mae: mae(rs), bias: bias(rs), n: rs.length };
    }),
  };
}

/** Run fn over items with at most n in flight, keeping order. */
async function pmap<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) {
      const k = i++;
      out[k] = await fn(items[k]);
    }
  }));
  return out;
}

export async function rateAll(opts: { now?: number; quiet?: boolean } = {}) {
  const store = getStore();
  const now = opts.now ?? (Number(process.env.PIN_NOW) || Date.now());
  const uni = await store.getJSON<{ at: number; markets: { id: string; anchor?: boolean }[]; excluded: Board["excluded"]; folds: string[]; hlConvention: Board["hlConvention"] }>("universe/latest.json");
  if (!uni) throw new Error("run worker/scan.ts first");

  const built = await pmap(uni.markets, 8, async ({ id }) => {
    const [s, c] = await Promise.all([store.getJSON<StoredInputs>(`inputs/${id}.json`), store.getJSON<StoredCurves>(`curves/${id}.json`)]);
    if (!s || !s.chart) {
      log(`skip ${id}: inputs missing`);
      return null;
    }
    // v1.7: the headline is smoothed over the stored history of this market's rating passes (src/lib/smooth.ts)
    const histKey = `rating/hist/${id}.json`;
    const hist = (await store.getJSON<HistPoint[]>(histKey)) ?? [];
    let m: MarketFile;
    try {
      m = buildMarket(s, c, now, uni.folds, hist);
    } catch (e) {
      // an anchor that cannot be built must never stop the board
      if (uni.markets.find((x) => x.id === id)?.anchor) { log(`anchor ${id} failed: ${(e as Error).message}`); return null; }
      throw e;
    }
    await store.putJSON(`markets/${id}.json`, m);
    const pk = (x: SideSummary) => ({ k: x.k, spark: x.spark, q: x.q, moveQ: x.moveQ, cls: x.cls });
    const next = appendPoint(hist, { t: now, up: pk(m.slat.up.central), down: pk(m.slat.down.central), pub: m.slat.worst.smoothing?.pub ?? { up: m.slat.up.central.cls, down: m.slat.down.central.cls },
      // v1.8: the inputs behind the read, so the market page can chart open interest and funding over the last 24 hours (these never enter the rating)
      oi: Math.round(m.slat.oi), oiAgg: Math.round(s.underlying.oi), funding: s.underlying.funding ?? null, price: s.underlying.price, spark: m.slat.worst.spark, venueOi: Object.fromEntries(s.venues.filter((v) => v.oi > 0).map((v) => [v.id, Math.round(v.oi)])) });
    if (next.length !== hist.length || next[next.length - 1] !== hist[hist.length - 1]) await store.putJSON(histKey, next);
    return { m, s, c };
  });
  const ok = built.filter((x): x is NonNullable<typeof x> => x !== null);
  // v1.7: reference anchors (BTC, ETH) are rated by the same function but sit outside the ranking, the counts, the hero and the Merkle root
  const anchorSet = new Set(uni.markets.filter((m) => m.anchor).map((m) => m.id));
  const markets: MarketFile[] = ok.filter((x) => !anchorSet.has(x.m.coin)).map((x) => x.m);
  const anchors: NonNullable<Board["anchors"]> = ok.filter((x) => anchorSet.has(x.m.coin)).map(({ m }) => {
    const w = m.slat.worst;
    return {
      coin: m.coin, symbol: m.symbol, name: m.slat.name, image: m.slat.image, cls: w.cls, k: w.k, q: w.q, spark: w.spark, moveQ: w.moveQ, levOi: w.levOi, side: w.side, oi: m.slat.oi,
      held: Boolean(w.smoothing?.held), heldReason: (w.smoothing as { heldReason?: string } | undefined)?.heldReason ?? null, rawCls: w.smoothing?.rawCls ?? w.cls, cannotRate: Boolean(m.slat.cannotRate), reasons: (m.slat.flags ?? []).filter((x) => x.severity === "block").map((x) => x.message), at: now,
      label: `Reference anchor: the deepest spot markets, for scale. Rated by the same function as every market here from the exchange books alone (no Solana pool), outside the ranking, the counts, the day's hero and the sealed root.${w.cls === "low" ? " This is what Low looks like." : ` Even these rate ${CLASSES[CLASS_INDEX[w.cls]].label}: the scale is relative to the leveraged open interest each market carries.`}`,
    };
  });

  // calibration log: one entry per (coin, sweep); the worker is the only writer, so one write per pass
  const logRows = (await store.getJSON<CalEntry[]>("calibration/log.jsonl")) ?? [];
  const seen = new Set(logRows.map((e) => `${e.coin}:${e.at}`));
  const fresh = markets.filter((m) => m.calibration && !seen.has(`${m.coin}:${m.calibration.at}`)).map((m) => m.calibration!);
  if (fresh.length) {
    logRows.push(...fresh);
    await store.putText("calibration/log.jsonl", logRows.map((e) => JSON.stringify(e)).join("\n") + "\n");
  }
  // Loop B: when a new sweep landed, compare the previous ladder with it
  const drift = (await store.getJSON<DriftEntry[]>("calibration/drift.jsonl")) ?? [];
  const driftSeen = new Set(drift.map((d) => `${d.coin}:${d.at}`));
  const newDrift = await pmap(ok, 8, async ({ m, s, c: cur }) => {
    if (!cur || !cur.buy.length || driftSeen.has(`${m.coin}:${cur.at}`)) return null;
    const hist = (await store.list(`curves/history/${m.coin}`)).filter((k) => k.endsWith(".json"));
    const prevKey = hist.filter((k) => k < `curves/history/${m.coin}/${new Date(cur.startedAt).toISOString().slice(0, 16).replace(/[-:]/g, "")}.json`).pop();
    const prev = prevKey ? await store.getJSON<StoredCurves>(prevKey) : null;
    if (!prev || !prev.buy.length) return null;
    const mPrev = buildMarket(s, prev, now, uni.folds);
    const a = mPrev.slat.worst.sparkSolana, b = m.slat.worst.sparkSolana;
    return {
      coin: m.coin, symbol: m.symbol, at: cur.at, prevAt: prev.at, gapMin: Math.round((cur.at - prev.at) / 60_000), rows: impactRows(prev, cur),
      sparkSolana: a > 0 && b > 0 ? { prev: a, now: b, logRatio: Math.log(b / a) } : null,
      cls: { prev: mPrev.slat.worst.cls, now: m.slat.worst.cls, changed: mPrev.slat.worst.cls !== m.slat.worst.cls },
    } as DriftEntry;
  });
  const addDrift = newDrift.filter((x): x is DriftEntry => x !== null);
  if (addDrift.length) {
    drift.push(...addDrift);
    await store.putText("calibration/drift.jsonl", drift.map((e) => JSON.stringify(e)).join("\n") + "\n");
  }
  await store.putJSON("calibration/driftSummary.json", summariseDrift(drift, now));
  const calibration = summariseCal(logRows);
  await store.putJSON("calibration/summary.json", { at: now, ...calibration });

  const rated = markets.filter((m) => !m.slat.cannotRate);
  const unrated = markets.filter((m) => m.slat.cannotRate).map((m) => ({ coin: m.coin, symbol: m.symbol, reasons: (m.slat.flags ?? []).filter((x) => x.severity === "block").map((x) => x.message) }));
  const slats = rated.map((m) => m.slat).sort(classRank);
  const counts = Object.fromEntries(CLASSES.map((c) => [c.id, 0])) as Record<ClassId, number>;
  for (const s of slats) counts[s.worst.cls]++;
  const eligible = slats.filter((s) => s.worst.levOi >= DANGER_TODAY_MIN_LEV_OI && s.worst.q >= DANGER_TODAY_MIN_Q && !s.stale.some((x) => x.startsWith("no Jupiter")));
  const top = eligible.sort(classRank)[0];
  const danger = top ? { cls: top.worst.cls, coin: top.coin, symbol: top.symbol, side: top.worst.side, sentence: top.sentence, rule: `Hero candidates need leveraged OI of at least ${DANGER_TODAY_MIN_LEV_OI / 1e6} million dollars and a Q of at least ${DANGER_TODAY_MIN_Q / 1e6} million on the smoothed headline, so a thin market cannot be the day's headline.` } : null;

  const leaves = rated.map(leafFor).sort((a, b) => a.coin.localeCompare(b.coin));
  const mk = await merkleRoot(leaves, nodeHash);

  // calls today (UTC), all sources and all hosts: the worker VM and any laptop run both upload a ledger
  const day = new Date(now).toISOString().slice(0, 10);
  await syncLedger();
  const callsToday = await callsOn(day);

  const ladderTimes = markets.map((m) => m.ladder?.at ?? 0).filter(Boolean);
  const board: Board = {
    version: MODEL_VERSION, at: now, scanAt: uni.at,
    ladderAt: { min: Math.min(...ladderTimes), max: Math.max(...ladderTimes) },
    danger, counts, slats: markets.map((m) => m.slat).sort(classRank), unrated, anchors,
    excluded: uni.excluded, folds: uni.folds, hlConvention: uni.hlConvention, calibration,
    merkle: { root: mk.root, leaves: leaves.map((l, i) => ({ coin: l.coin, hash: mk.leaves[i] })) },
    callsToday,
    liqCheck: await store.getJSON<LiqCheckSummary>("record/liq-check.json"),
    baselineCheck: baselineCheck(rated.map((m) => ({ coin: m.coin, symbol: m.symbol, k: m.slat.worst.k, cls: m.slat.worst.cls, door: (m.slat.worst.pathUsed ?? m.slat.worst.path ?? "spot") as "spot" | "perp" | "index", oi: m.slat.tracedOi ?? m.slat.oi, liquidUp: m.hygiene?.liquidUp ?? 0, liquidDown: m.hygiene?.liquidDown ?? 0 }))),
  };
  await store.putJSON("board/latest.json", board);
  await store.putJSON("board/leaves-latest.json", leaves);
  const stamp = new Date(now).toISOString().slice(0, 16).replace(/[-:]/g, "");
  // one history snapshot an hour (the board itself is rewritten on every pass)
  const hourKey = stamp.slice(0, 11);
  const haveHour = (await store.list("board/history")).some((k) => k.startsWith(`board/history/${hourKey}`));
  if (!haveHour) await store.putJSON(`board/history/${stamp}.json`, { at: now, root: mk.root, danger, counts, leaves });

  log(`board ${new Date(now).toISOString()}  danger today: ${danger ? `${CLASSES[CLASS_INDEX[danger.cls]].label} (${danger.symbol} ${danger.side})` : "none"}  root ${mk.root.slice(0, 16)}…`);
  for (const s of opts.quiet ? [] : board.slats) {
    const w = s.worst;
    log(`${s.symbol.padEnd(10)} ${w.side === "up" ? "▲" : "▼"} lev.OI $${(w.levOi / 1e6).toFixed(1)}M  Q $${(w.q / 1e6).toFixed(2)}M at ${(w.moveQ * 100).toFixed(1)}%  spark $${(w.spark / 1e3).toFixed(0)}k (Solana ${(w.solanaShare * 100).toFixed(0)}%)  k=${w.k.toFixed(2)}  ${w.cls}  [${s.range.cautious}–${s.range.hot}]${s.stale.length ? "  STALE: " + s.stale.join("; ") : ""}`);
  }
  log(`calibration: ${calibration.entries} entries, MAE ${(calibration.maeTo250k * 100).toFixed(2)} pp (≤ $250k), ${(calibration.maeAll * 100).toFixed(2)} pp (all rungs)`);
}

if (require.main === module) {
  rateAll().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
