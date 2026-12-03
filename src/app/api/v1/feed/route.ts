import { getAlerts, buildFeed } from "@/lib/alerts";
import { apiHeaders } from "@/lib/http";

// GET /api/v1/feed[?format=rss] -> Atom (default) or RSS 2.0 of every market's alerts. CDN-cached.
export async function GET(req: Request) {
  const u = new URL(req.url);
  const rss = u.searchParams.get("format") === "rss";
  const site = process.env.NEXT_PUBLIC_SITE_URL || u.origin;
  const { items } = await getAlerts();
  return new Response(buildFeed(items.slice(0, 50), { site, format: rss ? "rss" : "atom" }), {
    headers: { "content-type": `${rss ? "application/rss+xml" : "application/atom+xml"}; charset=utf-8`, ...apiHeaders({ "cache-control": "public, s-maxage=30, stale-while-revalidate=120" }) },
  });
}
