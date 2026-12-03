import { NextResponse } from "next/server";
import { apiHeaders } from "@/lib/http";
import { getForward } from "@/lib/data";
import { buildScoreboard } from "@/lib/scoreboard";

export const revalidate = 60;

// Interim forward-test scoreboard: scored windows so far (none until the first scored board of 5 Dec 00:05 UTC, then whatever they say).
export async function GET() {
  const f = await getForward();
  return NextResponse.json(buildScoreboard(f, Date.now()), { headers: apiHeaders({ "cache-control": "public, s-maxage=60, stale-while-revalidate=300" }) });
}
