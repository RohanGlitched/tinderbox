import { NextResponse } from "next/server";
import { clientIp, softLimit } from "@/lib/ratelimit";
import { explorerTx } from "@/lib/solana-actions";
import { FAUCET, FaucetError, parseWallet, sendClaim } from "@/lib/faucet";

// POST /api/faucet {account}: the page's door to the same faucet. The server sends the devnet mint itself (no wallet signature), for a visitor
// whose wallet cannot open a Blink. Same limits as the Blink. Devnet test-USDC only; it has no value.
export const dynamic = "force-dynamic";
export const maxDuration = 30;
const h = { "Cache-Control": "no-store" };

export async function POST(req: Request) {
  const lim = softLimit(req);
  if (lim.blocked) return lim.blocked;
  try {
    let body: { account?: string } = {};
    try {
      body = await req.json();
    } catch {
      throw new FaucetError(400, "The request needs a JSON body with the wallet address.");
    }
    const r = await sendClaim(parseWallet(body.account), clientIp(req));
    return NextResponse.json(
      { ok: true, signature: r.signature, explorer: explorerTx(r.signature, "devnet"), wallet: r.wallet, tokenAccount: r.ata, amountUsdc: FAUCET.amountUsdc, solSent: r.topUp ? 0.005 : 0, cluster: "devnet", note: "Devnet test-USDC. It has no value." },
      { headers: h },
    );
  } catch (e) {
    if (e instanceof FaucetError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status, headers: h });
    return NextResponse.json({ ok: false, error: `The faucet failed: ${(e as Error).message.slice(0, 140)}` }, { status: 502, headers: h });
  }
}
