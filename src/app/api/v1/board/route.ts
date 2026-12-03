import { NextResponse } from "next/server";
import { apiHeaders } from "@/lib/http";
import { getBoard } from "@/lib/data";
import { DATA_TERMS } from "@/lib/attribution";

export const revalidate = 60;

export async function GET() {
  const board = await getBoard();
  if (!board) return NextResponse.json({ error: "No board has been computed yet." }, { status: 503 });
  return NextResponse.json(
    { ...board, attribution: { data: "Data provided by Coingecko (https://www.coingecko.com/en/api)", onchain: "On-chain data provided by GeckoTerminal (https://www.geckoterminal.com)" }, terms: DATA_TERMS },
    { headers: apiHeaders({ "cache-control": "public, s-maxage=60, stale-while-revalidate=300" }) },
  );
}
