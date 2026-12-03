import { getAlerts, buildFeed } from "@/lib/alerts";
import { apiHeaders } from "@/lib/http";

// GET /api/v1/feed/[coin][?format=rss] -> Atom (default) or RSS 2.0 of one market's alerts. CDN-cached.
export async function GET(req: Request, ctx: { params: Promise<{ coin: string }> }) {
  const u = new URL(req.url);
  const coin = (await ctx.params).coin.toLowerCase().replace(/\.(xml|atom|rss)$/, "");
  if (!/^[a-z0-9-]{1,80}$/.test(coin)) return new Response("Bad coin id.", { status: 400 });
  const rss = u.searchParams.get("format") === "rss";
  const site = process.env.NEXT_PUBLIC_SITE_URL || u.origin;
  const { items } = await getAlerts();
  const mine = items.filter((a) => a.coin === coin).slice(0, 50);
  return new Response(buildFeed(mine, { site, coin, symbol: mine[0]?.symbol, format: rss ? "rss" : "atom" }), {
    headers: { "content-type": `${rss ? "application/rss+xml" : "application/atom+xml"}; charset=utf-8`, ...apiHeaders({ "cache-control": "public, s-maxage=30, stale-while-revalidate=120" }) },
  });
}
