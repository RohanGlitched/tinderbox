import Link from "next/link";
import { MarketSearch } from "@/components/MarketSearch";
import { getBoard } from "@/lib/data";

export default async function NotFound() {
  const board = await getBoard();
  const items = (board?.slats ?? []).map((s) => ({ coin: s.coin, symbol: s.symbol, name: s.name, mint: "" }));
  return (
    <div className="wrap section-tight" style={{ paddingBottom: 40 }}>
      <h1 className="page-title">Nothing rated here</h1>
      <p className="lede" style={{ marginTop: 12, maxWidth: "56ch" }}>
        No page or perp market matches this address. If you followed a market link, the token may not have a perp yet, or it may be bridged rather than native to Solana. Search the rated markets, or go back to the board.
      </p>
      <div style={{ marginTop: 22, maxWidth: 520 }}>{items.length > 0 && <MarketSearch markets={items} />}</div>
      <p style={{ marginTop: 22 }}><Link className="btn btn-primary" href="/">Open today&apos;s board</Link></p>
    </div>
  );
}
