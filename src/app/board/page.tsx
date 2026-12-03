import Link from "next/link";
import { getTerminal } from "@/app/_lib/terminal";
import { Terminal } from "@/components/terminal/Terminal";
import { TableMore } from "@/components/TableMore";
import { CannotChip, CgCredit, Chip, Sec } from "@/components/bits";
import { kfmt, label, usd, utc } from "@/lib/format";

export const revalidate = 60;
export const metadata = { title: "Board", description: "Every rated perp market on a Solana token, as a map and a sortable table, worst first, with a live inspector." };

export default async function BoardPage() {
  const t = await getTerminal();
  if (!t) return <div className="wrap" style={{ padding: "80px 24px" }}><h1 className="hero-h">No board yet</h1><p className="lede" style={{ marginTop: 12 }}>The first scan has not run.</p></div>;
  const { board, rows } = t;
  return (
    <>
      <header className="bp-head">
        <div>
          <p className="eyebrow"><span className="live" aria-hidden="true" />Board · {utc(board.at)}</p>
          <h1>All rated markets</h1>
          <p className="sub">Every perp on a Solana-native token with at least $1M of open interest and a Solana pool of $50k or more. Choose a tile or a row to inspect it.</p>
        </div>
        <div className="row"><Link className="btn" href="/spark">Open the calculator</Link><Link className="btn" href="/docs">How to read it</Link></div>
      </header>
      <Terminal rows={rows} dangerCoin={board.danger?.coin ?? null} variant="full" meta={{ at: board.at, calls: `Fuel ${utc(board.scanAt, false)} · ladders ${utc(board.ladderAt.max, false)}`, solana: t.solana }} />
      {(() => {
        const rated = rows.filter((r) => !r.cannot && r.solFuel);
        const tot = rated.reduce((a, r) => a + r.tracedOi, 0), nat = rated.reduce((a, r) => a + (r.solFuel?.oi ?? 0), 0);
        const none = rated.filter((r) => (r.solFuel?.oi ?? 0) <= 0).length;
        return tot > 0 ? <p className="note wrap-wide" style={{ paddingBottom: 6 }}><b>On most Solana tokens the leverage is mostly offshore.</b> Solana-native perps (Jupiter Perps, Drift and the rest) hold {((nat / tot) * 100).toFixed(1)}% of the open interest we trace across this board, and {none} of {rated.length} rated markets have none. The rest sits on exchanges.</p> : null;
      })()}
      <div className="wrap-wide" style={{ paddingBottom: 10 }}><CgCredit onchain jup hl /></div>

      {(board.anchors ?? []).length > 0 && (
        <Sec id="anchors" eyebrow="For scale" title="Reference anchors for scale: BTC, ETH (not ranked)" sub={board.anchors![0].label} alt>
          <div className="tbl-wrap" tabIndex={0} role="group" aria-label="Reference anchors, scrollable"><table className="tbl">
            <thead><tr><th>Market</th><th>Class</th><th className="r">k</th><th className="r">Spot to ignite</th><th className="r">Q, inside the range</th><th className="r">Side</th></tr></thead>
            <tbody>{board.anchors!.map((a) => <tr key={a.coin}><td><b>{a.symbol}</b> <span className="muted">{a.name}</span></td><td>{a.cannotRate ? <CannotChip line /> : <><Chip c={a.cls}>{label(a.cls)}</Chip>{a.held ? <small className="muted"> held{a.rawCls ? `; latest raw read ${label(a.rawCls)}` : ""}</small> : null}</>}</td><td className="r num">{kfmt(a.k)}</td><td className="r num">{usd(a.spark)}</td><td className="r num">{usd(a.q)}</td><td className="r">{a.side === "up" ? "▲ squeeze" : "▼ cascade"}</td></tr>)}</tbody>
          </table></div>
          <p className="note" style={{ marginTop: 8 }}>No market rates Low under this scale, not even the deepest in crypto: k is relative to the leveraged open interest each market carries. They are not in the ranking, the counts, the hero or the sealed root. <Link href="/docs/v1-7">How anchors are rated</Link></p>
        </Sec>
      )}

      {(board.unrated ?? []).length > 0 && (
        <Sec id="cannot-rate" eyebrow="Sanity gate" title="On the board, but not rated" sub="These markets pass the listing rules, but their inputs fail our sanity checks, so we give them no class. They are left out of the counts and the daily seal, and are never scored.">
          <div className="tbl-wrap" tabIndex={0} role="group" aria-label="Markets we cannot rate, scrollable table">
            <table className="tbl stack">
              <thead><tr><th>Market</th><th>Why</th></tr></thead>
              <tbody>
                {(board.unrated ?? []).map((u) => (
                  <tr key={u.coin}><td data-label="Market"><Link href={`/m/${u.coin}`}><b>{u.symbol}</b></Link> <CannotChip line /></td><td data-label="Why">{u.reasons.join(" ")}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="note" style={{ marginTop: 10 }}>How the gate works: <Link href="/docs#cannot-rate">Cannot rate and warnings</Link>. Why these two: <Link href="/docs/audit">numbers audit</Link>.</p>
        </Sec>
      )}

      <Sec id="excluded" eyebrow="Coverage" title="Not rated, and why" sub="Tokens with a Solana mint and enough open interest that we leave out. Bridged tokens trade mostly on their home chain, so Solana spot is not their firebreak." alt>
        <TableMore noun="tokens" limit={10}
          head={<tr><th>Token</th><th className="r">Open interest</th><th>Reason</th></tr>}
          rows={board.excluded.map((e) => <tr key={e.id}><td><b>{e.symbol}</b> <span className="muted num" style={{ fontSize: 12 }}>{e.id}</span></td><td className="r num">{usd(e.oi)}</td><td>{e.reason}</td></tr>)} />
        <div className="cols2" style={{ marginTop: 28 }}>
          <div>
            <h3>Symbol folds</h3>
            <p className="note" style={{ marginBottom: 10 }}>Contract tickers that quote 1,000 tokens (1000BONK, kBONK) are folded into the parent token. Every fold is listed.</p>
            <ul style={{ margin: 0, paddingLeft: 18, color: "var(--tx2)", fontSize: 14 }}>{board.folds.map((f) => <li key={f}>{f}</li>)}</ul>
          </div>
          <div>
            <h3>Reading the map</h3>
            <p className="note">Tile area is the square root of open interest, so one giant market does not hide the rest. Colour and the five rising bars show the rating. Extreme tiles are also hatched. Rules and sources: <Link href="/docs/data">data sources and mapping</Link>.</p>
          </div>
        </div>
      </Sec>
    </>
  );
}
