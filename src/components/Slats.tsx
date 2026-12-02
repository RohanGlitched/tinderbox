import Link from "next/link";
import type { Slat } from "@/lib/types";
import { kfmt, label, move, sideArrow, usd } from "@/lib/format";
import { Chip, RangeBar, TokenImg } from "./bits";

export function Slats({ slats, limit }: { slats: Slat[]; limit?: number }) {
  const rows = limit ? slats.slice(0, limit) : slats;
  return (
    <div role="table" aria-label="Fire danger by perp market, worst first">
      <div className="slat-head" role="row">
        <span role="columnheader">Market and side</span>
        <span role="columnheader" title="Leveraged open interest on the worse side (Central)">Fuel</span>
        <span role="columnheader" title="Spot needed to move the price 2%: oracle venues plus Solana">Firebreak 2%</span>
        <span role="columnheader" title="Spot needed to trigger 10% of the fuel">Spark</span>
        <span role="columnheader" title="Liquidations triggered per $1 of spot">k</span>
        <span role="columnheader">Danger</span>
      </div>
      {rows.map((s) => {
        const w = s.worst;
        const stale = s.stale.length > 0;
        return (
          <Link key={s.coin} href={`/m/${s.coin}`} className="slat" role="row" data-stale={stale} title={stale ? s.stale.join("; ") : undefined}>
            <span className="tok" role="cell">
              <TokenImg src={s.image} alt="" />
              <span className="nm">
                <b>{s.symbol}</b>
                <span className="side">{sideArrow(w.side)} {w.side === "up" ? "squeeze" : "cascade"}</span>
              </span>
            </span>
            <span className="n num" role="cell">{usd(w.levOi)}</span>
            <span className="n num" role="cell">{usd(w.firebreak2)}</span>
            <span className="n num" role="cell">{usd(w.spark)}</span>
            <span className="n num" role="cell">{kfmt(w.k)}</span>
            <span className="cls" role="cell">
              <RangeBar {...s.range} />
              <Chip c={w.cls} />
            </span>
            <span className="mob">
              {usd(w.spark)} of spot {w.side === "up" ? "buying" : "selling"} ignites {usd(w.q)} ({move(w.moveQ, w.side)}). Each $1 ignites ${kfmt(w.k)}.
              {stale && <> Greyed: {s.stale[0]}.</>}
            </span>
          </Link>
        );
      })}
    </div>
  );
}

export function SlatSkeleton({ n = 8 }: { n?: number }) {
  return (
    <div aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="slat" style={{ pointerEvents: "none" }}>
          <span className="skel" style={{ height: 22, width: "70%" }} />
          {[0, 1, 2, 3].map((j) => <span key={j} className="skel n" style={{ height: 16 }} />)}
          <span className="skel" style={{ height: 22 }} />
        </div>
      ))}
    </div>
  );
}

export function classCountLine(counts: Record<string, number>) {
  return (["extreme", "veryhigh", "high", "moderate", "low"] as const)
    .filter((c) => counts[c])
    .map((c) => ({ c, n: counts[c], label: label(c) }));
}
