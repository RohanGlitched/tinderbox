"use client";
import { niceSpend } from "./niceSpend";
import { useEffect, useMemo, useRef, useState } from "react";
import { cascade, firebreak, fuelAt, fuelMap, indexPath, invert, perpPath, xMaxFor, type MarketInputs } from "@/lib/model/model";
import { SCENARIOS, SCENARIO_LABEL, type ClassId, type Params, type ScenarioId, type Side } from "@/lib/model/params";
import { kfmt, move, usd } from "@/lib/format";

type PathId = "spot" | "perp" | "index";
const PATH_NAME: Record<PathId, string> = { spot: "Spot books", perp: "Perp books", index: "Index" };

type Props = {
  /** the path that set the rating */
  rated?: PathId;
  inputs: MarketInputs;
  symbol: string;
  coin: string;
  ladderAt: number | null;
  initial?: { side?: Side; scenario?: ScenarioId; spend?: number; solanaOnly?: boolean; path?: PathId };
  /** the scenarios as applied to this market (per-token hedged share); falls back to the published sets */
  params?: Record<ScenarioId, Params>;
  cls?: ClassId;
  compact?: boolean;
  syncUrl?: boolean;
};

const M = { l: 62, r: 18, t: 18, b: 40 };
const XMAX = 0.25;

const toSlider = (v: number) => Math.round(((Math.log10(v) - 3) / 4) * 1000);
const fromSlider = (s: number) => Math.round(Math.pow(10, 3 + (s / 1000) * 4) / 100) * 100;

