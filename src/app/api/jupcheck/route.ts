import { NextResponse } from "next/server";
import { getMarket } from "@/lib/data";
import { jupQuote, USDC_MINT } from "@/lib/sources/jup";
import { flushLedger } from "@/lib/sources/http";
import { getStore } from "@/lib/store";
import { softLimit } from "@/lib/ratelimit";

/** Round a spend to two significant figures, so the 60 s edge cache collapses nearby values instead of every integer being its own key. */
const bucket = (n: number) => { const e = Math.pow(10, Math.floor(Math.log10(n)) - 1); return Math.round(n / e) * e; };

export const dynamic = "force-dynamic";

/** Interpolate the stored ladder's average cost at a size (log-linear between rungs). */
function interp(rows: { usd: number; impact: number }[], usd: number) {
  const r = [{ usd: 100, impact: 0 }, ...rows].sort((a, b) => a.usd - b.usd);
  for (let i = 1; i < r.length; i++) {
    if (usd <= r[i].usd) {
      const t = (Math.log(usd) - Math.log(r[i - 1].usd)) / (Math.log(r[i].usd) - Math.log(r[i - 1].usd));
      return r[i - 1].impact + t * (r[i].impact - r[i - 1].impact);
    }
  }
  return r[r.length - 1].impact;
}

// Live check of the Solana leg: one $100 reference quote plus one quote at the size, from Jupiter
// now, against what the stored ladder predicts. Cached 60 s per (mint, side, size).
export async function GET(req: Request) {
  const lim = softLimit(req);
  if (lim.blocked) return lim.blocked;
  const u = new URL(req.url);
  const coin = u.searchParams.get("coin") ?? "";
  const side = u.searchParams.get("side") === "down" ? "down" : "up";
  const asked = Math.round(Number(u.searchParams.get("usd")));
  if (!(asked >= 1000 && asked <= 2_000_000)) return NextResponse.json({ error: "Pick a Solana leg between $1,000 and $2,000,000 for the live check." }, { status: 400 });
  const size = bucket(asked);
  const m = await getMarket(coin);
  if (!m || !m.ladder) return NextResponse.json({ error: "This market has no stored Jupiter ladder to compare with." }, { status: 404 });
  const rows = side === "up" ? m.ladder.buy : m.ladder.sell;
  const model = interp(rows, size);
  try {
    let jupiter: number;
    if (side === "up") {
      const ref = (await jupQuote(USDC_MINT, m.mint, 100e6)).data;
      const q = (await jupQuote(USDC_MINT, m.mint, size * 1e6)).data;
      jupiter = Number(ref.outAmount) / 100 / (Number(q.outAmount) / size) - 1;
    } else {
      const ref = (await jupQuote(USDC_MINT, m.mint, 100e6)).data;
      const perUsd = Number(ref.outAmount) / 100;
      const r100 = (await jupQuote(m.mint, USDC_MINT, BigInt(Math.floor(perUsd * 100)))).data;
      const q = (await jupQuote(m.mint, USDC_MINT, BigInt(Math.floor(perUsd * size)))).data;
      jupiter = 1 - Number(q.outAmount) / size / (Number(r100.outAmount) / 100);
    }
    const err = model - jupiter;
    let logged = false;
    try {
      await getStore().appendLine("calibration/live.jsonl", { at: Date.now(), coin: m.coin, side, usd: size, model, jupiter, err, ladderAt: m.ladder.at });
      logged = true;
    } catch {
      logged = false;
    }
    await flushLedger();
    return NextResponse.json({ coin: m.coin, side, usd: size, model, jupiter, err, ladderAt: m.ladder.at, logged }, { headers: { "cache-control": "public, s-maxage=60, stale-while-revalidate=120" } });
  } catch (e) {
    const msg = String((e as Error).message);
    if (/ 400 /.test(msg)) return NextResponse.json({ error: `Jupiter found no route for ${size.toLocaleString("en-US")} dollars of ${m.symbol} right now: Solana liquidity is exhausted at this size.` }, { status: 422, headers: { "cache-control": "public, s-maxage=15" } });
    if (/ 429/.test(msg)) return NextResponse.json({ error: "Jupiter's rate limit is reached. Try again in a minute." }, { status: 429, headers: { "cache-control": "public, s-maxage=15" } });
    return NextResponse.json({ error: "Jupiter did not answer in time. Try again in a minute." }, { status: 502, headers: { "cache-control": "public, s-maxage=15" } });
  }
}
