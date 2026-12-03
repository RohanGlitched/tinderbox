"use client";
import { niceSpend } from "@/components/niceSpend";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { kfmt, label, usd } from "@/lib/format";
import { Chip } from "@/components/bits";
import { V17Lines } from "@/components/V17Lines";
import type { TermRow } from "@/app/_lib/terminal";

/** Liquidations set off by a spend, read off the stored ladder curve (log-linear between its points). */
export function liqAt(curve: [number, number][], spend: number) {
  if (!curve.length) return 0;
  if (spend <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) {
    if (spend <= curve[i][0]) {
      const [a, fa] = curve[i - 1], [b, fb] = curve[i];
      const t = Math.log(spend / a) / Math.log(b / a);
      return fa + (fb - fa) * t;
    }
  }
  return curve[curve.length - 1][1];
}

const kk = (v: number | null) => (v == null ? "n/a" : `${kfmt(v)}×`);

/** The first thing a visitor sees: today's most dangerous market, its one-line claim, and a spend they can try. */
type Sol = { share: number; median: number; some: number; n: number } | null;
const PATH_WORD: Record<string, string> = { spot: "the exchange spot books and Solana", perp: "the perp order books", index: "the exchange index" };
export function DangerCard({ row, onOpen, solana, rule }: { row: TermRow; onOpen: () => void; solana?: Sol; rule?: string }) {
  const up = row.side === "up";
  const act = up ? "buying" : "selling";
  const out = up ? "short" : "long";
  const presets = useMemo(() => {
    const base = Math.round(row.spark);
    const set = [base, niceSpend(row.spark * 3), niceSpend(row.spark * 10)];
    return [...new Set(set)].slice(0, 3);
  }, [row.spark]);
  const [spend, setSpend] = useState(presets[0]);
  const ks = [row.kSpot, row.kPerp, row.kIndex].filter((v): v is number => v != null && Number.isFinite(v) && v > 0);
  const spread = ks.length > 1 ? Math.max(...ks) / Math.min(...ks) : 1;
  const [wide, setWide] = useState(false);
  useEffect(() => { setWide(!window.matchMedia("(max-width:820px)").matches); }, []);
  const atHead = spend === presets[0];
  const liq = atHead ? row.q : liqAt(row.curve, spend);
  const below = spend < row.spark * 0.98;
  return (
    <div className="dcard" data-c={row.cls}>
      <div className="dc-top">
        <span className="dc-k"><i />Most combustible now</span>
        <Chip c={row.cls} />
      </div>
      <p className="dc-why1">Why this market: the highest class on the board among markets big enough to headline it. {rule ?? "Hero candidates need leveraged open interest of at least $5M and a Q of at least $1M."}</p>
      <p className="dc-big"><b>{usd(row.spark)}</b> of {act === "buying" ? "buying" : "selling"} puts <b>{usd(row.q)}</b> of leveraged {out === "short" ? "shorts" : "longs"} inside the liquidation range</p>
      <V17Lines r24={row.r24} smooth={row.smooth} spread={null} only="range" />
      {row.v16 && !row.v16.firm && <p className="dc-stab"><b>{row.v16.stab}</b>: {row.v16.flipCount} of {row.v16.stabRows} sensitivity checks move it.</p>}
      <details className="dc-more" open={wide}>
        <summary>What this number is</summary>
      <p className="dc-lb">A modelled minimum, not a forecast: the first figure is the least spot that could start the cascade. The second is leveraged positions inside the move, not liquidations that will happen: realised liquidations were a small fraction of it in our check. <Link href="/docs/liq-check">Read the check</Link></p>
      <p className="dc-sub">{row.symbol} perps on {row.venues.slice(0, 3).join(", ")}. That is {kfmt(row.k)} dollars of forced {out === "short" ? "buying" : "selling"} for every $1 of spot{row.kBand ? <> <span className="kband" title={row.kBand.source === "scenarios" ? "Range of k across the Cautious, Central and Hot scenarios" : "The model's own band for k"}>(k {kfmt(row.k)}, band {kfmt(row.kBand.low)} to {kfmt(row.kBand.high)})</span></> : null}.</p>
      <p className="dc-path">Rated on <b>{row.v16?.setBy ?? (row.path === "index" ? `the ${row.indexVenue ?? "exchange"} index` : row.path === "perp" ? "the perp books" : "the spot books")}</b>, the cheapest route to the price. The spend buttons below run along the same path.{row.v16 ? <> Inputs are at most {row.v16.oldestMin} min old.</> : null}</p>
      </details>
      <div className="dc-try">
        <span className="dc-l" id="try-l">Try a different spend</span>
        <div className="dc-btns" role="group" aria-labelledby="try-l">
          {presets.map((p) => (
            <button key={p} type="button" aria-pressed={spend === p} onClick={() => setSpend(p)}>{usd(p)}{p === presets[0] ? <small> as rated</small> : null}</button>
          ))}
        </div>
        <p className="dc-out" aria-live="polite">
          {below
            ? <>{usd(spend)} of {act} is below the spark: it puts only <b>{usd(liq)}</b> inside the range. The cascade needs the price to move first.</>
            : <>{usd(spend)} of {act} puts <b>{usd(liq)}</b> of leveraged {out === "short" ? "shorts" : "longs"} inside the range{spend > 0 && liq > 0 ? `, ${kfmt(atHead ? row.k : liq / spend)}× the spot` : ""}.</>}
        </p>
      </div>
      <dl className="dc-paths" aria-label="The three firebreak paths">
        <div data-on={row.path === "spot" ? "1" : undefined}><dt>Spot</dt><dd>{kk(row.kSpot)}</dd></div>
        <div data-on={row.path === "perp" ? "1" : undefined}><dt>Perp books</dt><dd>{kk(row.kPerp)}</dd></div>
        <div data-on={row.path === "index" ? "1" : undefined}><dt>Index{row.lowerBound ? " (lower bound)" : ""}</dt><dd>{kk(row.kIndex)}</dd></div>
      </dl>
      {spread >= 2 && <p className="dc-path">The cheapest route to the price sets the rating, and here the routes differ by {spread.toFixed(0)}×: the highest path is {kk(Math.max(...ks))}, the lowest {kk(Math.min(...ks))}. A cascade takes the cheapest one.</p>}
      {row.lowerBound && <p className="dc-path">The index figure is a lower bound: under 80% of its weight is priced, so it is shown but does not set the rating.</p>}
      <p className="dc-why">We rate the worst of the paths, because a cascade follows the cheapest route to the price.{row.cascadeCapped ? " The model stops a runaway at +300%, an assumption, not an observation." : ""}</p>
      <p className="dc-sol">{row.solanaShare >= 0.005
        ? <><b>{(row.solanaShare * 100).toFixed(0)}%</b> of this spark ({usd(row.sparkSolana)}) is Solana liquidity from Jupiter quotes; the rest is exchange spot.</>
        : <><b>0%</b> of this spark is Solana: {row.symbol}&apos;s spot and index trade on exchanges.</>}
        {solana ? <> Across the board, Solana carries <b>{(solana.share * 100).toFixed(0)}%</b> of the spark ({solana.some} of {solana.n} markets have any).</> : null} Solana perps hold {usd(row.solPerpOi)} of this market&apos;s open interest.</p>
      <div className="dc-go">
        <button type="button" className="btn primary" onClick={onOpen}>Inspect {row.symbol}</button>
        <Link className="btn" href={`/spark/${row.coin}?side=${row.side}&path=${row.path ?? "spot"}&usd=${Math.round(spend)}`}>Open in the calculator</Link>
      </div>
    </div>
  );
}
