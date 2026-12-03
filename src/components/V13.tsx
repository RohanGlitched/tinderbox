// Model v1.3 surfaces for /m/[coin]: traced vs aggregate open interest, the two firebreak paths,
// measured vs assumed positioning, perp books and index constituents, and the sensitivity table.
import { Chip } from "./bits";
import { kfmt, pct, usd } from "@/lib/format";
import type { MarketFile, SideSummary, Slat } from "@/lib/types";

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const SRC: Record<string, string> = { binance: "Binance", gate: "Gate", bybit: "Bybit" };

export function TracedBar({ s }: { s: Slat }) {
  const agg = s.aggregateOi ?? s.oi, traced = s.tracedOi ?? s.oi;
  const share = agg > 0 ? Math.min(1, traced / agg) : 1;
  const low = share < 0.5;
  return (
    <div className="traced">
      <div className="traced-top">
        <div><span className="lab">Rated on</span><b className="num">{usd(traced)}</b><small>traced open interest, on the venues we read</small></div>
        <div><span className="lab">Aggregate</span><b className="num">{usd(agg)}</b><small>all venues Coingecko lists, shown for context</small></div>
        <div><span className="lab">Traced share</span><b className="num">{pct(share, 0)}</b><small>{low ? "under half" : "of the aggregate"}</small></div>
      </div>
      <div className="traced-bar" role="img" aria-label={`${pct(share, 0)} of the aggregate open interest is traced to venues we read`}>
        <i style={{ width: `${Math.max(2, share * 100)}%` }} />
      </div>
      {s.solanaPerp && s.solanaPerp.oi > 0 && (
        <p className="note">Solana perp venues hold <b className="num">{usd(s.solanaPerp.oi)}</b> of it ({pct(s.solanaPerp.share, 0)} of traced): {s.solanaPerp.venues.map((v) => `${v.name} ${usd(v.oi)}`).join(", ")}.</p>
      )}
    </div>
  );
}

export function Paths({ w }: { w: SideSummary }) {
  const kIndex = (w as SideSummary & { kIndex?: number | null }).kIndex ?? null;
  const which = (w as SideSummary & { pathUsed?: string }).pathUsed ?? w.path ?? "spot";
  const lb = Boolean((w as SideSummary & { lowerBound?: boolean }).lowerBound);
  const cards: { id: string; name: string; k: number | null; text: string }[] = [
    { id: "spot", name: "Spot path", k: w.kSpot ?? null, text: `Spot you would buy or sell on exchanges and Solana to move the reference price.${which === "spot" ? ` Spark ${usd(w.spark)}.` : ""}` },
    { id: "perp", name: "Perp-book path", k: w.kPerp ?? null, text: w.kPerp != null ? `Pushing the price through the perp order books we can read (${usd(w.perpOi ?? 0)} of open interest).${w.sparkPerp ? ` Spark ${usd(w.sparkPerp)}.` : ""}` : "No readable perp book for this market, so this path is not used." },
    { id: "index", name: lb ? "Index path (lower bound)" : "Index path", k: kIndex, text: kIndex != null ? `Moving the price the perps are marked on: the ${(w as SideSummary & { indexVenue?: string | null }).indexVenue ?? "exchange"} index built from its constituent exchanges (${(w as SideSummary & { indexLeg?: string | null }).indexLeg ?? "all legs"}).${(w as SideSummary & { sparkIndex?: number | null }).sparkIndex ? ` Spark ${usd((w as SideSummary & { sparkIndex?: number | null }).sparkIndex as number)}.` : ""}` : "The index built from the constituent exchanges. Not read for this market yet." },
  ];
  return (
    <div className="paths">
      {cards.map((c) => (
        <div className="path" key={c.id} data-on={which === c.id ? "1" : undefined}>
          <span className="lab">{c.name} {which === c.id && <em>sets the rating</em>}</span>
          <b className="num">{c.k != null ? `${kfmt(c.k)}×` : "n/a"}</b>
          <small>{c.text}{c.id === "index" && lb ? " Under 80% of the index weight is priced, so this is a lower bound: shown, but it does not set the rating." : ""}</small>
        </div>
      ))}
    </div>
  );
}

