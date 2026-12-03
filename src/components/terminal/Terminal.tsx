"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CLASSES, type ClassId } from "@/lib/model/params";
import { kfmt, label, usd } from "@/lib/format";
import type { TermRow } from "@/app/_lib/terminal";
import { CannotChip, Chip, Pips, TokenImg, warnCount } from "@/components/bits";
import { Inspector } from "./Inspector";
import { squarify, weights } from "./squarify";

type Props = {
  rows: TermRow[];
  dangerCoin: string | null;
  variant: "hero" | "full";
  meta: { at: number; calls: string };
};

const ORDER: ClassId[] = ["extreme", "veryhigh", "high", "moderate", "low"];
type Filter = ClassId | "cannot";
const rowClass = (r: TermRow) => (r.cannot ? "none" : r.cls);
const inFilter = (r: TermRow, f: Filter | null) => !f || (f === "cannot" ? r.cannot : !r.cannot && r.cls === f);
const th = (c: ClassId) => (c === "low" ? "k < 0.5" : `k ≥ ${CLASSES.find((x) => x.id === c)!.min}`);
type SortKey = "symbol" | "cls" | "spark" | "q" | "k" | "levOi" | "oi" | "moveQ" | "solanaShare" | "oiCap";
const COLS: { key: SortKey; label: string; r?: boolean; title?: string }[] = [
  { key: "symbol", label: "Market" },
  { key: "cls", label: "Rating" },
  { key: "spark", label: "Spark", r: true, title: "Spot dollars that start the cascade" },
  { key: "q", label: "Sets off", r: true, title: "Liquidations triggered" },
  { key: "k", label: "Ignition k", r: true, title: "Dollars of liquidations per $1 of spot" },
  { key: "levOi", label: "Fuel", r: true, title: "Leveraged open interest on the worse side" },
  { key: "oi", label: "Open interest", r: true },
  { key: "moveQ", label: "Move", r: true, title: "Price move that reaches the liquidations" },
  { key: "solanaShare", label: "Solana", r: true, title: "Share of the spark paid by Solana pools" },
  { key: "oiCap", label: "OI cap", r: true, title: "Suggested open-interest cap" },
];
const pc = (v: number) => (v * 100).toFixed(3);
const clsRank: Record<ClassId, number> = { low: 0, moderate: 1, high: 2, veryhigh: 3, extreme: 4 };

