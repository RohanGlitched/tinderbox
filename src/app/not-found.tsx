import Link from "next/link";
import { MarketSearch } from "@/components/MarketSearch";
import { getBoard } from "@/lib/data";

export const metadata = { title: "Not found", robots: { index: false } };

export default async function NotFound() {
  const board = await getBoard();
  const items = (board?.slats ?? []).map((s) => ({ coin: s.coin, symbol: s.symbol, name: s.name, mint: "" }));
  return (
    <div className="wrap" style={{ padding: "72px 24px 90px" }}>
      <p className="eyebrow">404 · Nothing rated here</p>
      <h1 className="hero-h" style={{ marginTop: 14, fontSize: 44, maxWidth: "20ch" }}>No page or perp market matches this address</h1>
      <p className="lede" style={{ marginTop: 14, maxWidth: "60ch", fontSize: 16 }}>
        If you followed a market link, the token may not have a perp yet, or it may be bridged rather than native to Solana. Search the rated markets, or go back to the board.
      </p>
      <div style={{ marginTop: 26, maxWidth: 520 }}>{items.length > 0 && <MarketSearch markets={items} />}</div>
      <div className="row" style={{ marginTop: 26 }}>
        <Link className="btn primary" href="/board">Open the board</Link>
        <Link className="btn" href="/">Home</Link>
        <Link className="btn" href="/docs">Read the docs</Link>
      </div>
    </div>
  );
}