export function Positioning({ s, ls }: { s: Slat; ls?: MarketFile["ls"] }) {
  const sk = s.skew;
  const rows = (rec: Record<string, number> | undefined) => Object.entries(rec ?? {});
  return (
    <div className="posn">
      <p className="lede" style={{ marginBottom: 10 }}>
        {sk?.measured && sk.longShare != null
          ? <>Positioning is <b>measured</b>: about {pct(sk.longShare, 0)} of positions are long ({sk.source}), and the model splits the fuel that way.</>
          : <>Positioning is <b>assumed</b>: no public long and short data for this market, so fuel is split 50/50 between the two sides.</>}
      </p>
      {ls && (rows(ls.topPositionsLong).length > 0 || rows(ls.accountsLong).length > 0) && (
        <div className="tbl-wrap">
          <table className="tbl">
            <thead><tr><th>Source</th><th className="r">Top traders long (by size)</th><th className="r">Accounts long</th></tr></thead>
            <tbody>
              {[...new Set([...Object.keys(ls.topPositionsLong), ...Object.keys(ls.accountsLong)])].map((k) => (
                <tr key={k}><td>{SRC[k] ?? cap(k)}</td><td className="r num">{ls.topPositionsLong[k] != null ? pct(ls.topPositionsLong[k], 0) : "—"}</td><td className="r num">{ls.accountsLong[k] != null ? pct(ls.accountsLong[k], 0) : "—"}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="note" style={{ marginTop: 8 }}>Most accounts are on the small side and most size is held by few traders, so the two columns can disagree. The rating uses the top-trader figure, which follows the money.</p>
    </div>
  );
}

export function SensTable({ rows }: { rows: NonNullable<MarketFile["sensitivity"]> }) {
  const flips = rows.filter((r) => r.flips).length;
  return (
    <>
      <p className="lede" style={{ marginBottom: 12 }}>One assumption at a time, moved from the Central setting. {flips ? <><b>{flips} of {rows.length - 1}</b> changes move the class of at least one side; they are marked.</> : <>None of the changes below moves the class of either side, so the rating does not hang on any single assumption.</>}</p>
      <div className="tbl-wrap">
        <table className="tbl">
          <thead><tr><th>Assumption</th><th>Setting</th><th>▲ Squeeze</th><th>▼ Cascade</th><th>Class moves</th></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} data-flip={r.flips ? "1" : undefined}>
                <td>{r.group}</td><td>{r.label}</td>
                <td><Chip c={r.up.cls} /> <span className="num muted" style={{ marginLeft: 6 }}>k {kfmt(r.up.k)}</span></td>
                <td><Chip c={r.down.cls} /> <span className="num muted" style={{ marginLeft: 6 }}>k {kfmt(r.down.k)}</span></td>
                <td>{r.flips ? <b>Yes</b> : <span className="muted">No</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function PerpBooks({ perp, symbol }: { perp: NonNullable<MarketFile["perp"]>; symbol: string }) {
  return (
    <>
      <h3>Perp books, ±2% depth</h3>
      <div className="tbl-wrap">
        <table className="tbl">
          <thead><tr><th>Venue</th><th className="r">Open interest</th><th className="r">Buy +2%</th><th className="r">Sell −2%</th></tr></thead>
          <tbody>
            {[...perp.venues].sort((a, b) => b.oi - a.oi).map((v) => (
              <tr key={v.id}><td>{v.name}</td><td className="r num">{usd(v.oi)}</td><td className="r num">{usd(v.up2)}</td><td className="r num">{usd(v.down2)}</td></tr>
            ))}
            <tr><td><b>Total</b></td><td className="r num"><b>{usd(perp.oi)}</b></td><td className="r num"><b>{usd(perp.up2)}</b></td><td className="r num"><b>{usd(perp.down2)}</b></td></tr>
          </tbody>
        </table>
      </div>
      <p className="note" style={{ marginTop: 8 }}>The {symbol} perp order books of the venues we can read. Their own depth is the second firebreak: the rating is the worse of this and the spot path.</p>
    </>
  );
}

export function IndexList({ index }: { index: NonNullable<MarketFile["index"]> }) {
  return (
    <>
      <h3 style={{ marginTop: 22 }}>What each perp prices off</h3>
      <div className="tbl-wrap">
        <table className="tbl">
          <thead><tr><th>Perp venue</th><th>Index built from</th><th className="r">Spot depth on those</th></tr></thead>
          <tbody>
            {index.map((x) => (
              <tr key={x.venue}>
                <td>{x.venue}</td>
                <td className="muted" style={{ fontSize: 13 }}>{x.constituents.length ? x.constituents.map((c) => `${cap(c.exchange.replace(/_/g, " "))} ${Math.round(c.weight * 100)}%`).join(", ") : "not published"}</td>
                <td className="r num">{usd(x.depthUp)} up, {usd(x.depthDown)} down</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
