import { FillLadder } from "./FillLadder";
import { V17Lines, HeldLine } from "@/components/V17Lines";
import { LivePrice } from "@/components/LivePrice";
import Link from "next/link";
import { CLASSES, CLASS_INDEX } from "@/lib/model/params";
import { kfmt, label, pct, usd } from "@/lib/format";
import { CannotChip, Chip, FlagList, TokenImg } from "@/components/bits";
import type { TermRow } from "@/app/_lib/terminal";
import { LadderChart } from "./LadderChart";

const EDGES = [0.3, 0.5, 1.5, 4, 10, 200];
const lk = (k: number) => (Math.log(Math.min(Math.max(k, 0.3), 200) / 0.3) / Math.log(200 / 0.3)) * 100;

export function Inspector({ r, hideV17 }: { r: TermRow; hideV17?: boolean }) {
  const up = r.side === "up";
  const lo = Math.min(CLASS_INDEX[r.range.cautious], CLASS_INDEX[r.range.hot]);
  const hi = Math.max(CLASS_INDEX[r.range.cautious], CLASS_INDEX[r.range.hot]);
  const kv = Number.isFinite(r.k) ? kfmt(r.k) : "∞";
  if (r.cannot) {
    const why = r.flags.filter((f) => f.severity === "block");
    return (
      <div className="insp-in" data-c="none">
        <div className="i-h">
          <TokenImg src={r.image} />
          <div>
            <h2>{r.symbol}</h2>
            <div className="sub2">no class given</div>
          </div>
          <CannotChip />
        </div>
        <p className="i-cr"><b>{r.symbol}</b> stays on the board, but we do not give it a rating: {why.some((f) => f.code === "coverage_below_floor") ? "we read too little of its open interest." : "the inputs fail our sanity checks."} It is left out of the counts and the daily seal, and it is never scored.</p>
        <div className="i-sec">Why</div>
        <FlagList flags={why} />
        {r.flags.some((f) => f.severity !== "block") && (<><div className="i-sec">Also noted</div><FlagList flags={r.flags.filter((f) => f.severity !== "block")} /></>)}
        <dl className="i-rows">
          <dt>Open interest</dt><dd>{usd(r.oi)}</dd>
          <dt>Venues</dt><dd><span className="venues">{r.venues.slice(0, 5).map((v) => <span key={v}>{v}</span>)}</span></dd>
        </dl>
        <div className="i-links">
          <Link className="btn primary" href={`/m/${r.coin}`}>See the inputs</Link>
          <Link className="btn" href="/docs/audit">Numbers audit</Link>
        </div>
      </div>
    );
  }
  const notes = r.flags.filter((f) => f.severity !== "block");
  return (
    <div className="insp-in" data-c={r.cls}>
      <div className="i-h">
        <TokenImg src={r.image} />
        <div>
          <h2>{r.symbol}</h2>
          <div className="sub2">{up ? "▲ short squeeze" : "▼ long flush"}</div>
        </div>
        <Chip c={r.cls} />
      </div>
      <p className="i-px"><LivePrice coin={r.coin} symbol={r.symbol} price={r.price} at={r.ratedAt} /></p>
      <p className="i-sent">
        <b>{r.symbol}</b>{r.v16 ? <> on {r.v16.setBy}</> : <> on {r.venues.slice(0, 3).join(", ")}</>}: <span className="n">{usd(r.spark)}</span> of {up ? "spot buying" : "spot selling"} puts <span className="n">{usd(r.q)}</span> of leveraged {up ? "shorts" : "longs"} inside the liquidation range.
      </p>
      <HeldLine cls={r.cls} smooth={r.smooth} />
      {!hideV17 && <V17Lines r24={r.r24} smooth={r.smooth} spread={r.spread} />}
      {r.v16 && !r.v16.firm && <p className="i-stab"><b>{r.v16.stab}</b>. {r.v16.flipCount} of {r.v16.stabRows} sensitivity checks move it.</p>}
      {r.fresh ? <p className="i-age">Input ages: {r.fresh.ownOi != null ? `exchange open interest ${r.fresh.ownOi} min · ` : ""}perp books {r.fresh.perp ?? "n/a"} min · spot books {r.fresh.spot ?? "n/a"} min · oldest input {r.fresh.oldest ?? "n/a"} min</p> : r.v16 && <p className="i-age">Fresh: oldest input {r.v16.oldestMin} min · perp books {r.v16.ages.perpBooks} min · depth {r.v16.ages.depth} min · Jupiter {r.v16.ages.jupiter} min</p>}
      <div className="i-3">
        <div><div className="lab" title="Fuel: the leveraged positions a move can force-close">{up ? "Shorts" : "Longs"} at risk</div><div className="val">{usd(r.levOi)}<small>leveraged {up ? "shorts" : "longs"} a move can force-close</small></div></div>
        <div><div className="lab" title="Firebreak: the spot you would have to trade to move the price 2%">Spot to move 2%</div><div className="val">{usd(r.firebreak2)}<small>{r.path === "index" ? `moves the ${r.indexVenue ?? "exchange"} index 2%` : r.path === "perp" ? "perp books, within 2%" : "spot depth within 2%"}</small></div></div>
        <div><div className="lab" title="Spark: the spot that starts a cascade. Ignition k: dollars of leveraged positions put inside the range per dollar of spot">Spot needed</div><div className="val">{usd(r.spark)}<small>${kv} of {up ? "shorts" : "longs"} per $1 of spot{r.kBand ? ` (band ${kfmt(r.kBand.low)} to ${kfmt(r.kBand.high)})` : ""}</small></div></div>
      </div>
      <div className="ladder">
        <div className="lab"><span>Liquidation ladder</span><span>spot {up ? "bought" : "sold"} →</span></div>
        <FillLadder curve={r.curve} q={r.q} spark={r.spark} side={r.side} cls={r.cls} />
      </div>
      <div>
        <div className="kscale"><span>k {kv}</span><span>ignition scale, log</span></div>
        <div className="kbar" style={{ gridTemplateColumns: EDGES.slice(1).map((e, i) => `${(lk(e) - lk(EDGES[i])).toFixed(2)}fr`).join(" ") }}>
          {CLASSES.map((c) => (
            <i key={c.id} data-c={c.id} className={c.id === r.cls ? "on" : ""} />
          ))}
          <span className="kmark" style={{ left: `calc(${lk(r.k).toFixed(1)}% - 1px)` }} />
        </div>
      </div>
      <p className="i-what">
        <b>k is ignition</b>: dollars of leveraged positions put inside the range per $1 of spot. Here $1 puts ${kv} inside it.
      </p>
      <dl className="i-rows">
        <dt>Move to reach it</dt><dd>{up ? "+" : "−"}{(r.moveQ * 100).toFixed(1)}%</dd>
        <dt>Solana share of spark</dt><dd>{pct(r.solanaShare)} ({usd(r.sparkSolana)})</dd>
        <dt>Could be</dt>
        <dd><span className="rng">{CLASSES.slice(lo, hi + 1).map((c) => <Chip key={c.id} c={c.id} line>{label(c.id)}</Chip>)}</span></dd>
        {r.oiMcap != null && <><dt>OI ÷ market cap</dt><dd>{r.oiMcap.toFixed(r.oiMcap < 10 ? 2 : 1)}×</dd></>}
        <dt>Suggested OI cap</dt><dd>{r.oiCap != null ? usd(r.oiCap) : "—"}</dd>
        <dt>Rated on</dt><dd>{usd(r.tracedOi)} traced OI</dd>
        <dt>Aggregate OI</dt><dd>{usd(r.oi)}{r.oi > 0 && r.tracedOi / r.oi < 0.5 ? <span className="muted"> ({pct(r.tracedOi / r.oi, 0)} traced)</span> : null}</dd>
        <dt>Venues</dt><dd><span className="venues">{r.venues.slice(0, 5).map((v) => <span key={v}>{v}</span>)}</span></dd>
      </dl>
      {notes.length > 0 && (<><div className="i-sec">{notes.some((f) => f.severity === "warn") ? "Read with care" : "Notes"}</div><FlagList flags={notes.slice(0, 2)} />{notes.length > 2 && <p className="note"><Link href={`/m/${r.coin}#flags`}>{notes.length - 2} more on the market page</Link></p>}</>)}
      {r.v16 && r.v16.foot.length > 0 && r.v16.foot.map((t, i) => <p key={i} className="note"><b>Note:</b> {t}</p>)}
      <div className="i-links">
        <Link className="btn primary" href={`/m/${r.coin}`}>Open {r.symbol}</Link>
        <Link className="btn" href={`/spark/${r.coin}?side=${r.side}&path=${r.path ?? "spot"}&usd=${Math.round(r.spark)}`}>Calculator</Link>
      </div>
    </div>
  );
}
