"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { kfmt, label, usd } from "@/lib/format";
import { Chip } from "@/components/bits";
import { niceSpend } from "@/components/niceSpend";
import type { TermRow } from "@/app/_lib/terminal";

/** Liquidations set off by a spend, read off the stored ladder curve (log-linear between its points). */
/** Spend at which the curve reaches a liquidation total (log-linear inverse), or null when it never does. */
function spendAt(curve: [number, number][], q: number) {
  for (let i = 1; i < curve.length; i++) {
    const [a, fa] = curve[i - 1], [b, fb] = curve[i];
    if (fb >= q && fb > fa) return a * Math.pow(b / a, Math.min(1, Math.max(0, (q - fa) / (fb - fa))));
  }
  return null;
}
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
export function DangerCard({ row, onOpen }: { row: TermRow; onOpen: () => void }) {
  const up = row.side === "up";
  const act = up ? "buying" : "selling";
  const out = up ? "short" : "long";
  const presets = useMemo(() => {
    const base = niceSpend(row.spark);
    const set = [niceSpend(row.spark / 2.5), base, niceSpend(row.spark * 4)];
    return [...new Set(set)].slice(0, 3);
  }, [row.spark]);
  const [spend, setSpend] = useState(presets[Math.min(1, presets.length - 1)]);
  // the curve is the spot path; when the rating comes from the perp or index path, line the curve up on the headline spark
  const sq = row.path && row.path !== "spot" ? spendAt(row.curve, row.q) : null;
  const liq = liqAt(row.curve, sq ? spend * (sq / row.spark) : spend);
  const below = spend < row.spark * 0.98;
  return (
    <div className="dcard" data-c={row.cls}>
      <div className="dc-top">
        <span className="dc-k"><i />Most combustible now</span>
        <Chip c={row.cls} />
      </div>
      <p className="dc-big"><b>{usd(row.spark)}</b> of {act === "buying" ? "buying" : "selling"} sets off <b>{usd(row.q)}</b> of liquidations</p>
      <p className="dc-sub">{row.symbol} perps on {row.venues.slice(0, 3).join(", ")}. That is {kfmt(row.k)} dollars of forced {out === "short" ? "buying" : "selling"} for every $1 of spot.</p>
      <div className="dc-try">
        <span className="dc-l" id="try-l">Try a different spend</span>
        <div className="dc-btns" role="group" aria-labelledby="try-l">
          {presets.map((p) => (
            <button key={p} type="button" aria-pressed={spend === p} onClick={() => setSpend(p)}>{usd(p)}</button>
          ))}
        </div>
        <p className="dc-out" aria-live="polite">
          {below
            ? <>{usd(spend)} of {act} is below the spark: it sets off only <b>{usd(liq)}</b>. The cascade needs the price to move first.</>
            : <>{usd(spend)} of {act} sets off <b>{usd(liq)}</b> of {out} liquidations{spend > 0 && liq > 0 ? `, ${kfmt(liq / spend)}× the spot` : ""}.</>}
        </p>
      </div>
      <dl className="dc-paths" aria-label="The three firebreak paths">
        <div><dt>Spot</dt><dd>{kk(row.kSpot)}</dd></div>
        <div><dt>Perp books</dt><dd>{kk(row.kPerp)}</dd></div>
        <div><dt>Index</dt><dd>{kk(row.kIndex)}</dd></div>
      </dl>
      <p className="dc-why">We rate the worst of the paths, because a cascade follows the cheapest route to the price.{row.cascadeCapped ? " The model stops a runaway at +300%, an assumption, not an observation." : ""}</p>
      <p className="dc-sol"><b>{(row.solanaShare * 100).toFixed(0)}%</b> of this spark ({usd(row.sparkSolana)}) is Solana liquidity from Jupiter quotes; the rest is exchange spot. Solana perps hold {usd(row.solPerpOi)} of the open interest.</p>
      <div className="dc-go">
        <button type="button" className="btn primary" onClick={onOpen}>Inspect {row.symbol}</button>
        <Link className="btn" href={`/spark/${row.coin}`}>Open in the calculator</Link>
      </div>
    </div>
  );
}
