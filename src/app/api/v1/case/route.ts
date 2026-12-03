import { NextResponse } from "next/server";
import { getStore } from "@/lib/store";
import { ATTRIBUTION } from "@/lib/attribution";
import { apiHeaders } from "@/lib/http";

export const revalidate = 300;

// Case files: what the boards said before a real event, what happened, and what the current model says on the stored inputs.
// GET /api/v1/case            -> the list;  GET /api/v1/case?slug=fight-2026-12-03 -> one case file.
const SLUGS: Record<string, string> = { "fight-2026-12-03": "cases/fight-20261203.json" };
export async function GET(req: Request) {
  const h = apiHeaders({ "cache-control": "public, s-maxage=300, stale-while-revalidate=3600" });
  const slug = new URL(req.url).searchParams.get("slug");
  if (!slug) return NextResponse.json({ cases: Object.keys(SLUGS).map((s) => ({ slug: s, url: `/api/v1/case?slug=${s}` })) }, { headers: h });
  const key = SLUGS[slug];
  if (!key) return NextResponse.json({ error: `No case file “${slug}”.`, cases: Object.keys(SLUGS) }, { status: 404, headers: h });
  const c = await getStore().getJSON<Record<string, unknown>>(key);
  if (!c) return NextResponse.json({ error: "Case file not built yet." }, { status: 404, headers: h });
  return NextResponse.json({ ...c, attribution: ATTRIBUTION }, { headers: h });
}
