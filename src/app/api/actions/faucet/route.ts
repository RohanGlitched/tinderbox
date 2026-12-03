import { NextResponse } from "next/server";
import { clientIp, softLimit } from "@/lib/ratelimit";
import { ACTION_HEADERS, blockchainId, cluster } from "@/lib/solana-actions";
import { FAUCET, FaucetError, admit, buildFaucetTx, devnetConn, faucetKey, parseWallet } from "@/lib/faucet";

// Solana Action: Tinderbox devnet test-USDC faucet. GET is the card, POST {account} returns a devnet transaction the wallet signs:
// it mints test-USDC (no value) to the wallet's token account, partial-signed by the faucet key, which also pays the fee.
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const headers = () => ({ ...ACTION_HEADERS, "X-Blockchain-Ids": blockchainId("devnet"), "Cache-Control": "no-store" });
const site = (req: Request) => process.env.NEXT_PUBLIC_SITE_URL || new URL(req.url).origin;

export async function OPTIONS() {
  return new Response(null, { headers: headers() });
}

export async function GET(req: Request) {
  const base = site(req);
  return NextResponse.json(
    {
      type: "action",
      icon: `${base}/api/og/fight-2`,
      title: "Tinderbox devnet faucet: test-USDC with no value",
      description: `Mints ${FAUCET.amountUsdc} Tinderbox test-USDC to your wallet on Solana devnet, plus a little devnet SOL if you have none, so you can try the paid Fire Watch Blink end to end. Devnet only: the tokens have no value and cannot be sold. Switch your wallet to devnet first.`,
      label: "Get test-USDC",
      links: {
        actions: [
          { type: "transaction", label: `Get ${FAUCET.amountUsdc} test-USDC`, href: `${base}/api/actions/faucet` },
          { type: "external-link", label: "Faucet page", href: `${base}/faucet` },
        ],
      },
    },
    { headers: headers() },
  );
}

export async function POST(req: Request) {
  const lim = softLimit(req);
  if (lim.blocked) return lim.blocked;
  try {
    if (cluster() !== "devnet") throw new FaucetError(503, "The faucet is devnet only.");
    if (!faucetKey()) throw new FaucetError(503, "The faucet is not configured on this deployment.");
    let body: { account?: string } = {};
    try {
      body = await req.json();
    } catch {
      throw new FaucetError(400, "The request needs a JSON body with the signer's account.");
    }
    const wallet = parseWallet(body.account);
    const conn = devnetConn();
    const claim = await admit(wallet, clientIp(req), conn);
    const { tx } = await buildFaucetTx(wallet, conn, { topUp: claim.topUp, forWallet: true });
    const transaction = tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64");
    return NextResponse.json(
      {
        type: "transaction",
        transaction,
        message: `${FAUCET.amountUsdc} test-USDC${claim.topUp ? " and 0.005 devnet SOL" : ""} for ${wallet.toBase58().slice(0, 4)}…, on Solana devnet. No value. Next: try the Fire Watch Blink.`,
        links: { next: { type: "inline", action: nextCard(site(req)) } },
      },
      { headers: headers() },
    );
  } catch (e) {
    if (e instanceof FaucetError) return NextResponse.json({ message: e.message }, { status: e.status, headers: headers() });
    return NextResponse.json({ message: `The faucet could not build the claim: ${(e as Error).message.slice(0, 140)}` }, { status: 502, headers: headers() });
  }
}

/** After the claim lands, the card offers the paid Blink the tokens are for. */
function nextCard(base: string) {
  return {
    type: "action",
    icon: `${base}/api/og/fight-2`,
    title: "You have test-USDC. Now try Fire Watch.",
    description: "Watching a market for 30 days costs 1 test-USDC on devnet. The payment checker finalizes it and the market shows up under your wallet on /watch.",
    label: "Fire Watch",
    links: { actions: [{ type: "transaction", label: "Watch the most fragile market: 1 test-USDC", href: `${base}/api/actions/watch` }] },
  };
}

