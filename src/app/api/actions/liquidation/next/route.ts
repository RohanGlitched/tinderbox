import { NextResponse } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { softLimit } from "@/lib/ratelimit";
import { getBoard } from "@/lib/data";
import { ACTION_HEADERS, blockchainId, explorerTx } from "@/lib/solana-actions";
import { memoLanded } from "@/lib/liquidation-action";

// Action chaining step for "Check my liquidation" (links.next, type "post"): the wallet POSTs {account, signature} once the memo is signed and
// sent. We look the memo up on devnet and, whether or not it is visible yet, answer with the next card: Fire Watch on the position's market.
// Fire Watch watches a market's fire-danger class and spark, not one wallet's liquidation price; the card says so.
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const headers = () => ({ ...ACTION_HEADERS, "X-Blockchain-Ids": blockchainId("devnet"), "Cache-Control": "no-store" });
const site = (req: Request) => process.env.NEXT_PUBLIC_SITE_URL || new URL(req.url).origin;

export async function OPTIONS() {
  return new Response(null, { headers: headers() });
}

export async function POST(req: Request) {
  const lim = softLimit(req);
  if (lim.blocked) return lim.blocked;
  const base = site(req);
  const u = new URL(req.url);
  let account: string, signature: string;
  try {
    const b = await req.json();
    account = new PublicKey(b.account).toBase58();
    signature = String(b.signature ?? "");
    if (!/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(signature)) throw new Error("bad signature");
  } catch {
    return NextResponse.json({ message: "The request needs the signer's account and the transaction signature." }, { status: 400, headers: headers() });
  }
  const market = (u.searchParams.get("market") || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 12) || "your market";
  const side = u.searchParams.get("side") === "short" ? "short" : "long";
  let coin = (u.searchParams.get("coin") || "none").replace(/[^a-z0-9-]/g, "").slice(0, 60);
  const board = await getBoard().catch(() => null);
  const rated = board?.slats.find((s) => s.coin === coin && !s.cannotRate);
  const landed = await memoLanded(signature, account);
  const head = landed.ok
    ? `Your devnet memo is on chain: ${landed.memo}. (${explorerTx(signature, "devnet")})`
    : "Your memo has not shown up on devnet yet; it may still be confirming.";
  let fallback = "";
  if (!rated) {
    coin = board?.danger?.coin ?? board?.slats[0]?.coin ?? "";
    fallback = ` Tinderbox does not rate ${market} on Jupiter Perps (it rates Solana-native tokens), so this offers the market it rates most dangerous today instead.`;
  }
  const sym = (rated ?? board?.slats.find((s) => s.coin === coin))?.symbol ?? market;
  return NextResponse.json(
    {
      type: "action",
      icon: `${base}/api/og/${coin || "fight-2"}`,
      title: rated ? `Watch ${sym}, the market your ${side} is in` : `Watch ${sym}`,
      description:
        `${head} Fire Watch tells you when ${sym}'s fire-danger class rises or its spark falls under your line, which is when a price like yours gets easier to reach. ` +
        `It watches the market, not your wallet or your liquidation price.${fallback} 30 days costs 1 test-USDC on devnet; get some from the faucet first if you have none.`,
      label: "Watch this liquidation",
      links: {
        actions: [
          { type: "transaction", label: `Watch ${sym} for 30 days: 1 test-USDC`, href: `${base}/api/actions/watch?token=${coin}&code={code}`, parameters: [{ name: "code", label: "Telegram link code from the bot (optional)", required: false, pattern: "^[A-Za-z0-9]{0,12}$", patternDescription: "Up to 12 letters and digits" }] },
          { type: "external-link", label: "Get devnet test-USDC", href: `${base}/faucet` },
          { type: "external-link", label: `Open ${sym} on the board`, href: `${base}/m/${coin}` },
        ],
      },
    },
    { headers: headers() },
  );
}
