import { NextResponse } from "next/server";
import { apiHeaders } from "@/lib/http";
import { getAddenda, getDrift, getForward, getPrereg } from "@/lib/data";

export const revalidate = 60;

// The forward test as stored by the worker: pre-registration hash and memo, counts, base rates, groups,
// every event, and the Loop B drift summary. CDN-cached; no upstream call per request.
export async function GET() {
  const [forward, prereg, drift, addenda] = await Promise.all([getForward(), getPrereg(), getDrift(), getAddenda()]);
  return NextResponse.json({ prereg, addenda, forward, drift }, { headers: apiHeaders({ "cache-control": "public, s-maxage=60, stale-while-revalidate=300" }) });
}
