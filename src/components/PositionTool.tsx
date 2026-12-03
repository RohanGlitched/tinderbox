"use client";
import { useEffect, useMemo, useState } from "react";
import { cascade, firebreak, fuelMap, invert, xMaxFor, type MarketInputs } from "@/lib/model/model";
import { SCENARIOS, type Params, type ScenarioId } from "@/lib/model/params";
import { kfmt, usd } from "@/lib/format";

type Opt = { coin: string; symbol: string };
type Mkt = { inputs: MarketInputs; params?: Record<ScenarioId, Params>; underlying: { price: number }; slat: { worst: { spark: number; moveQ: number; side: "up" | "down"; cls: string }; up: Record<ScenarioId, { spark: number; moveQ: number }>; down: Record<ScenarioId, { spark: number; moveQ: number }> } };
/** GET /api/v1/position?wallet=ADDR: that wallet's open Jupiter Perps positions with liquidation price and, where Tinderbox rates the market, the spot to reach it. */
type Pos = {
  market: string; venue?: string; direction?: string; side: "long" | "short"; sizeUsd: number; leverage: number; markPrice: number | null; liquidationPrice: number | null; move: number | null; pastLiquidation: boolean; sentence: string;
  tinderbox: { rated: true; coin: string; symbol: string; spotToReach: { usd: number | null; text: string }; sparkFirst: boolean; spark: number; classLabel: string; sentence: string } | { rated: false; reason: string };
};

const fmtPx = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "n/a" : v >= 100 ? v.toFixed(2) : v >= 1 ? v.toFixed(3) : v.toPrecision(3));
const hasLiq = (v: number | null | undefined) => v != null && Number.isFinite(v) && v > 0;
/** Typical first-tier maintenance margin rates. Venues tier them by position size, so the rate is editable and the result is an estimate. */
const VENUES: { id: string; name: string; mmr: number; note: string }[] = [
  { id: "binance", name: "Binance USD-M", mmr: 0.005, note: "0.5% to 1% in the first tier for most altcoins" },
  { id: "bybit", name: "Bybit", mmr: 0.005, note: "0.5% in the first tier for most altcoins" },
  { id: "hl", name: "Hyperliquid", mmr: 0.025, note: "half of 1 / the market's max leverage (2.5% at 20x, 5% at 10x)" },
  { id: "other", name: "Other venue", mmr: 0.01, note: "enter the maintenance margin rate your venue shows" },
];
/** "SOON long 10x entry 0.42", "long SOON 10x @ 0.42": symbol, side, leverage and entry price, in either order. */
function parseQuick(t: string) {
  const s = t.trim().replace(/[,$]/g, " ");
  const num = "([0-9]*\\.?[0-9]+)";
  const a = new RegExp(`^([A-Za-z0-9]+)\\s+(long|short)\\s+${num}\\s*x?\\s*(?:entry|@|at|from)?\\s*${num}\\s*$`, "i").exec(s);
  if (a) return { sym: a[1], side: a[2].toLowerCase() as "long" | "short", lev: Number(a[3]), entry: Number(a[4]) };
  const b = new RegExp(`^(long|short)\\s+([A-Za-z0-9]+)\\s+${num}\\s*x?\\s*(?:entry|@|at|from)?\\s*${num}\\s*$`, "i").exec(s);
  if (b) return { sym: b[2], side: b[1].toLowerCase() as "long" | "short", lev: Number(b[3]), entry: Number(b[4]) };
  return null;
}
const NO_LIQ = "No liquidation price at current margin (the cross-margin account covers it).";

/** Spot spend at which the cascade carries the price a given move, found by bisection on the model itself. */
function spendFor(x: number, side: "up" | "down", m: Mkt, p: Params) {
  const F = firebreak(m.inputs, side, p, "spot");
  const f = fuelMap(m.inputs, side, p);
  if (invert(F, 1e12, xMaxFor(side)) < x - 1e-9) return { alone: Infinity, cascade: Infinity };
  const alone = F(x);
  let lo = 1e2, hi = 1e10;
  for (let i = 0; i < 50; i++) {
    const mid = Math.sqrt(lo * hi);
    if (cascade(F, f, mid, p, side).finalMove >= x) hi = mid; else lo = mid;
  }
  return { alone, cascade: hi };
}

