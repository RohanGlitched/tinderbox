import { NextResponse } from "next/server";
import { apiHeaders } from "@/lib/http";
import { CG_DAILY_CAP, getBoard, getCallsOn, getCgKey } from "@/lib/data";
import { getStore } from "@/lib/store";
import { isSealedSnapshot } from "@/lib/store";
import { STALE_BY_SOURCE } from "@/lib/model/params";

export const revalidate = 30;

// What each input is and how often the worker refreshes it, so the ages below can be read without the source code.
const WHAT: Record<string, { what: string; refreshMin: number }> = {
  underlyings: { what: "Coingecko underlying: price and aggregate open interest", refreshMin: 5 },
  venues: { what: "Coingecko derivatives exchanges: open interest, last and index price per venue", refreshMin: 15 },
  hyperliquid: { what: "Hyperliquid mark, oracle and funding", refreshMin: 15 },
  depth: { what: "Coingecko spot tickers with depth: the +-2% books", refreshMin: 120 },
  pools: { what: "Coingecko onchain pools on Solana", refreshMin: 120 },
  prices: { what: "Coingecko 14-day hourly price and volume history (the entry-price map)", refreshMin: 120 },
  jupiter: { what: "Jupiter quote ladders ($100 to $1M, both directions)", refreshMin: 120 },
};

// Freshness of every input the board rests on, when each worker job last ran, and the Coingecko call budget.
// Read from the stored board and worker state only: no upstream call, no per-viewer cost. CDN-cached.
export async function GET() {
  const now = Date.now();
  const [board, key, state] = await Promise.all([getBoard(), getCgKey(), getStore().getJSON<{ lastRun: Record<string, number> }>("worker/state.json")]);
  if (!board) return NextResponse.json({ ok: false, error: "No board has been computed yet." }, { status: 503 });
  const calls = await getCallsOn(new Date(now).toISOString().slice(0, 10));
  const sources: Record<string, { oldestMs: number; newestMs: number; ageMin: number; limitMin: number; ok: boolean; what?: string; refreshMin?: number }> = {};
  for (const s of board.slats) {
    for (const [k, t] of Object.entries(s.ages)) {
      const cur = sources[k] ?? { oldestMs: Infinity, newestMs: 0, ageMin: 0, limitMin: 0, ok: true };
      cur.oldestMs = Math.min(cur.oldestMs, t);
      cur.newestMs = Math.max(cur.newestMs, t);
      sources[k] = cur;
    }
  }
  for (const [k, v] of Object.entries(sources)) {
    v.ageMin = Math.round((now - v.oldestMs) / 60_000);
    v.limitMin = Math.round((STALE_BY_SOURCE[k] ?? 2 * 3600_000) / 60_000);
    v.ok = v.ageMin <= v.limitMin;
    v.what = WHAT[k]?.what;
    v.refreshMin = WHAT[k]?.refreshMin;
  }
  const jobs = Object.fromEntries(Object.entries(state?.lastRun ?? {}).map(([k, t]) => [k, { lastRun: t, ageMin: Math.round((now - t) / 60_000) }]));
  // v1.8: the Mumbai legs and the on-chain Drift read run outside the VM, so their ages come from the files they write
  const rd = async <T extends { at: number }>(k: string) => { try { return await getStore().getJSON<T>(k); } catch { return null; } };
  const [indiaSlow, indiaFast, drift, fastTargets] = await Promise.all([rd<{ at: number; books: number; errors?: string[] }>("micro/india.json"), rd<{ at: number; books: number; errors?: string[] }>("micro/india-fast.json"), rd<{ at: number; slot: number; checks: { read: number; verified: number } }>("solana/drift.json"), rd<{ at: number; coins: { id: string }[] }>("micro/targets-fast.json")]);
  const ageOf = (x: { at: number } | null) => (x ? { at: x.at, ageMin: Math.round((now - x.at) / 60_000) } : null);
  const own = board.slats.flatMap((sl) => sl.freshness?.oiOwn.map((o) => ({ coin: sl.coin, venue: o.venue, usd: o.usd, aggregatorUsd: o.aggregatorUsd, ageMin: o.ageMin })) ?? []);
  const freshness = {
    note: "The 15-minute leg: the VM job fast (Gate, Bitget, Coinbase, KuCoin, MEXC) and the Mumbai job tinderbox-india-fast (Binance and Bybit books and open interest) re-read the hero markets; every other market keeps the 2-hour read.",
    indiaFast: indiaFast ? { ...ageOf(indiaFast), books: indiaFast.books, errors: (indiaFast.errors ?? []).length, expectedEveryMin: 15 } : null,
    indiaSlow: indiaSlow ? { ...ageOf(indiaSlow), books: indiaSlow.books, expectedEveryMin: 120 } : null,
    drift: drift ? { ...ageOf(drift), slot: drift.slot, marketsRead: drift.checks.read, marketsVerified: drift.checks.verified, expectedEveryMin: 30 } : null,
    fastMarkets: fastTargets ? fastTargets.coins.map((c) => c.id) : [],
    oiOwnInUse: own,
    oiOwnVenues: own.length,
  };
  const cg = calls.coingecko ?? 0;
  const sealed = isSealedSnapshot();
  // A local install reads the sealed snapshot shipped in data/store: its inputs are as old as the seal, so the freshness checks do not apply and ok means "the snapshot is complete".
  const fresh = Object.values(sources).every((v) => v.ok) && (now - board.at) / 60_000 < 20;
  const ok = sealed ? board.slats.length > 0 : fresh;
  return NextResponse.json(
    {
      ok, status: sealed ? "sealed-snapshot" : fresh ? "live" : "stale",
      note: sealed ? "This install reads the sealed snapshot in data/store (the board the repository was sealed with), not live data: input ages below are measured against the seal, so they exceed the live limits by design. The live service is at the URL in the README." : undefined,
      now, boardAt: board.at, boardAgeMin: Math.round((now - board.at) / 60_000), version: board.version,
      sources, jobs, freshness,
      callsToday: calls,
      coingecko: { callsToday: cg, dailyCap: CG_DAILY_CAP, shareOfCap: Number((cg / CG_DAILY_CAP).toFixed(3)) },
      markets: { rated: board.slats.filter((s) => !s.cannotRate).length, cannotRate: (board.unrated ?? []).length },
    },
    { status: !ok && !sealed ? 503 : 200, headers: apiHeaders({ "cache-control": "public, s-maxage=30, stale-while-revalidate=120" }) },
  );
}
