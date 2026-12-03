import { softLimit } from "@/lib/ratelimit";
import { NextResponse } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { getBoard, getMarket } from "@/lib/data";
import { ACTION_HEADERS, blockchainId, buildWatchTx, cluster } from "@/lib/solana-actions";
import { label, usd } from "@/lib/format";

export const dynamic = "force-dynamic";

function headers() {
  return { ...ACTION_HEADERS, "X-Blockchain-Ids": blockchainId() };
}
function site(req: Request) {
  return process.env.NEXT_PUBLIC_SITE_URL || new URL(req.url).origin;
}

async function resolve(token: string | null) {
  const board = await getBoard();
  const id = token || board?.danger?.coin || board?.slats[0]?.coin || "";
  return getMarket(id);
}

export async function OPTIONS() {
  return new Response(null, { headers: headers() });
}

export async function GET(req: Request) {
  const u = new URL(req.url);
  const m = await resolve(u.searchParams.get("token"));
  if (!m) return NextResponse.json({ message: "No rated perp market matches that token." }, { status: 404, headers: headers() });
  const base = site(req);
  const s = m.slat;
  const price = Number(process.env.WATCH_PRICE_USDC || 1);
  const devnote = cluster() === "devnet" ? " Runs on Solana devnet during the build: pay with devnet USDC." : "";
  return NextResponse.json(
    {
      type: "action",
      icon: `${base}/api/og/${m.coin}`,
      title: `${m.symbol} fire danger: ${label(s.worst.cls)}`,
      description: `${usd(s.worst.spark)} of spot ${s.worst.side === "up" ? "buying moves" : "selling moves"} ${m.symbol} ${s.worst.side === "up" ? "+" : "−"}${(s.worst.moveQ * 100).toFixed(1)}%. Modelled: that puts ${usd(s.worst.q)} of leveraged ${s.worst.side === "up" ? "shorts" : "longs"} inside the liquidation range, not what will liquidate. Rated ${label(s.worst.cls)}, k = ${s.worst.k.toFixed(2)}. Watch it for 30 days and get a message when the class rises or the spark falls.${devnote}`,
      label: `Watch ${m.symbol}`,
      links: {
        actions: [
          {
            type: "transaction",
            label: `Watch ${m.symbol} for 30 days: ${price} USDC`,
            href: `${base}/api/actions/watch?token=${m.coin}&code={code}`,
            parameters: [{ name: "code", label: "Telegram link code from the bot (optional)", required: false, pattern: "^[A-Za-z0-9]{0,12}$", patternDescription: "Up to 12 letters and digits" }],
          },
          { type: "external-link", label: "Open the board", href: `${base}/m/${m.coin}` },
        ],
      },
    },
    { headers: headers() },
  );
}

export async function POST(req: Request) {
  const lim = softLimit(req);
  if (lim.blocked) return lim.blocked;
  const u = new URL(req.url);
  const m = await resolve(u.searchParams.get("token"));
  if (!m) return NextResponse.json({ message: "No rated perp market matches that token." }, { status: 404, headers: headers() });
  let account: PublicKey;
  try {
    const body = await req.json();
    account = new PublicKey(body.account);
  } catch {
    return NextResponse.json({ message: "The request needs a valid Solana account." }, { status: 400, headers: headers() });
  }
  const raw = (u.searchParams.get("code") || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 12);
  const code = raw === "code" ? "" : raw;
  try {
    const transaction = await buildWatchTx(account, m.coin, code);
    return NextResponse.json(
      { type: "transaction", transaction, message: `Watching ${m.symbol} for 30 days once this payment is finalized on Solana ${cluster()}.` },
      { headers: headers() },
    );
  } catch (e) {
    return NextResponse.json({ message: (e as Error).message }, { status: 422, headers: headers() });
  }
}
