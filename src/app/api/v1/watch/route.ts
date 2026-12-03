import { NextResponse } from "next/server";
import { getWatchStatus, subscriptionsFor } from "@/lib/watch";

// GET /api/v1/watch            -> public status of the Fire Watch service (no subscriber data)
// GET /api/v1/watch?wallet=ADDR -> that wallet's subscriptions (finalized payments only)
// CDN-cached for 30 s per URL, so a lookup never reaches storage twice in that time.
export async function GET(req: Request) {
  const wallet = new URL(req.url).searchParams.get("wallet");
  const headers = { "access-control-allow-origin": "*", "cache-control": "public, s-maxage=30, stale-while-revalidate=300" };
  if (!wallet) return NextResponse.json({ status: await getWatchStatus() }, { headers });
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)) return NextResponse.json({ error: "That is not a Solana address." }, { status: 400 });
  const subs = await subscriptionsFor(wallet);
  return NextResponse.json({ wallet, subscriptions: subs.map((s) => ({ id: s.id, coin: s.coin, startsAt: s.startsAt, endsAt: s.endsAt, active: s.active, amountUsdc: s.amountUsdc, cluster: s.cluster, telegramLinked: s.telegramLinked })), status: await getWatchStatus() }, { headers });
}
