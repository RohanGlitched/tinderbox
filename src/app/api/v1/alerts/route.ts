import { NextResponse } from "next/server";
import { apiHeaders } from "@/lib/http";
import { getAlerts, getDeliveries, deliverySummary } from "@/lib/alerts";

// GET /api/v1/alerts?coin=fight-2&limit=20 -> recent fired alerts (public log) and delivery counts. CDN-cached.
export async function GET(req: Request) {
  const u = new URL(req.url);
  const coin = (u.searchParams.get("coin") || "").toLowerCase();
  const limit = Math.min(100, Math.max(1, Number(u.searchParams.get("limit")) || 20));
  const headers = apiHeaders({ "cache-control": "public, s-maxage=30, stale-while-revalidate=120" });
  if (coin && !/^[a-z0-9-]{1,80}$/.test(coin)) return NextResponse.json({ error: "Bad coin id." }, { status: 400 });
  const [alerts, deliveries] = await Promise.all([getAlerts(), getDeliveries()]);
  const items = alerts.items.filter((a) => !coin || a.coin === coin).slice(0, limit);
  return NextResponse.json({ coin: coin || null, total: alerts.total, count: items.length, alerts: items, deliveries: deliverySummary(deliveries), recentDeliveries: deliveries.items.filter((d) => !coin || d.coin === coin).slice(0, limit), feeds: { atom: coin ? `/api/v1/feed/${coin}` : "/api/v1/feed", rss: coin ? `/api/v1/feed/${coin}?format=rss` : "/api/v1/feed?format=rss" } }, { headers });
}
