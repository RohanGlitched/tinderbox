import { NextResponse } from "next/server";
import { apiHeaders } from "@/lib/http";
import { getStore } from "@/lib/store";
import { softLimit } from "@/lib/ratelimit";
import { EXAMPLE_HL_KEY, EXAMPLE_WALLET_KEY, type ExampleWallet } from "@/lib/example-wallet";
import { DEMO_HELP, PositionError, positionsFor } from "@/lib/position";
import { positionsForHl, walletKind } from "@/lib/hl-position";

// GET /api/v1/position?wallet=<address>: that address's open perp positions with their liquidation price and, for markets
// Tinderbox rates, the spot it takes to reach it. A base58 address is read from Solana mainnet (Jupiter Perpetuals, read-only);
// a 0x address (40 hex) is read from Hyperliquid's public info API (read-only).
// The CDN caches each URL (so each address) for 15 s; upstream is only read on a cache miss.
// No wallet (or ?wallet=demo) answers 200 with the help, a hint and a live example for each venue; it never makes a position up.
export const maxDuration = 30;

export async function GET(req: Request) {
  const lim = softLimit(req);
  if (lim.blocked) return lim.blocked;
  const ok = apiHeaders({ "cache-control": "public, s-maxage=15, stale-while-revalidate=30", ...lim.rl });
  const brief = apiHeaders({ "cache-control": "public, s-maxage=5", ...lim.rl });
  const wallet = (new URL(req.url).searchParams.get("wallet") ?? "").trim();
  if (!wallet || wallet.toLowerCase() === "demo" || wallet.toLowerCase() === "example") {
    const store = getStore();
    const [ex, hx] = await Promise.all([
      store.getJSON<ExampleWallet>(EXAMPLE_WALLET_KEY).catch(() => null),
      store.getJSON<ExampleWallet>(EXAMPLE_HL_KEY).catch(() => null),
    ]);
    const mk = (e: ExampleWallet | null) => (e?.wallet ? { wallet: e.wallet, url: `/api/v1/position?wallet=${e.wallet}`, picked: e.picked, checkedAt: e.checkedAt, summary: e.positions, message: e.message } : null);
    const liveExample = mk(ex), liveExampleHyperliquid = mk(hx);
    return NextResponse.json(
      {
        ...DEMO_HELP,
        hint: "Pass ?wallet=<address>: a Solana wallet (base58) for Jupiter Perps positions, or a Hyperliquid address (0x, 40 hex). Both answers say how much spot it takes to reach each liquidation price. The liveExample URLs below are real accounts with a position open when last checked.",
        accepts: ["Solana wallet (base58, 32 bytes): Jupiter Perpetuals", "Hyperliquid address (0x + 40 hex): Hyperliquid perps"],
        ...(liveExample ? { liveExample } : {}),
        ...(liveExampleHyperliquid ? { liveExampleHyperliquid } : {}),
      },
      { status: 200, headers: ok },
    );
  }
  try {
    const kind = walletKind(wallet);
    if (kind === "invalid") throw new PositionError(400, "That is not a Solana address (base58, 32 bytes) or a Hyperliquid address (0x followed by 40 hex characters).", { usage: "/api/v1/position?wallet=<Solana wallet or 0x address>", demo: "/api/v1/position (no wallet) lists live examples" });
    if (kind === "hyperliquid") return NextResponse.json(await positionsForHl(wallet), { headers: ok });
    return NextResponse.json(await positionsFor(wallet), { headers: ok });
  } catch (e) {
    if (e instanceof PositionError) return NextResponse.json({ error: e.message, ...(e.help ?? {}) }, { status: e.status, headers: e.status === 400 ? ok : brief });
    return NextResponse.json({ error: `Could not read positions: ${(e as Error).message.slice(0, 160)}` }, { status: 502, headers: brief });
  }
}
