import { NextResponse } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { softLimit } from "@/lib/ratelimit";
import { getBoard } from "@/lib/data";
import { getStore } from "@/lib/store";
import { ACTION_HEADERS, blockchainId } from "@/lib/solana-actions";
import { EXAMPLE_WALLET_KEY, type ExampleWallet } from "@/lib/example-wallet";
import { PositionError, positionsFor } from "@/lib/position";
import { isAddress } from "@/lib/sources/jupperps";
import { buildMemoTx, cached, describe, dialTo, memoText, pickPosition, remember } from "@/lib/liquidation-action";

// Solana Action: "Check my liquidation". GET is the card. POST {account} reads that wallet's open Jupiter Perpetuals positions from Solana MAINNET
// (read-only) and returns a DEVNET memo transaction, "watch my liquidation: <market> <side> liq <price>", with a message that says where the
// position liquidates and how much spot it takes to reach it. After the memo lands, links.next offers Fire Watch (see ./next).
// `?wallet=<address>` checks another wallet's positions (the signer still signs the devnet memo).
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const headers = () => ({ ...ACTION_HEADERS, "X-Blockchain-Ids": blockchainId("devnet"), "Cache-Control": "no-store" });
const site = (req: Request) => process.env.NEXT_PUBLIC_SITE_URL || new URL(req.url).origin;
const err = (message: string, status: number) => NextResponse.json({ message }, { status, headers: headers() });

async function example() {
  try {
    const e = await getStore().getJSON<ExampleWallet>(EXAMPLE_WALLET_KEY);
    return e?.wallet && isAddress(e.wallet) ? e : null;
  } catch {
    return null;
  }
}

export async function OPTIONS() {
  return new Response(null, { headers: headers() });
}

export async function GET(req: Request) {
  const base = site(req);
  const [board, ex] = await Promise.all([getBoard().catch(() => null), example()]);
  const icon = `${base}/api/og/${board?.danger?.coin ?? "fight-2"}`;
  const actions: Record<string, unknown>[] = [
    { type: "transaction", label: "Check my liquidation", href: `${base}/api/actions/liquidation` },
    {
      type: "transaction",
      label: "Check a wallet",
      href: `${base}/api/actions/liquidation?wallet={wallet}`,
      parameters: [{ name: "wallet", label: "Solana wallet address", required: true, type: "text", pattern: "^[1-9A-HJ-NP-Za-km-z]{32,44}$", patternDescription: "A Solana address (base58)" }],
    },
  ];
  if (ex) actions.push({ type: "transaction", label: "Try the example wallet", href: `${base}/api/actions/liquidation?wallet=${ex.wallet}` });
  actions.push({ type: "external-link", label: "Open the position checker", href: `${base}/position` });
  return NextResponse.json(
    {
      type: "action",
      icon,
      title: "Check my liquidation",
      description:
        "Reads your open Jupiter Perpetuals positions from Solana mainnet (read-only), finds where each liquidates, and says how much spot selling or buying it takes to reach that price on Tinderbox's firebreak. " +
        "You sign a devnet memo, \"watch my liquidation: <market> <side> liq <price>\" (switch your wallet to devnet; it moves nothing and costs fractions of a cent of devnet SOL), and the next card offers Fire Watch on that market.",
      label: "Check my liquidation",
      links: { actions },
    },
    { headers: headers() },
  );
}

export async function POST(req: Request) {
  const lim = softLimit(req);
  if (lim.blocked) return lim.blocked;
  const base = site(req);
  let account: PublicKey;
  try {
    account = new PublicKey((await req.json()).account);
  } catch {
    return err("The request needs a valid Solana account.", 400);
  }
  const target = (new URL(req.url).searchParams.get("wallet") || "").trim() || account.toBase58();
  if (!isAddress(target)) return err("That is not a Solana wallet address (base58, 32 bytes).", 400);
  let res = cached(target);
  if (!res) {
    try {
      res = await positionsFor(target);
      remember(target, res);
    } catch (e) {
      const status = e instanceof PositionError ? e.status : 502;
      return err(e instanceof PositionError ? e.message : `Could not read positions from Solana mainnet: ${(e as Error).message.slice(0, 120)}`, status);
    }
  }
  const row = pickPosition(res.positions);
  if (!row) {
    const ex = await example();
    const own = target === account.toBase58();
    return err(
      `${own ? "This wallet has" : `${target.slice(0, 4)}… has`} no open Jupiter Perpetuals position on Solana mainnet, so there is no liquidation to check. ` +
        (ex ? `Try the example wallet instead (a real account with a position open when last checked): ${dialTo(`${base}/api/actions/liquidation?wallet=${ex.wallet}`)}` : "Open a position on jup.ag/perps, or pass another wallet."),
      422,
    );
  }
  const memo = memoText(row);
  let transaction: string;
  try {
    transaction = await buildMemoTx(account, memo);
  } catch (e) {
    return err(`Solana devnet did not answer, so no transaction could be built: ${(e as Error).message.slice(0, 100)}. Try again in a minute.`, 502);
  }
  const coin = row.tinderbox.rated ? row.tinderbox.coin : "none";
  const q = new URLSearchParams({ coin, market: row.market, side: row.side, liq: String(row.liquidationPrice) });
  return NextResponse.json(
    {
      type: "transaction",
      transaction,
      message: `${describe(row, res.positions.length)} Signing records a devnet memo: "${memo}".`,
      links: { next: { type: "post", href: `${base}/api/actions/liquidation/next?${q}` } },
    },
    { headers: headers() },
  );
}
