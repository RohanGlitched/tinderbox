import { NextResponse } from "next/server";
import { apiHeaders } from "@/lib/http";
import { getMarket } from "@/lib/data";
import { ratingHistory, versionRuns } from "@/lib/history";
import { MODEL_VERSION } from "@/lib/model/params";
import { ATTRIBUTION } from "@/lib/attribution";

export const revalidate = 60;

// Rating history for one market from the hourly board snapshots. Every point carries the model version that produced it:
// ks from different versions are not comparable (v1.4 adds the index path, the coverage floor and depth hygiene), so `runs` splits the series at each change.
export async function GET(req: Request) {
  const coin = new URL(req.url).searchParams.get("coin") ?? "";
  const h = apiHeaders({ "cache-control": "public, s-maxage=60, stale-while-revalidate=300" });
  if (!coin.trim()) return NextResponse.json({ error: "Missing the coin parameter.", usage: "GET /api/v1/history?coin=<symbol or Coingecko id>", example: "/api/v1/history?coin=SOL" }, { status: 400, headers: h });
  const m = await getMarket(coin);
  if (!m) return NextResponse.json({ error: `No rated perp market for “${coin}”.` }, { status: 404, headers: h });
  const points = await ratingHistory(m.coin);
  return NextResponse.json({ coin: m.coin, symbol: m.symbol, currentModel: MODEL_VERSION, points, runs: versionRuns(points).map((r) => ({ v: r.v, from: r.from, to: r.to, n: r.points.length })), attribution: ATTRIBUTION }, { headers: h });
}
