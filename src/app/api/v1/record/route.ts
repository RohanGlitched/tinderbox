import { NextResponse } from "next/server";
import { getStore } from "@/lib/store";
import { getBoard, getCommits } from "@/lib/data";
import { isArchiveKey } from "@/lib/archive";
import { apiHeaders } from "@/lib/http";

export async function GET(req: Request) {
  const archive = new URL(req.url).searchParams.get("archive");
  if (!archive) {
    const board = await getBoard();
    // v1.6: the record also carries the no-model baseline ranking and the liquidation check (docs/LIQ-CHECK.md)
    return NextResponse.json({ commits: await getCommits(), baselineCheck: board?.baselineCheck ?? null, liqCheck: board?.liqCheck ?? null }, { headers: apiHeaders({ "cache-control": "public, s-maxage=60, stale-while-revalidate=300" }) });
  }
  if (!isArchiveKey(archive)) return NextResponse.json({ error: "Unknown archive." }, { status: 400 });
  const rec = await getStore().getJSON<{ at: number; root: string; leaves: unknown[] }>(archive);
  if (!rec) return NextResponse.json({ error: "Archive not found." }, { status: 404 });
  return NextResponse.json(rec, { headers: apiHeaders({ "cache-control": "public, s-maxage=3600, stale-while-revalidate=86400" }) });
}
