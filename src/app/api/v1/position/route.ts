import { NextResponse } from "next/server";
import { apiHeaders } from "@/lib/http";
import { getStore } from "@/lib/store";
import { EXAMPLE_WALLET_KEY, type ExampleWallet } from "@/lib/example-wallet";
import { DEMO_HELP, PositionError, positionsFor } from "@/lib/position";

// GET /api/v1/position?wallet=<base58>: that wallet's open Jupiter Perpetuals positions, read from Solana mainnet
// (read-only), each with its liquidation price and, for markets Tinderbox rates, the spot it takes to reach it.
// The CDN caches each URL (so each wallet) for 15 s; the public RPC is only read on a cache miss.
// ?wallet=demo explains how to find a wallet with an open position (it never makes one up).
export const maxDuration = 30;

const ok = apiHeaders({ "cache-control": "public, s-maxage=15, stale-while-revalidate=30" });
const brief = apiHeaders({ "cache-control": "public, s-maxage=5" });

export async function GET(req: Request) {
  const wallet = (new URL(req.url).searchParams.get("wallet") ?? "").trim();
  if (!wallet || wallet.toLowerCase() === "demo" || wallet.toLowerCase() === "example") {
    const ex = await getStore().getJSON<ExampleWallet>(EXAMPLE_WALLET_KEY).catch(() => null);
    const liveExample = ex?.wallet ? { wallet: ex.wallet, url: `/api/v1/position?wallet=${ex.wallet}`, picked: ex.picked, checkedAt: ex.checkedAt, summary: ex.positions, message: ex.message } : null;
    return NextResponse.json({ ...DEMO_HELP, ...(liveExample ? { liveExample } : {}), ...(wallet ? {} : { error: "Pass ?wallet=<base58 address>." }) }, { status: wallet ? 200 : 400, headers: ok });
  }
  try {
    return NextResponse.json(await positionsFor(wallet), { headers: ok });
  } catch (e) {
    if (e instanceof PositionError) return NextResponse.json({ error: e.message, ...(e.help ?? {}) }, { status: e.status, headers: e.status === 400 ? ok : brief });
    return NextResponse.json({ error: `Could not read positions: ${(e as Error).message.slice(0, 160)}` }, { status: 502, headers: brief });
  }
}
