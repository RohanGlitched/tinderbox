import { NextResponse } from "next/server";
import { getBoard } from "@/lib/data";

export const revalidate = 60;

export async function GET() {
  const board = await getBoard();
  if (!board) return NextResponse.json({ error: "No board has been computed yet." }, { status: 503 });
  return NextResponse.json(
    { ...board, attribution: { data: "Data provided by Coingecko (https://www.coingecko.com/en/api)", onchain: "On-chain data provided by GeckoTerminal (https://www.geckoterminal.com)" } },
    { headers: { "access-control-allow-origin": "*", "cache-control": "public, s-maxage=60, stale-while-revalidate=300" } },
  );
}