export function SparkCalc({ rated, inputs, symbol, coin, ladderAt, initial, params, cls = "extreme", compact, syncUrl }: Props) {
  const SC = params ?? SCENARIOS;
  const [side, setSide] = useState<Side>(initial?.side ?? "up");
  const [sc, setSc] = useState<ScenarioId>(initial?.scenario ?? "central");
  const [spend, setSpend] = useState<number>(initial?.spend ?? 100_000);
  const [spendText, setSpendText] = useState<string>((initial?.spend ?? 100_000).toLocaleString("en-US"));
  const [chosen, setPath] = useState<PathId>(initial?.path ?? "spot");
  const [solanaOnly, setSolanaOnly] = useState<boolean>(initial?.solanaOnly ?? false);
  const [adv, setAdv] = useState<Params>(SC[initial?.scenario ?? "central"]);
  const [shown, setShown] = useState(0);
  const [running, setRunning] = useState(false);
  const [check, setCheck] = useState<{ state: "idle" | "busy" | "ok" | "error"; text?: string }>({ state: "idle" });
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  // the chart is drawn at its real pixel width so axis text stays legible on phones
  const wrapRef = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(720);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(300, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = W < 560 ? 320 : 380;

  // deep links: ?side=down&sc=hot&usd=250000&sol=1 (read after mount, so the page itself stays static)
  useEffect(() => {
    if (!syncUrl) return;
    const q = new URLSearchParams(window.location.search);
    const sd = q.get("side"), scq = q.get("sc"), u = Number(q.get("usd"));
    if (sd === "up" || sd === "down") setSide(sd);
    if (scq === "cautious" || scq === "central" || scq === "hot") setSc(scq);
    if (u >= 100 && u <= 1e9) { setSpend(Math.round(u)); setSpendText(Math.round(u).toLocaleString("en-US")); }
    if (q.get("sol") === "1") setSolanaOnly(true);
    const pq = q.get("path");
    if (pq === "spot" || pq === "perp" || pq === "index") setPath(pq);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setAdv(SC[sc]), [sc]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!syncUrl) return;
    const q = new URLSearchParams({ side, sc, usd: String(spend), path: chosen, ...(solanaOnly ? { sol: "1" } : {}) });
    window.history.replaceState(null, "", `?${q.toString()}`);
  }, [syncUrl, coin, side, sc, spend, solanaOnly, chosen]);

  // the three firebreak paths the rating can rest on; the calculator runs whichever is chosen, starting from the one that set the rating
  const paths = useMemo(() => ({ perp: perpPath(inputs, side, adv), index: indexPath(inputs, side, adv) }), [inputs, side, adv]);
  const avail: PathId[] = ["spot", ...(paths.perp ? (["perp"] as PathId[]) : []), ...(paths.index ? (["index"] as PathId[]) : [])];
  const active: PathId = avail.includes(chosen) ? chosen : "spot";
  const mode = solanaOnly && active === "spot" ? "solana" : "spot";
  const model = useMemo(() => {
    const spotF = firebreak(inputs, side, adv, mode);
    const F = active === "perp" && paths.perp ? paths.perp.F : active === "index" && paths.index ? paths.index.F : spotF;
    const f = active === "perp" && paths.perp ? paths.perp.f : active === "index" && paths.index ? paths.index.f : fuelMap(inputs, side, adv);
    const xs = Array.from({ length: 251 }, (_, i) => (i / 250) * XMAX);
    const Fv = xs.map((x) => F(x));
    const Lv = xs.map((x) => fuelAt(f, x));
    const x = invert(F, spend, xMaxFor(side));
    const burn = fuelAt(f, x);
    const casc = cascade(F, f, spend, adv, side);
    const Fsol = firebreak(inputs, side, adv, "solana");
    const firstStep = F(adv.brink + 1e-6);
    return { F, f, xs, Fv, Lv, x, burn, casc, solLeg: Fsol(x), firstStep };
  }, [inputs, side, adv, mode, spend, active, paths]);

  useEffect(() => {
    if (timer.current) clearInterval(timer.current);
    setShown(0);
    setRunning(false);
  }, [model]);

  const runCascade = () => {
    if (timer.current) clearInterval(timer.current);
    const n = model.casc.steps.length;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setShown(n);
      return;
    }
    setRunning(true);
    let i = 0;
    setShown(0);
    timer.current = setInterval(() => {
      i++;
      setShown(i);
      if (i >= n) {
        clearInterval(timer.current!);
        setRunning(false);
      }
    }, 120);
  };

  const liveCheck = async () => {
    setCheck({ state: "busy" });
    try {
      const size = Math.max(1000, Math.round(model.solLeg));
      const r = await fetch(`/api/jupcheck?coin=${encodeURIComponent(coin)}&side=${side}&usd=${size}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "The live check failed.");
      setCheck({ state: "ok", text: `Solana leg ${usd(size)}: model ${(j.model * 100).toFixed(2)}% average cost, Jupiter ${(j.jupiter * 100).toFixed(2)}% just now. Error ${(Math.abs(j.err) * 100).toFixed(2)} pp${j.logged ? ", added to the calibration log" : ""}.` });
    } catch (e) {
      setCheck({ state: "error", text: (e as Error).message });
    }
  };

  // ---- scales ----
  const yMaxRaw = Math.max(...model.Fv, ...model.Lv, spend * 2, 1e4);
  const yMin = 1e3;
  const yMax = Math.pow(10, Math.ceil(Math.log10(yMaxRaw)));
  const sx = (x: number) => M.l + (Math.min(x, XMAX) / XMAX) * (W - M.l - M.r);
  const sy = (v: number) => {
    const c = Math.max(v, yMin);
    return H - M.b - ((Math.log10(c) - Math.log10(yMin)) / (Math.log10(yMax) - Math.log10(yMin))) * (H - M.t - M.b);
  };
  const path = (vals: number[], until?: number) =>
    model.xs
      .map((x, i) => [x, vals[i]] as const)
      .filter(([x, v]) => v >= yMin && (until == null || x <= until))
      .map(([x, v], i) => `${i ? "L" : "M"}${sx(x).toFixed(1)} ${sy(v).toFixed(1)}`)
      .join(" ");
  const decades: number[] = [];
  for (let d = Math.log10(yMin); d <= Math.log10(yMax); d++) decades.push(Math.pow(10, d));
  const xTicks = [0, 0.05, 0.1, 0.15, 0.2, 0.25];
  const offChart = model.x > XMAX;

  const steps = model.casc.steps.slice(0, shown);
  const stair = steps
    .map((s, i) => {
      const y0 = sy(model.F(s.x));
      const y1 = sy(s.burn);
      const next = model.casc.steps[i + 1];
      return `M${sx(s.x)} ${y0} L${sx(s.x)} ${y1}` + (next && i + 1 < shown ? ` L${sx(next.x)} ${sy(model.F(next.x))}` : "");
    })
    .join(" ");

  const act = side === "up" ? "bought" : "sold";
  const who = side === "up" ? "short" : "long";
  const where = active === "perp" ? "through the perp order books we read" : active === "index" ? `through the ${paths.index?.venue ?? "exchange"} index's constituent markets` : solanaOnly ? "on Solana alone" : "across Solana and the exchange spot books";
  const chartLabel = `Ignition chart for ${symbol}, ${side === "up" ? "short squeeze" : "long cascade"}: firebreak and fuel curves against the price move from 0 to 25 percent.`;

  return (
    <div data-c={cls}>
      <div className={compact ? "sc compact" : "sc"}>
        <div className="sc-main">
          <p className="sc-path" role="note">
            Path: <b>{PATH_NAME[active]}</b>{rated && rated === active ? " (the path that sets the rating)" : rated ? ` (the rating uses ${PATH_NAME[rated]})` : ""}
          </p>
          <p className="sc-readout" aria-live="polite">
            <b className="num">{usd(spend, { exact: true })}</b> {act} {where} moves {symbol}{" "}
            <b className="num">{offChart ? `beyond ${move(XMAX, side, 0)}` : move(model.x, side)}</b> and puts{" "}
            <b className="num">{usd(model.burn, { exact: model.burn < 1e7 })}</b> of leveraged {who}s inside the liquidation range. Each $1 puts{" "}
            <b className="num">${kfmt(spend > 0 ? model.burn / spend : 0)}</b>.
          </p>
          {spend > 0 && model.burn < 1 ? (
            <p className="sc-step" role="note">
              <b>Why $0?</b> That spend moves the price only {move(model.x, side)}. Positions within {(adv.brink * 100).toFixed(0)}% of their liquidation price are assumed topped up, so nothing is force-closed until the move passes {(adv.brink * 100).toFixed(0)}%, which takes about {usd(model.firstStep)} here. Liquidations arrive in steps, not a smooth slope.{" "}
              <button type="button" className="linkbtn" onClick={() => { const v = niceSpend(model.firstStep); setSpend(v); setSpendText(v.toLocaleString("en-US")); }}>Try {usd(niceSpend(model.firstStep))}</button>
            </p>
          ) : (
            <p className="sc-step quiet" role="note">Liquidations arrive in steps: nothing closes until the price has moved {(adv.brink * 100).toFixed(0)}%, then each further band of positions goes in turn.</p>
          )}
          <div ref={wrapRef} className="chartbox">
          <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={chartLabel}>
            {decades.map((d) => (
              <g key={d}>
                <line className="grid" x1={M.l} x2={W - M.r} y1={sy(d)} y2={sy(d)} />
                <text x={M.l - 8} y={sy(d) + 4} textAnchor="end">{usd(d)}</text>
              </g>
            ))}
            {xTicks.map((t) => (
              <text key={t} x={sx(t)} y={H - M.b + 22} textAnchor="middle">{move(t, side, 0)}</text>
            ))}
            <line className="axis" x1={M.l} x2={W - M.r} y1={H - M.b} y2={H - M.b} />
            <line className="axis" x1={M.l} x2={M.l} y1={M.t} y2={H - M.b} />
            <text x={W - M.r} y={H - 4} textAnchor="end">price move</text>
            {/* fuel: dim beyond the spend, lit up to it */}
            <path d={path(model.Lv)} fill="none" stroke="var(--ct)" strokeWidth="2" opacity="0.4" />
            <path d={path(model.Lv, model.x)} fill="none" stroke="var(--ct)" strokeWidth="4" />
            <path d={path(model.Fv)} fill="none" stroke="var(--chart)" strokeWidth="2.6" />
            {!offChart && (
              <g>
                <line x1={sx(model.x)} x2={sx(model.x)} y1={M.t} y2={H - M.b} stroke="#fff" strokeWidth="1.5" strokeDasharray="4 3" />
                <circle cx={sx(model.x)} cy={sy(spend)} r="6" fill="var(--chart)" stroke="var(--panel)" strokeWidth="2" />
                {model.burn >= yMin && <circle cx={sx(model.x)} cy={sy(model.burn)} r="6" fill="var(--ct)" stroke="var(--panel)" strokeWidth="2" />}
              </g>
            )}
            {shown > 0 && <path d={stair} fill="none" stroke="#fff" strokeWidth="2" />}
            {steps.slice(0, 6).map((s, i) => (
              s.burn >= yMin && !compact ? (
                <text key={i} x={sx(s.x) + 6} y={sy(s.burn) - 6} style={{ fill: "#fff", fontWeight: 600 }}>{i + 1}: {usd(s.burn)}</text>
              ) : null
            ))}
          </svg>
          </div>
          <div className="legend">
            <span><i style={{ background: "var(--chart)" }} />Firebreak: spot needed to move the price</span>
            <span><i style={{ background: "var(--ct)" }} />Fuel: leveraged positions a move of that size reaches</span>
            {shown > 0 && <span><i style={{ background: "#fff" }} />Cascade staircase</span>}
          </div>
        </div>

        <div className="sc-ctrl panel"><div className="panel-b">
          <label className="field">
            Spend in dollars
            <input className="input num" inputMode="numeric" value={spendText}
              onChange={(e) => {
                setSpendText(e.target.value);
                const v = Number(e.target.value.replace(/[^0-9.]/g, ""));
                if (v >= 100 && v <= 1e9) setSpend(Math.round(v));
              }}
              onBlur={() => setSpendText(spend.toLocaleString("en-US"))} aria-describedby="spend-hint" />
          </label>
          <input className="range-input" type="range" min={0} max={1000} value={toSlider(Math.min(Math.max(spend, 1000), 1e7))}
            aria-label="Spend, from $1,000 to $10,000,000"
            onChange={(e) => {
              const v = fromSlider(Number(e.target.value));
              setSpend(v);
              setSpendText(v.toLocaleString("en-US"));
            }} />
          <p id="spend-hint" className="note">Drag or type any amount from $100. {active === "spot" ? `The Solana leg of this spend is ${usd(model.solLeg)}.` : `On the spot books the Solana leg would be ${usd(model.solLeg)}.`}</p>

          {avail.length > 1 && (
            <div className="field">
              Path
              <div className="seg" role="group" aria-label="Firebreak path">
                {avail.map((pth) => <button key={pth} aria-pressed={active === pth} onClick={() => setPath(pth)}>{PATH_NAME[pth]}{pth === "index" && paths.index?.lowerBound ? " (lower bound)" : ""}{rated === pth ? " ★" : ""}</button>)}
              </div>
              <span className="note">The rating takes the cheapest of these routes to move the price. ★ marks the one that set it.</span>
            </div>
          )}
          <div className="field">
            Side
            <div className="seg" role="group" aria-label="Side">
              <button aria-pressed={side === "up"} onClick={() => setSide("up")}>▲ Squeeze shorts</button>
              <button aria-pressed={side === "down"} onClick={() => setSide("down")}>▼ Cascade longs</button>
            </div>
          </div>
          <div className="field">
            Scenario
            <div className="seg" role="group" aria-label="Scenario">
              {(["cautious", "central", "hot"] as ScenarioId[]).map((s) => (
                <button key={s} aria-pressed={sc === s} onClick={() => setSc(s)}>{SCENARIO_LABEL[s]}</button>
              ))}
            </div>
          </div>
          {active === "spot" && <label className="check">
            <input type="checkbox" checked={solanaOnly} onChange={(e) => setSolanaOnly(e.target.checked)} />
            Solana spot only (no CEX depth)
          </label>}

          {!compact && (
            <details className="sc-adv">
              <summary>Advanced assumptions</summary>
              <div className="sc-ctrl" style={{ marginTop: 10 }}>
                <Slider label="Hedged share h" value={adv.hedged} min={0.1} max={0.9} step={0.05} onChange={(v) => setAdv({ ...adv, hedged: v })} fmt={(v) => `${Math.round(v * 100)}%`} />
                <Slider label="CEX depth exponent e" value={adv.depthExp} min={0.2} max={1} step={0.05} onChange={(v) => setAdv({ ...adv, depthExp: v })} fmt={(v) => v.toFixed(2)} />
                <Slider label="Pass-through α" value={adv.alpha} min={0.1} max={1} step={0.05} onChange={(v) => setAdv({ ...adv, alpha: v })} fmt={(v) => v.toFixed(2)} />
                <Slider label="Entry window (days)" value={adv.entryDays} min={1} max={14} step={1} onChange={(v) => setAdv({ ...adv, entryDays: v })} fmt={(v) => `${v} d`} />
                <p className="note">Leverage mix follows the {SCENARIO_LABEL[sc]} scenario. Changing the scenario resets these.</p>
              </div>
            </details>
          )}

          <button className="btn primary" onClick={runCascade} disabled={running}>
            {running ? "Running the cascade…" : "Run the cascade"}
          </button>
          {shown > 0 && (
            <div>
              <p style={{ fontSize: 14, margin: 0 }}>
                {model.casc.steps.length} rings burn. Final move {model.casc.capped ? "beyond the chart (the model stops a runaway at +300%, an assumption, not an observation)" : move(model.casc.finalMove, side)}, {usd(model.casc.burn)} liquidated in total.
              </p>
              {!compact && (
                <ol className="sc-steps">
                  {steps.map((s, i) => (
                    <li key={i}><span>Step {i + 1}: price {move(s.x, side)}</span><span>{usd(s.burn)} burned</span></li>
                  ))}
                </ol>
              )}
            </div>
          )}
          <button className="btn" onClick={liveCheck} disabled={check.state === "busy" || !ladderAt}>
            {check.state === "busy" ? "Asking Jupiter…" : "Check with a live Jupiter quote"}
          </button>
          {check.state !== "idle" && check.state !== "busy" && (
            <p className="status" data-k={check.state} role="status">{check.text}</p>
          )}
          {!ladderAt && <p className="note">No Jupiter ladder for this market yet, so the live check is off.</p>}
        </div></div>
      </div>
    </div>
  );
}

function Slider({ label, value, min, max, step, onChange, fmt }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; fmt: (v: number) => string }) {
  return (
    <label className="field">
      <span style={{ display: "flex", justifyContent: "space-between" }}><span>{label}</span><span className="num" style={{ color: "var(--tx)" }}>{fmt(value)}</span></span>
      <input className="range-input" type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}