function Rail({ marks }: { marks: { v: number; label: string; tone: string }[] }) {
  const lo = Math.log10(1e3), hi = Math.log10(1e8);
  const at = (v: number) => Math.min(100, Math.max(0, ((Math.log10(Math.max(v, 1)) - lo) / (hi - lo)) * 100));
  return (
    <div className="rail" role="img" aria-label={marks.map((m) => `${m.label} ${usd(m.v)}`).join(", ")}>
      <div className="rail-l" />
      {marks.map((m, i) => (
        <div key={i} className={`rail-m ${m.tone}`} style={{ left: `${at(m.v)}%` }}><i /></div>
      ))}
      <div className="rail-t"><span>$1k</span><span>$10k</span><span>$100k</span><span>$1M</span><span>$10M</span><span>$100M</span></div>
      <ul className="rail-k">
        {marks.map((m, i) => <li key={i} className={m.tone}><i />{m.label} <b>{usd(m.v)}</b></li>)}
      </ul>
    </div>
  );
}

export function PositionTool({ options, initial }: { options: Opt[]; initial: string }) {
  const [coin, setCoin] = useState(initial);
  const [side, setSide] = useState<"long" | "short">("long");
  const [liqText, setLiqText] = useState("");
  const [wallet, setWallet] = useState("");
  const [hl, setHl] = useState("");
  const [wstate, setWstate] = useState<{ s: "idle" | "busy" | "none" | "error"; msg?: string; pos?: Pos[] }>({ s: "idle" });
  const [sel, setSel] = useState<Pos | null>(null);
  const [sample, setSample] = useState(false);
  const [quick, setQuick] = useState("");
  const [venue, setVenue] = useState("binance");
  const [mmrText, setMmrText] = useState("0.5");
  const [qnote, setQnote] = useState<{ ok: boolean; text: string } | null>(null);
  const [m, setM] = useState<Mkt | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let live = true;
    setM(null); setErr("");
    fetch(`/api/v1/market/${coin}`).then((r) => (r.ok ? r.json() : Promise.reject(new Error("market"))))
      .then((j) => { if (live) setM((j.market ?? j) as Mkt); })
      .catch(() => { if (live) setErr("Could not load this market."); });
    return () => { live = false; };
  }, [coin]);
  const mark = m?.underlying.price ?? 0;
  const liq = Number(liqText.replace(/[^0-9.]/g, ""));
  const res = useMemo(() => {
    if (!m || !mark || !(liq > 0)) return null;
    const mside = side === "long" ? "down" : "up";
    const x = side === "long" ? 1 - liq / mark : liq / mark - 1;
    if (!(x > 0)) return { already: true as const, x };
    const p = (m.params ?? SCENARIOS).central;
    const sp = spendFor(x, mside, m, p);
    const spark = m.slat[mside].central.spark, moveQ = m.slat[mside].central.moveQ;
    return { already: false as const, x, mside, ...sp, spark, moveQ };
  }, [m, mark, liq, side]);

  useEffect(() => {
    try {
      const w = new URLSearchParams(window.location.search).get("wallet");
      if (w) { setWallet(w); void load(w); } else void loadExample();
    } catch { /* ignore */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function load(given?: string) {
    const w = (given ?? wallet).trim();
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(w) && !/^0x[0-9a-fA-F]{40}$/.test(w)) { setWstate({ s: "error", msg: "That is not a Solana address or a Hyperliquid 0x address." }); return; }
    setWstate({ s: "busy" });
    try {
      const r = await fetch(`/api/v1/position?wallet=${w}`);
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setWstate({ s: "error", msg: (j.error as string) || "Could not read that wallet right now. Enter the liquidation price below instead." }); return; }
      const pos: Pos[] = j.positions ?? [];
      setWstate(pos.length ? { s: "idle", pos, msg: (j.message as string) || undefined } : { s: "none", msg: (j.message as string) || "No open Jupiter Perps positions found for that wallet." });
      setSample(false);
      const first = pos.find((x) => x.tinderbox.rated && hasLiq(x.liquidationPrice)) ?? pos.find((x) => x.tinderbox.rated) ?? pos[0];
      if (first) use(first);
      else setSel(null);
    } catch {
      setWstate({ s: "error", msg: "Could not read that wallet right now. Enter the liquidation price below instead." });
    }
  }
  function use(p: Pos) {
    if (p.tinderbox.rated) setCoin(p.tinderbox.coin);
    setSide(p.side); setLiqText(hasLiq(p.liquidationPrice) ? String(p.liquidationPrice) : ""); setSel(p); setSample(false);
  }
  // The example wallet comes from the API when it names one (a live open position it found); otherwise public leaderboard wallets are tried in turn.
  const FALLBACK = ["CHq7sweZ5nvSsbAi43CaSd55zdoWwbZ77QFiHvTtSnVv", "AhHdYm4exzexzUdndkUoj9SQUGq3PA1ruFhTQD5LEKQ7"];
  async function loadExample() {
    setWstate({ s: "busy" });
    let cands = FALLBACK;
    try {
      const j = await fetch("/api/v1/position?wallet=example").then((r) => r.json());
      const ex = j?.liveExample?.wallet;
      if (typeof ex === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(ex)) cands = [ex, ...FALLBACK];
    } catch { /* use the fallbacks */ }
    for (const w of cands) {
      setWallet(w);
      try {
        const r = await fetch(`/api/v1/position?wallet=${w}`);
        const j = await r.json().catch(() => ({}));
        const pos: Pos[] = r.ok ? j.positions ?? [] : [];
        if (pos.length) {
          setWstate({ s: "idle", pos, msg: "An example: a public Jupiter Perps trader's open positions, read now from Solana mainnet." });
          setSample(false);
          use(pos.find((x) => x.tinderbox.rated) ?? pos[0]);
          return;
        }
      } catch { /* next */ }
    }
    setWstate({ s: "none", msg: "None of the example wallets holds an open position right now." });
  }
  async function loadHlExample() {
    setWstate({ s: "busy" });
    try {
      const j = await fetch("/api/v1/position?wallet=example").then((r) => r.json());
      const ex = j?.liveExampleHyperliquid?.wallet;
      if (typeof ex === "string" && /^0x[0-9a-fA-F]{40}$/.test(ex)) { setHl(ex); await load(ex); return; }
    } catch { /* fall through */ }
    setWstate({ s: "none", msg: "No Hyperliquid example address is available right now." });
  }
  function applyQuick() {
    const q = parseQuick(quick);
    if (!q || !(q.lev >= 1) || !(q.entry > 0)) { setQnote({ ok: false, text: 'Try the form "SOON long 10x entry 0.42": a symbol, long or short, the leverage and your entry price.' }); return; }
    const o = options.find((x) => x.symbol.toLowerCase() === q.sym.toLowerCase());
    if (!o) { setQnote({ ok: false, text: `${q.sym.toUpperCase()} is not rated here. The markets Tinderbox rates are in the list below.` }); return; }
    const mmr = Math.max(0, Number(mmrText) / 100);
    const liqPx = q.side === "long" ? q.entry * (1 - 1 / q.lev + mmr) : q.entry * (1 + 1 / q.lev - mmr);
    if (!(liqPx > 0)) { setQnote({ ok: false, text: "At that leverage and maintenance margin the position would be liquidated at once; check the numbers." }); return; }
    setCoin(o.coin); setSide(q.side); setLiqText(fmtPx(liqPx)); setSel(null); setSample(false);
    setQnote({ ok: true, text: `${o.symbol} ${q.side} ${q.lev}x from ${fmtPx(q.entry)}, ${(mmr * 100).toFixed(2)}% maintenance margin: estimated liquidation at ${fmtPx(liqPx)} (isolated margin, before fees and funding). Your venue's own figure on the position is the one to trust.` });
  }
  function fillSample() {
    setSel(null); setSample(true);
    setSide("long");
    if (mark) setLiqText(fmtPx(mark * 0.85));
  }
  const sym = options.find((o) => o.coin === coin)?.symbol ?? "";
  return (
    <div className="pos">
      <div className="pos-in panel">
        <div className="bar"><div className="bar-t"><span className="dot" /><b>YOUR POSITION</b><span className="muted">read-only, nothing is stored</span></div></div>
        <p className="pos-badge"><i aria-hidden="true" />Live mainnet read: Jupiter Perps program · Hyperliquid info API</p>
        <div className="pos-f">
          <div className="pf-w pf-quick">
            <span className="lab" id="quick-l">Start here: type your position, no address needed</span>
            <span className="pf-row">
              <input className="input" aria-labelledby="quick-l" inputMode="text" autoComplete="off" spellCheck={false} placeholder="SOON long 10x entry 0.42" value={quick} onChange={(e) => setQuick(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") applyQuick(); }} />
              <button type="button" className="btn primary" onClick={applyQuick}>Check it</button>
            </span>
            <span className="pf-venue">
              <label><span className="lab">Venue</span>
                <select className="input" value={venue} onChange={(e) => { const v = VENUES.find((x) => x.id === e.target.value)!; setVenue(v.id); let r = v.mmr; if (v.id === "hl") { const hv = (m as unknown as { venues?: { name: string; maxLev: number | null }[] } | null)?.venues?.find((x) => /hyperliquid/i.test(x.name)); if (hv?.maxLev) r = 1 / (2 * hv.maxLev); } setMmrText(String(+(r * 100).toFixed(2))); }}>
                  {VENUES.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                </select>
              </label>
              <label><span className="lab">Maintenance margin %</span>
                <input className="input" inputMode="decimal" value={mmrText} onChange={(e) => setMmrText(e.target.value)} />
              </label>
            </span>
            <span className="note" style={{ margin: 0 }}>{VENUES.find((v) => v.id === venue)?.note}. Venues tier the rate by position size, so treat the result as an estimate.</span>
            {qnote && <span className={`note ${qnote.ok ? "" : "bad"}`} role="status" style={{ margin: 0 }}>{qnote.text}</span>}
          </div>
          <label className="pf-w"><span className="lab">Or load a wallet (optional)</span>
            <span className="pf-row">
              <input className="input" inputMode="text" autoComplete="off" spellCheck={false} placeholder="Solana address" value={wallet} onChange={(e) => setWallet(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") load(); }} />
              <button type="button" className="btn" onClick={() => void load()} disabled={wstate.s === "busy"}>{wstate.s === "busy" ? "Reading…" : "Load"}</button>
            </span>
          </label>
          <label className="pf-w"><span className="lab">Hyperliquid address (optional)</span>
            <span className="pf-row">
              <input className="input" inputMode="text" autoComplete="off" spellCheck={false} placeholder="0x… (40 hex characters)" value={hl} onChange={(e) => setHl(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void load(hl); }} />
              <button type="button" className="btn" onClick={() => void load(hl)} disabled={wstate.s === "busy"}>Load</button>
            </span>
          </label>
          <p className="note" style={{ margin: 0 }}>Reads Hyperliquid&apos;s public info API, read-only. <button type="button" className="lnk" onClick={() => void loadHlExample()}>Load a Hyperliquid example</button></p>
          <p className="note" style={{ margin: 0 }}>No wallet to hand? <button type="button" className="lnk" onClick={() => void loadExample()}>Load a live example</button>: a public trader with an open Jupiter Perps position.</p>
          {wstate.msg && <p className="note" role="status">{wstate.msg}</p>}
          {wstate.s === "none" && (
            <p className="note">Nothing to load for this wallet. Enter a liquidation price below, or <button type="button" className="lnk" onClick={fillSample}>see a sample</button> to get a feel for the answer. The sample is not a real position.</p>
          )}
          {wstate.pos && (
            <div className="pos-list">
              {wstate.pos.map((p, i) => (
                <button type="button" key={i} aria-pressed={sel === p} onClick={() => use(p)} disabled={!p.tinderbox.rated} title={p.tinderbox.rated ? "Run this position through the model" : p.tinderbox.reason}>
                  <b>{p.market} {p.side} · {p.leverage.toFixed(1)}× · {usd(p.sizeUsd)}</b>
                  <span>{p.pastLiquidation ? "Past its liquidation price." : !hasLiq(p.liquidationPrice) ? NO_LIQ : `Liquidates at ${fmtPx(p.liquidationPrice)}${p.move != null ? `, ${(p.move * 100).toFixed(1)}% ${p.direction === "up" ? "above" : "below"} the price` : ""}.`}{p.tinderbox.rated ? "" : " Not rated here."}</span>
                </button>
              ))}
            </div>
          )}
          <div className="pf-grid">
            <label><span className="lab">Market</span>
              <select className="input" value={coin} onChange={(e) => setCoin(e.target.value)}>{options.map((o) => <option key={o.coin} value={o.coin}>{o.symbol}</option>)}</select>
            </label>
            <div><span className="lab" id="pos-side">Side</span>
              <div className="seg" role="group" aria-labelledby="pos-side">
                <button type="button" aria-pressed={side === "long"} onClick={() => setSide("long")}>Long</button>
                <button type="button" aria-pressed={side === "short"} onClick={() => setSide("short")}>Short</button>
              </div>
            </div>
            <label><span className="lab">Your liquidation price</span>
              <input className="input" inputMode="decimal" autoComplete="off" placeholder={mark ? `e.g. ${fmtPx(side === "long" ? mark * 0.9 : mark * 1.1)}` : "price"} value={liqText} onChange={(e) => { setLiqText(e.target.value); setSel(null); setSample(false); }} />
            </label>
          </div>
          <p className="note">{mark ? `${sym} trades at ${fmtPx(mark)} in the latest rating.` : err || "Loading the market…"} Your venue shows the liquidation price on the position.</p>
        </div>
      </div>

      <div className="pos-out panel" aria-live="polite">
        {sample && <p className="pos-sample"><span className="tag demo">Sample, not a real position</span> A long that liquidates 15% under the current price.</p>}
        {sel && (
          <div className="pos-sel">
            <span className="tag">Your {sel.market} {sel.side}, read from {sel.venue === "hyperliquid" ? "Hyperliquid" : "Jupiter Perps"}</span>
            <p>Your {sel.leverage.toFixed(1)}× {sel.market} {sel.side} ({usd(sel.sizeUsd)}) {sel.pastLiquidation ? "is past its liquidation price." : !hasLiq(sel.liquidationPrice) ? "has no liquidation price at current margin (the cross-margin account covers it)." : <>liquidates at <b>{fmtPx(sel.liquidationPrice)}</b>{sel.move != null ? <>, {(sel.move * 100).toFixed(1)}% {sel.direction === "up" ? "above" : "below"} the current price{sel.markPrice != null ? ` of ${fmtPx(sel.markPrice)}` : ""}</> : null}.</>} {sel.tinderbox.rated ? sel.tinderbox.sentence : sel.tinderbox.reason}</p>
          </div>
        )}
        {!res ? (
          <div className="pos-empty">
            <b>How much spot reaches your liquidation?</b>
            <p>Enter the price at which your position would be liquidated. Tinderbox answers in dollars of spot buying or selling, using the same model as the board: the depth of the exchanges and Solana, and the cascade that forced liquidations add on top.</p>
          </div>
        ) : res.already ? (
          <div className="pos-empty"><b>That price is already past the current price.</b><p>A {side} liquidates {side === "long" ? "below" : "above"} the market, so check the number on your position.</p></div>
        ) : !isFinite(res.cascade) ? (
          <div className="pos-empty"><b>Out of reach of this model.</b><p>A move of {(res.x * 100).toFixed(0)}% is beyond what the books and the cascade can deliver; the model stops there.</p></div>
        ) : (
          <>
            <p className="pos-big"><span className="lab">Spot that reaches your liquidation</span><b>{usd(res.cascade)}</b><span className="pos-sub">of {res.mside === "down" ? "selling" : "buying"} {sym}, which moves the price {res.mside === "down" ? "−" : "+"}{(res.x * 100).toFixed(1)}% with the cascade</span></p>
            <Rail marks={[
              { v: res.spark, label: "Spark", tone: "t-spark" },
              { v: res.cascade, label: "Your liquidation", tone: "t-you" },
              ...(isFinite(res.alone) && res.alone > res.cascade * 1.05 ? [{ v: res.alone, label: "No cascade", tone: "t-alone" }] : []),
            ]} />
            <ul className="pos-pts">
              <li>Spot alone, with no one else liquidated, would need <b>{usd(res.alone)}</b>. Forced liquidations on the way cut that to <b>{usd(res.cascade)}</b>.</li>
              <li>{res.cascade <= res.spark * 1.05
                ? <>Your liquidation sits <b>inside the cascade zone</b>: the spark is {usd(res.spark)}, so spot that starts the chain also reaches you.</>
                : <>The spark is <b>{usd(res.spark)}</b> and moves the price {(res.moveQ * 100).toFixed(1)}%. Your liquidation needs {kfmt(res.cascade / res.spark)}× that, so a chain has to run further before it reaches you.</>}
              </li>
              <li>To hear when this market gets more fragile, <a href="/watch">set a Fire Watch</a>.</li>
              <li>Spark and depth come from the latest rating of {sym}; the model is the same as the <a href={`/spark/${coin}`}>calculator</a>. This is a model of fragility, not a forecast, and not advice.</li>
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
