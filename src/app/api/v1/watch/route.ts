import { NextResponse } from "next/server";
import { apiHeaders } from "@/lib/http";
import { getStore } from "@/lib/store";
import { getWatchStatus, subscriptionsFor } from "@/lib/watch";
import { getDeliveries, deliverySummary } from "@/lib/alerts";
import { getWebhooks, publicWebhook } from "@/lib/webhook";

// GET /api/v1/watch            -> public status of the Fire Watch service (no subscriber data), with delivery counts
// GET /api/v1/watch?wallet=ADDR -> that wallet's subscriptions (finalized payments only), each with its masked webhook
// CDN-cached for 30 s per URL, so a lookup never reaches storage twice in that time.
export async function GET(req: Request) {
  const wallet = new URL(req.url).searchParams.get("wallet");
  const headers = apiHeaders({ "cache-control": "public, s-maxage=30, stale-while-revalidate=300" });
  const [status, deliveries] = await Promise.all([getWatchStatus(), getDeliveries()]);
  const summary = deliverySummary(deliveries);
  if (!wallet) return NextResponse.json({ status, deliveries: summary }, { headers });
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)) return NextResponse.json({ error: "That is not a Solana address." }, { status: 400 });
  const [subs, hooks] = await Promise.all([subscriptionsFor(wallet), getWebhooks(getStore())]);
  return NextResponse.json(
    {
      wallet,
      subscriptions: subs.map((s) => ({ id: s.id, coin: s.coin, startsAt: s.startsAt, endsAt: s.endsAt, active: s.active, amountUsdc: s.amountUsdc, cluster: s.cluster, telegramLinked: s.telegramLinked, webhook: publicWebhook(hooks[s.id]) })),
      status,
      deliveries: summary,
    },
    { headers },
  );
}
