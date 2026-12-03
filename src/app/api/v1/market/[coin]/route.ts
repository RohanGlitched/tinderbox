import { NextResponse } from "next/server";
import { apiHeaders } from "@/lib/http";
import { getMarket } from "@/lib/data";
import { ATTRIBUTION, DATA_TERMS } from "@/lib/attribution";

export const revalidate = 60;

export async function GET(_req: Request, { params }: { params: Promise<{ coin: string }> }) {
  const { coin } = await params;
  const m = await getMarket(coin);
  if (!m) return NextResponse.json({ error: `No rated perp market for “${coin}”. Use a Coingecko id (dogwifcoin) or a symbol (WIF) from /api/v1/board.` }, { status: 404 });
  return NextResponse.json(
    { ...m, attribution: ATTRIBUTION, terms: DATA_TERMS },
    { headers: apiHeaders({ "cache-control": "public, s-maxage=60, stale-while-revalidate=300" }) },
  );
}
