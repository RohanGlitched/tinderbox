import { NextResponse } from "next/server";
import { getMarket } from "@/lib/data";

export const revalidate = 60;

export async function GET(_req: Request, { params }: { params: Promise<{ coin: string }> }) {
  const { coin } = await params;
  const m = await getMarket(coin);
  if (!m) return NextResponse.json({ error: `No rated perp market for “${coin}”. Use a Coingecko id (dogwifcoin) or a symbol (WIF) from /api/v1/board.` }, { status: 404 });
  return NextResponse.json(
    { ...m, attribution: "Data provided by Coingecko (https://www.coingecko.com/en/api). On-chain data provided by GeckoTerminal." },
    { headers: { "access-control-allow-origin": "*", "cache-control": "public, s-maxage=60, stale-while-revalidate=300" } },
  );
}
