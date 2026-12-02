import Link from "next/link";
import { getBoard } from "@/lib/data";
import { Slats } from "@/components/Slats";
import { CgCredit } from "@/components/bits";
import { usd, utc } from "@/lib/format";

export const revalidate = 60;
export const metadata = { title: "All markets" };

export default async function BoardPage() {
  const board = await getBoard();
  if (!board) return <div className="wrap section"><h1 className="page-title">No board yet</h1><p className="lede">The first scan has not run.</p></div>;
  return (
    <div className="wrap">
      <section className="section-tight">
        <h1 className="page-title">All rated markets</h1>
        <p className="lede" style={{ maxWidth: "62ch" }}>
          Every perp market whose underlying is a Solana-native token with at least $1M of open interest and a Solana pool holding $50k or more. Sorted worst first. Ratings {utc(board.at)}.
        </p>
      </section>
      <section className="board" aria-label="All markets">
        <Slats slats={board.slats} />
      </section>
      <CgCredit onchain jup hl />

      <section className="section cols" aria-labelledby="ex-h">
        <div className="span-5">
          <h2 id="ex-h">Not rated, and why</h2>
          <p className="lede">Tokens with a Solana mint and enough open interest that we leave out. Bridged tokens trade mostly on their home chain, so Solana spot is not their firebreak.</p>
        </div>
        <div className="span-7">
          <table className="tbl cards">
            <thead><tr><th>Token</th><th className="r">Open interest</th><th>Reason</th></tr></thead>
            <tbody>
              {board.excluded.map((e) => (
                <tr key={e.id}><td data-l="">{e.symbol} <span className="muted" style={{ fontSize: 13 }}>{e.id}</span></td><td data-l="Open interest" className="r num">{usd(e.oi)}</td><td data-l="Reason">{e.reason}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="section cols" aria-labelledby="fold-h">
        <div className="span-5">
          <h2 id="fold-h">Symbol folds</h2>
          <p className="lede">Contract tickers that quote 1,000 tokens (1000BONK, kBONK) are folded into the parent token. Every fold is listed.</p>
        </div>
        <div className="span-7">
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {board.folds.map((f) => <li key={f}>{f}</li>)}
          </ul>
          <p className="note" style={{ marginTop: 12 }}>Rules: <Link href="/docs/data">data sources and mapping</Link>.</p>
        </div>
      </section>
    </div>
  );
}
