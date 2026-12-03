import { NextResponse } from "next/server";
import { getMarket } from "@/lib/data";
import { ATTRIBUTION } from "@/lib/attribution";
import { cascade, rateSide, spend } from "@/lib/model/model";
import { SCENARIOS, type ScenarioId, type Side } from "@/lib/model/params";

// Pure model on stored inputs: no upstream call per request.
export async function GET(req: Request) {
  const u = new URL(req.url);
  const coin = u.searchParams.get("coin") ?? "";
  const side = (u.searchParams.get("side") === "down" ? "down" : "up") as Side;
  const sc = (["cautious", "central", "hot"].includes(u.searchParams.get("scenario") ?? "") ? u.searchParams.get("scenario") : "central") as ScenarioId;
  const solanaOnly = u.searchParams.get("solana_only") === "true";
  const usdParam = u.searchParams.get("usd");
  if (!coin.trim()) {
    return NextResponse.json(
      {
        error: "Missing the coin parameter.",
        usage: "GET /api/v1/spark?coin=<symbol or Coingecko id>[&side=up|down][&scenario=cautious|central|hot][&usd=<dollars of spot>][&solana_only=true]",
        example: "/api/v1/spark?coin=SOL&side=down&usd=150000",
        markets: "List the rated markets at /api/v1/board (slats[].symbol).",
      },
      { status: 400, headers: { "access-control-allow-origin": "*", "cache-control": "public, s-maxage=60" } },
    );
  }
  const m = await getMarket(coin);
  if (!m) return NextResponse.json({ error: `No rated perp market for “${coin}”.` }, { status: 404 });
  const p = m.params?.[sc] ?? SCENARIOS[sc];
  const rating = rateSide(m.inputs, side, p);
  const body: Record<string, unknown> = {
    coin: m.coin, symbol: m.symbol, side, scenario: sc, ratedAt: m.at, model: m.version,
    q: rating.q, moveQ: rating.moveQ, spark: rating.spark, k: rating.k, class: rating.cls,
    sparkSolana: rating.sparkSolana, sparkCex: rating.sparkCex,
  };
  if (usdParam) {
    const usd = Number(usdParam);
    if (!(usd > 0 && usd <= 1e10)) return NextResponse.json({ error: "usd must be a positive number of dollars." }, { status: 400 });
    const r = spend(m.inputs, side, p, usd, solanaOnly ? "solana" : "spot");
    const c = cascade(r.F, r.f, usd, p, side);
    body.spend = { usd, move: r.x, liquidated: r.burn, ignition: r.k, solanaLeg: r.solanaLeg, cascade: { finalMove: c.finalMove, burn: c.burn, steps: c.steps } };
  }
  return NextResponse.json({ ...body, attribution: ATTRIBUTION }, { headers: { "access-control-allow-origin": "*", "cache-control": "public, s-maxage=60, stale-while-revalidate=300" } });
}
