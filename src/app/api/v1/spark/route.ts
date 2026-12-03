import { NextResponse } from "next/server";
import { apiHeaders, cc } from "@/lib/http";
import { getMarket } from "@/lib/data";
import { ATTRIBUTION } from "@/lib/attribution";
import { softLimit } from "@/lib/ratelimit";
import { sparkReport, type PathId } from "@/lib/spark";
import type { ScenarioId, Side } from "@/lib/model/params";

// Pure model on stored inputs: no upstream call per request.
// One rule for the headline: the path that set the rating, on the worse side, Central, at the market's own Spark@Q spend.
export async function GET(req: Request) {
  const lim = softLimit(req);
  if (lim.blocked) return lim.blocked;
  const u = new URL(req.url);
  const coin = u.searchParams.get("coin") ?? "";
  const sideP = u.searchParams.get("side");
  const side = sideP === "down" || sideP === "up" ? (sideP as Side) : undefined; // no side: the worse side
  const scP = u.searchParams.get("scenario") ?? "";
  const sc = (["cautious", "central", "hot"].includes(scP) ? scP : "central") as ScenarioId;
  const pathP = u.searchParams.get("path");
  const path = pathP === "spot" || pathP === "perp" || pathP === "index" ? (pathP as PathId) : undefined; // no path: the rating path
  const solanaOnly = u.searchParams.get("solana_only") === "true";
  const usdParam = u.searchParams.get("usd");
  if (sideP && sideP !== "up" && sideP !== "down") return NextResponse.json({ error: "side must be up or down." }, { status: 400, headers: apiHeaders({ "cache-control": "public, s-maxage=15", ...lim.rl }) });
  if (scP && !["cautious", "central", "hot"].includes(scP)) return NextResponse.json({ error: "scenario must be cautious, central or hot." }, { status: 400, headers: apiHeaders({ "cache-control": "public, s-maxage=15", ...lim.rl }) });
  const dyn = (c = "public, s-maxage=60") => apiHeaders({ "cache-control": c, ...lim.rl });
  if (!coin.trim()) {
    return NextResponse.json(
      {
        error: "Missing the coin parameter.",
        usage: "GET /api/v1/spark?coin=<symbol or Coingecko id>[&side=up|down][&scenario=cautious|central|hot][&path=spot|perp|index][&usd=<dollars>][&solana_only=true]",
        defaults: "No side: the worse side. No path: the path that set the rating (market file slat.worst.path). No usd: the market's own Spark@Q spend. Central scenario.",
        example: "/api/v1/spark?coin=FIGHT&usd=52000",
        markets: "List the rated markets at /api/v1/board (slats[].symbol).",
      },
      { status: 400, headers: dyn() },
    );
  }
  if (pathP && !path) return NextResponse.json({ error: "path must be spot, perp or index." }, { status: 400, headers: dyn() });
  let usd: number | undefined;
  if (usdParam) {
    usd = Number(usdParam);
    if (!(usd > 0 && usd <= 1e10)) return NextResponse.json({ error: "usd must be a positive number of dollars." }, { status: 400, headers: dyn() });
  }
  const m = await getMarket(coin);
  if (!m) return NextResponse.json({ error: `No rated perp market for "${coin}".` }, { status: 404, headers: dyn() });
  const r = sparkReport(m, { side, scenario: sc, path, usd, solanaOnly });
  if (path && r.path !== path) return NextResponse.json({ error: `${m.symbol} has no ${path} path on the ${r.side} side.`, available: Object.entries(r.paths).filter(([, v]) => v).map(([k]) => k) }, { status: 404, headers: dyn() });
  const body = {
    coin: m.coin, symbol: m.symbol, ratedAt: m.at, model: m.version,
    ...r,
    spendBasis: usd == null ? "the market's own Spark@Q spend (slat.worst.spark)" : "your usd parameter",
    ...(m.slat.cannotRate ? { cannotRate: true } : {}),
  };
  return NextResponse.json({ ...body, attribution: ATTRIBUTION }, { headers: dyn(cc(60, 300)) });
}
