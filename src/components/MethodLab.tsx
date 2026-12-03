"use client";
import { useState } from "react";
import { CLASSES, type ClassId } from "@/lib/model/params";
import { kfmt, label, pct, usd } from "@/lib/format";
import type { SlimRow } from "@/app/_lib/terminal";
import { Chip } from "@/components/bits";

const KMIN = 0.3, KMAX = 200;
const pos = (k: number) => (Math.log(Math.min(Math.max(k, KMIN), KMAX) / KMIN) / Math.log(KMAX / KMIN)) * 100;
const BANDS: { id: ClassId; a: number; b: number }[] = [
  { id: "low", a: KMIN, b: 0.5 }, { id: "moderate", a: 0.5, b: 1.5 }, { id: "high", a: 1.5, b: 4 }, { id: "veryhigh", a: 4, b: 10 }, { id: "extreme", a: 10, b: KMAX },
];
const rule = (c: ClassId) => (c === "low" ? "k < 0.5" : `k ≥ ${CLASSES.find((x) => x.id === c)!.min}`);

export function MethodLab({ rows, dangerCoin }: { rows: SlimRow[]; dangerCoin: string | null }) {
  const sorted = [...rows].sort((a, b) => b.k - a.k);
  const [coin, setCoin] = useState(dangerCoin && rows.some((r) => r.coin === dangerCoin) ? dangerCoin : sorted[0].coin);
  const r = rows.find((x) => x.coin === coin) ?? sorted[0];
  const def = CLASSES.find((c) => c.id === r.cls)!;
  const up = r.side === "up";
  const counts = Object.fromEntries(CLASSES.map((c) => [c.id, rows.filter((x) => x.cls === c.id).length])) as Record<ClassId, number>;
  return (
    <>
      <div className="panel wx" data-c={r.cls} style={{ gridColumn: "auto" }} id="worked">
        <div className="bar">
          <div className="bar-t"><span className="dot" /><b>WORKED EXAMPLE</b></div>
          <label className="sel-wrap">
            <span className="sr">Market</span>
            <select className="input" style={{ width: "auto", minHeight: 40 }} value={coin} onChange={(e) => setCoin(e.target.value)}>
              {sorted.map((x) => <option key={x.coin} value={x.coin}>{x.symbol} · {kfmt(x.k)}×</option>)}
            </select>
          </label>
        </div>
        <div className="wx-body" aria-live="polite">
          <div className="cr"><span className="k">Fuel</span><span className="d">Leveraged {up ? "short" : "long"} positions that a price move can force-close<em>of {usd(r.oi)} total open interest</em></span><span className="v">{usd(r.levOi)}</span></div>
          <div className="cr"><span className="k">Q</span><span className="d">The liquidations we test for: 10% of the fuel<em>a {up ? "+" : "−"}{(r.moveQ * 100).toFixed(1)}% price move reaches it</em></span><span className="v">{usd(r.q)}</span></div>
          <div className="cr"><span className="k">Spark</span><span className="d">Spot {up ? "buying" : "selling"} needed to move the price that far<em>Solana pools pay {pct(r.solanaShare, 0)} of it</em></span><span className="v">{usd(r.spark)}</span></div>
          <div className="cr"><span className="k">k</span><span className="d">Ignition: leveraged positions inside the range per $1 of spot<em>{usd(r.q)} ÷ {usd(r.spark)}</em></span><span className="v">{kfmt(r.k)}×</span></div>
          <div className="cr res"><span className="k">Rating</span><span className="d">{def.meaning}<em>{rule(r.cls)}</em></span><span className="v"><Chip c={r.cls} /></span></div>
        </div>
      </div>
      <div className="panel" style={{ gridColumn: "1 / -1" }} id="ruler">
        <div className="bar">
          <div className="bar-t"><span className="dot" /><b>IGNITION k · ALL {rows.length} MARKETS</b><span className="muted">log scale · pick a tick to load it above</span></div>
        </div>
        <div className="ruler">
          {BANDS.map((b) => {
            const l = pos(b.a), w = pos(b.b) - l;
            return (
              <div key={b.id} data-c={b.id}>
                <div className="band" style={{ left: `${l}%`, width: `calc(${w}% - 3px)` }} />
                <div className="bn" style={{ left: `${l + w / 2}%` }}>{label(b.id)}</div>
              </div>
            );
          })}
          {[0.5, 1.5, 4, 10].map((v) => <div key={v} className="bl" style={{ left: `${pos(v)}%` }}>{v}</div>)}
          {rows.map((x) => (
            <button key={x.coin} type="button" className={`rt-tick${x.coin === coin ? " sel" : ""}`} data-edge={pos(x.k) > 80 ? "r" : pos(x.k) < 14 ? "l" : undefined} style={{ left: `${pos(x.k)}%` }} aria-label={`${x.symbol}, k ${kfmt(x.k)}`} aria-pressed={x.coin === coin} onClick={() => setCoin(x.coin)}>
              <span className="tt">{x.symbol} {kfmt(x.k)}×</span>
            </button>
          ))}
          <div className="ruler-axis">dollars of liquidations per $1 of spot →</div>
        </div>
        <div className="class-table">
          {CLASSES.map((c) => (
            <div className="ct" key={c.id} data-c={c.id}>
              <div className="nm"><i className="sw" />{c.label}</div>
              <div className="rule">{rule(c.id)} · {counts[c.id]} markets</div>
              <p>{c.meaning}.</p>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