export function Terminal({ rows, dangerCoin, variant, meta }: Props) {
  const full = variant === "full";
  const byCoin = useMemo(() => Object.fromEntries(rows.map((r) => [r.coin, r])), [rows]);
  const start = dangerCoin && byCoin[dangerCoin] ? dangerCoin : [...rows].filter((x) => !x.cannot).sort((a, b) => b.k - a.k)[0]?.coin;
  const [sel, setSel] = useState(start);
  const [pin, setPin] = useState(start);
  const [filter, setFilter] = useState<Filter | null>(null);
  const [view, setView] = useState<"map" | "table">("map");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "k", dir: -1 });
  const [sheet, setSheet] = useState(false);
  const [dim, setDim] = useState({ w: 760, h: 640 });
  const tmRef = useRef<HTMLDivElement>(null);
  const tiles = useRef<Record<string, HTMLButtonElement | null>>({});

  const nCannot = useMemo(() => rows.filter((r) => r.cannot).length, [rows]);
  const nRated = rows.length - nCannot;
  const counts = useMemo(() => {
    const c = { low: 0, moderate: 0, high: 0, veryhigh: 0, extreme: 0 } as Record<ClassId, number>;
    rows.forEach((r) => { if (!r.cannot) c[r.cls]++; });
    return c;
  }, [rows]);

  useEffect(() => {
    if (full && window.matchMedia("(max-width:480px)").matches) setView("table");
  }, [full]);

  // measure the map; SSR uses a plausible size and percentages, so there is no blank frame
  useEffect(() => {
    const el = tmRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth, h = el.clientHeight;
      if (w > 0 && h > 0) setDim((d) => (Math.abs(d.w - w) > 0.5 || Math.abs(d.h - h) > 0.5 ? { w, h } : d));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [view]);

  // On phones the smallest markets leave the map and become a row of 44px chips, so every tile shows its class
  const mobile = dim.w <= 520;
  const { main, rest } = useMemo(() => {
    if (!mobile) return { main: rows, rest: [] as TermRow[] };
    const byOi = [...rows].sort((a, b) => b.oi - a.oi);
    return { main: byOi.slice(0, 12), rest: byOi.slice(12) };
  }, [rows, mobile]);
  const placed = useMemo(() => squarify(weights(main), 0, 0, dim.w, dim.h), [main, dim]);
  const order = useMemo(() => [...rows].sort((a, b) => b.k - a.k).map((r, i) => [r.coin, i] as const), [rows]);
  const delay = useMemo(() => Object.fromEntries(order), [order]);
  const pos = useMemo(() => Object.fromEntries(placed.map((p) => [p.r.coin, { cx: p.x + p.w / 2, cy: p.y + p.h / 2 }])), [placed]);

  const choose = useCallback((coin: string, open: boolean) => {
    setSel(coin);
    setPin(coin);
    if (open && typeof window !== "undefined" && window.matchMedia("(max-width:820px)").matches) setSheet(true);
  }, []);
  const hoverable = () => typeof window !== "undefined" && window.matchMedia("(hover:hover)").matches;

  const toggleFilter = useCallback((c: Filter) => setFilter((f) => (f === c ? null : c)), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tg = (e.target as HTMLElement | null)?.tagName;
      if (tg === "SELECT" || tg === "INPUT" || tg === "TEXTAREA" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.querySelector(".pal-scrim")) return;
      if (e.key === "Escape") { setSheet(false); return; }
      if (e.key === "0") { setFilter(null); return; }
      if (/^[1-5]$/.test(e.key)) { toggleFilter(ORDER[Number(e.key) - 1]); return; }
      if (e.key === "6" && nCannot) { toggleFilter("cannot"); return; }
      if (view !== "map") return;
      const dir = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key];
      if (!dir) return;
      e.preventDefault();
      const cur = pos[pin];
      if (!cur) return;
      let best: string | null = null, bd = 1e18;
      rows.forEach((r) => {
        if (r.coin === pin || !inFilter(r, filter)) return;
        const p = pos[r.coin];
        if (!p) return;
        const dx = p.cx - cur.cx, dy = p.cy - cur.cy;
        const along = dx * dir[0] + dy * dir[1];
        if (along <= 4) return;
        const across = Math.abs(dx * dir[1]) + Math.abs(dy * dir[0]);
        const d = along + across * 1.6;
        if (d < bd) { bd = d; best = r.coin; }
      });
      if (best) { choose(best, false); tiles.current[best]?.focus({ preventScroll: true }); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [pos, pin, rows, filter, view, choose, toggleFilter, nCannot]);

  const r = byCoin[sel] ?? byCoin[start!];
  const worst = dangerCoin ? byCoin[dangerCoin] : null;
  const totalOi = rows.filter((x) => !x.cannot).reduce((s, x) => s + x.oi, 0);
  const boardNote = nCannot ? ` · ${nCannot} cannot rate` : "";

  const sorted = useMemo(() => {
    const list = filter ? rows.filter((x) => inFilter(x, filter)) : rows;
    const { key, dir } = sort;
    return [...list].sort((a, b) => {
      const av = key === "cls" ? (a.cannot ? -1 : clsRank[a.cls]) : key === "symbol" ? a.symbol.toLowerCase() : (a[key] ?? -1);
      const bv = key === "cls" ? (b.cannot ? -1 : clsRank[b.cls]) : key === "symbol" ? b.symbol.toLowerCase() : (b[key] ?? -1);
      return (av < bv ? -1 : av > bv ? 1 : 0) * dir;
    });
  }, [rows, filter, sort]);

  const filters = (
    <div className={full ? "fl" : "filters"} role="group" aria-label="Filter the board by rating">
      {ORDER.map((c, i) => (
        <button key={c} type="button" data-c={c} className={full ? "fp" : "f"} aria-pressed={filter === c} onClick={() => toggleFilter(c)} title={`${label(c)}: ${th(c)}. Press ${i + 1}`}>
          <span className="sw" />
          <span>{label(c)}</span>
          <span className="fc">{counts[c]}</span>
          {!full && <span className="th">{th(c)}</span>}
        </button>
      ))}
      {nCannot > 0 && (
        <button type="button" data-c="none" className={full ? "fp" : "f"} aria-pressed={filter === "cannot"} onClick={() => toggleFilter("cannot")} title="Markets the sanity gate refuses to rate, and why. Not counted above. Press 6">
          <span className="sw" />
          <span>Cannot rate</span>
          <span className="fc">{nCannot}</span>
          {!full && <span className="th">no class</span>}
        </button>
      )}
    </div>
  );

  const map = (
    <div className="tm" ref={tmRef} role="group" aria-label="Rated markets, area by open interest">
      {placed.map((p) => {
        const x = p.r;
        const big = p.w > 230 && p.h > 150, mid = p.w >= 100 && p.h >= 74, sm = p.w >= 64 && p.h >= 48;
        const cls = `t${big ? " big" : ""}${!mid && sm ? " sm" : ""}${!mid && !sm ? " xs" : ""}${pin === x.coin ? " sel" : ""}${!inFilter(x, filter) ? " dim" : ""}`;
        const nw = warnCount(x.flags);
        const kv = kfmt(x.k);
        return (
          <button
            key={x.coin}
            ref={(el) => { tiles.current[x.coin] = el; }}
            type="button"
            className={cls}
            data-c={rowClass(x)}
            data-w={nw > 0 && !x.cannot ? nw : undefined}
            aria-pressed={pin === x.coin}
            aria-label={x.cannot ? `${x.symbol}, cannot rate. ${x.flags.find((f) => f.severity === "block")?.message ?? ""}` : `${x.symbol}, ${label(x.cls)}. ${usd(x.spark)} of ${x.side === "up" ? "buying" : "selling"} sets off ${usd(x.q)}. ${kv} times ignition.${nw ? ` ${nw} warning${nw === 1 ? "" : "s"}.` : ""}`}
            title={nw && !x.cannot ? `${nw} warning${nw === 1 ? "" : "s"}: ${x.flags.filter((f) => f.severity === "warn").map((f) => f.message).join(" ")}` : undefined}
            style={{ left: `${pc(p.x / dim.w)}%`, top: `${pc(p.y / dim.h)}%`, width: `${pc(p.w / dim.w)}%`, height: `${pc(p.h / dim.h)}%`, ["--d" as string]: `${120 + (delay[x.coin] ?? 0) * 17}ms` }}
            onClick={() => choose(x.coin, true)}
            onMouseEnter={() => hoverable() && setSel(x.coin)}
            onMouseLeave={() => hoverable() && setSel(pin)}
            onFocus={() => hoverable() && setSel(x.coin)}
          >
            <span className="in">
              {nw > 0 && !x.cannot && <span className="wm" aria-hidden="true">!{nw > 1 && (big || mid) ? nw : ""}</span>}
              <span className="sy">{x.symbol}{!x.cannot && <i>{x.side === "up" ? "▲" : "▼"}</i>}</span>
              {x.cannot ? (
                mid ? (
                  <span className="meta">
                    <span className="rt"><span className="pips off" aria-hidden="true"><i /><i /><i /><i /><i /></span>Cannot rate</span>
                    <span className="cr-note">{big ? "Data too thin or unreadable to rate. See why." : "No class"}</span>
                  </span>
                ) : (
                  <span className="cr-note">{sm ? "No class" : "—"}</span>
                )
              ) : mid ? (
                <span className="meta">
                  <span className="rt"><Pips c={x.cls} />{label(x.cls)}</span>
                  {big ? (
                    <span className="kk"><b>{usd(x.spark)}</b> sets off <b>{usd(x.q)}</b><br />{kv}× ignition</span>
                  ) : (
                    <span className="kk">{kv}× ignition</span>
                  )}
                </span>
              ) : sm ? (
                <span className="meta"><span className="rt"><Pips c={x.cls} /></span><span className="kk">{kv}×</span></span>
              ) : (
                <span className="rt"><Pips c={x.cls} /></span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );

  const otherRow = rest.length > 0 && (
    <div className="other">
      <h4>Other markets · {rest.length}</h4>
      <div className="oc">
        {rest.map((x) => (
          <button key={x.coin} type="button" data-c={rowClass(x)} aria-pressed={pin === x.coin} className={!inFilter(x, filter) ? "dim" : undefined} onClick={() => choose(x.coin, true)} aria-label={x.cannot ? `${x.symbol}, cannot rate` : `${x.symbol}, ${label(x.cls)}`}>
            {x.symbol}
            {x.cannot ? <span className="rt">no class</span> : <span className="rt"><Pips c={x.cls} />{label(x.cls)}</span>}
          </button>
        ))}
      </div>
    </div>
  );

  const table = (
    <div className="tw" style={{ margin: "0 0 4px" }}>
      <table className="tbl" aria-label="All rated markets">
        <thead>
          <tr>
            {COLS.map((c) => (
              <th key={c.key} className={c.r ? "r" : ""} aria-sort={sort.key === c.key ? (sort.dir === 1 ? "ascending" : "descending") : "none"} title={c.title}>
                <button type="button" className="sortb" onClick={() => setSort((s) => (s.key === c.key ? { key: c.key, dir: (s.dir * -1) as 1 | -1 } : { key: c.key, dir: c.key === "symbol" ? 1 : -1 }))}>
                  {c.label}{sort.key === c.key ? (sort.dir === 1 ? " ▲" : " ▼") : ""}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((x) => (
            <tr key={x.coin} data-c={rowClass(x)} className={`cl${pin === x.coin ? " sel" : ""}`} onClick={() => choose(x.coin, true)}>
              <td><span className="mk"><TokenImg src={x.image} size={24} />{x.symbol}{!x.cannot && <span className="muted num" style={{ fontSize: 11, fontWeight: 400 }}>{x.side === "up" ? "▲" : "▼"}</span>}</span></td>
              <td>{x.cannot ? <CannotChip /> : <Chip c={x.cls} />}{warnCount(x.flags) > 0 && !x.cannot && <span className="tag" title={x.flags.filter((f) => f.severity === "warn").map((f) => f.message).join(" ")} style={{ marginLeft: 6 }}>! {warnCount(x.flags)}</span>}</td>
              {x.cannot ? (
                <>
                  <td className="num r muted">—</td><td className="num r muted">—</td><td className="num r muted">—</td><td className="num r muted">—</td>
                  <td className="num r">{usd(x.oi)}</td><td className="num r muted">—</td><td className="num r muted">—</td><td className="num r muted">—</td>
                </>
              ) : (
                <>
                  <td className="num r">{usd(x.spark)}</td>
                  <td className="num r">{usd(x.q)}</td>
                  <td className="num r">{kfmt(x.k)}×</td>
                  <td className="num r">{usd(x.levOi)}</td>
                  <td className="num r">{usd(x.oi)}</td>
                  <td className="num r">{x.side === "up" ? "+" : "−"}{(x.moveQ * 100).toFixed(1)}%</td>
                  <td className="num r">{(x.solanaShare * 100).toFixed(0)}%</td>
                  <td className="num r">{x.oiCap != null ? usd(x.oiCap) : "—"}</td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  const keys = (
    <div className="keys">
      <span><kbd>←</kbd><kbd>→</kbd><kbd>↑</kbd><kbd>↓</kbd> move</span>
      <span><kbd>1</kbd>–<kbd>{nCannot ? 6 : 5}</kbd> filter</span>
      <span><kbd>0</kbd> all</span>
      <span><kbd>Esc</kbd> close</span>
      <span><kbd>⌘</kbd><kbd>K</kbd> search</span>
      <span className="keys-touch">Tap a tile to inspect</span>
      <span className="grow" />
      <span>{meta.calls}</span>
    </div>
  );

  const inspector = (
    <aside className={`panel insp${sheet ? " open" : ""}`} id="insp" data-c={r ? rowClass(r) : undefined} aria-label="Market inspector">
      <button className="insp-x" type="button" onClick={() => setSheet(false)} aria-label="Close inspector">Close</button>
      {r && <Inspector r={r} />}
    </aside>
  );
  const scrim = <div className={`scrim${sheet ? " on" : ""}`} onClick={() => setSheet(false)} aria-hidden="true" />;

  if (full) {
    return (
      <div className="bp">
        <div className="panel board-wrap" id="board">
          <div className="bar">
            <div className="bar-t"><span className="dot" /><b>BOARD</b><span className="muted">{nRated} rated{boardNote} · {usd(totalOi)} open interest</span></div>
            <div className="seg" role="group" aria-label="View">
              <button type="button" aria-pressed={view === "map"} onClick={() => setView("map")}>Map</button>
              <button type="button" aria-pressed={view === "table"} onClick={() => setView("table")}>Table</button>
            </div>
          </div>
          <div className="tools">{filters}{view === "map" && <span className="chip-k" title="Area is proportional to the square root of open interest, so one giant market does not hide the rest">area ∝ √OI</span>}</div>
          {view === "map" ? <><div style={{ margin: 10 }}>{map}</div>{otherRow}</> : table}
          {keys}
        </div>
        {inspector}
        {scrim}
      </div>
    );
  }

  const wc = worst?.cls;
  return (
    <section className="hero" aria-labelledby="h1">
      <div className="hero-l">
        <p className="eyebrow"><span className="live" aria-hidden="true" />Fire-danger ratings · Solana perps</p>
        <h1 id="h1" className="hero-h">How little spot does it take to liquidate a market?</h1>
        <p className="lede">Every perp on a Solana token has leveraged money that gets force-closed if the price moves far enough. Tinderbox finds the smallest amount of spot buying or selling that would start that chain reaction, and rates how fragile each market is. Tap a tile to see it.</p>
        {worst && (
          <button type="button" className="worst" data-c={wc} onClick={() => choose(worst.coin, true)}>
            <span className="w-k"><i />Most combustible now</span>
            <b>{worst.symbol}</b> on {worst.venues.slice(0, 3).join(", ")}: <span className="n">{usd(worst.spark)}</span> of {worst.side === "up" ? "spot buying would trigger" : "spot selling would trigger"} <span className="n">{usd(worst.q)}</span> of {worst.side === "up" ? "short" : "long"} liquidations.
          </button>
        )}
        {filters}
        <div className="cta">
          <Link className="btn primary" href="/board">Open the full board</Link>
          <Link className="btn" href="/#method">How a rating is made</Link>
        </div>
      </div>

      <div className="panel board-wrap" id="board">
        <div className="bar">
          <div className="bar-t"><span className="dot" /><b>BOARD</b><span className="muted">{nRated} rated{boardNote} · {usd(totalOi)} open interest</span></div>
          <span className="chip-k" title="Area is proportional to the square root of open interest, so one giant market does not hide the rest">area ∝ √OI</span>
        </div>
        {map}
        {otherRow}
        {keys}
      </div>
      {inspector}
      {scrim}
    </section>
  );
}
