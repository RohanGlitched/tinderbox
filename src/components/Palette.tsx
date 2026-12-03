"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { DOC_INDEX, docHref } from "@/app/docs/_index";
import { Pips } from "@/components/bits";
import type { ClassId } from "@/lib/model/params";

export type PalMarket = { coin: string; symbol: string; name: string; cls: ClassId | null; k: string };
type Item = { id: string; g: string; label: string; kw: string; href: string; right?: React.ReactNode };

const PAGES: [string, string, string][] = [
  ["Board", "/board", "markets treemap table terminal"],
  ["Spark calculator", "/spark", "calculator spend cascade"],
  ["Case files", "/cases", "jellyjelly popcat fartcoin mango"],
  ["Record", "/record", "proof forward test calibration merkle root"],
  ["Fire Watch", "/watch", "alerts subscribe blink telegram"],
  ["Docs", "/docs", "guide model data limits"],
  ["API reference", "/docs/api", "endpoints try it"],
  ["Pricing", "/pricing", "plans desk venue vault"],
  ["About", "/about", "team why"],
];

export function Palette({ markets, open, onClose }: { markets: PalMarket[]; open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const items = useMemo<Item[]>(() => [
    ...markets.map((m) => ({ id: `m-${m.coin}`, g: "Market", label: m.symbol, kw: `${m.name} ${m.coin} ${m.cls}`, href: `/m/${m.coin}`, right: <span className="r2" style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>{m.cls ? <><span data-c={m.cls} style={{ display: "inline-flex" }}><Pips c={m.cls} /></span>{m.k}×</> : <span className="muted">Cannot rate</span>}</span> })),
    ...PAGES.map(([l, h, kw]) => ({ id: `p-${h}`, g: "Page", label: l, kw, href: h })),
    ...DOC_INDEX.map((d) => ({ id: `d-${d.tab}-${d.anchor}`, g: "Docs", label: d.title, kw: d.text, href: docHref(d) })),
  ], [markets]);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return items.filter((x) => x.g !== "Docs").slice(0, 14);
    const w = s.split(/\s+/);
    return items
      .map((x) => {
        const hay = `${x.label} ${x.kw}`.toLowerCase();
        if (!w.every((t) => hay.includes(t))) return null;
        const score = (x.label.toLowerCase().startsWith(s) ? 0 : x.label.toLowerCase().includes(s) ? 1 : 2) + (x.g === "Market" ? 0 : x.g === "Page" ? 0.3 : 0.6);
        return { x, score };
      })
      .filter(Boolean)
      .sort((a, b) => a!.score - b!.score)
      .slice(0, 30)
      .map((v) => v!.x);
  }, [q, items]);

  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (open) {
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setQ(""); setI(0); setTimeout(() => input.current?.focus(), 20);
    } else if (opener.current) {
      const el = opener.current; opener.current = null;
      setTimeout(() => { if (document.activeElement === document.body || !document.activeElement) el.focus?.(); }, 30);
    }
  }, [open]);
  useEffect(() => setI(0), [q]);
  useEffect(() => {
    if (!open) return;
    document.querySelector(`[data-pi="${i}"]`)?.scrollIntoView({ block: "nearest" });
  }, [i, open]);
  if (!open) return null;
  const go = (h: string) => { onClose(); router.push(h); };
  return (
    <div className="pal-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="pal" role="dialog" aria-modal="true" aria-label="Search markets, pages and docs">
        <input
          ref={input}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search a market, a page or the docs"
          aria-label="Search"
          role="combobox"
          aria-expanded={list.length > 0}
          aria-controls="pal-list"
          aria-activedescendant={list[i] ? `pi-${i}` : undefined}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setI((v) => Math.min(v + 1, list.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setI((v) => Math.max(v - 1, 0)); }
            else if (e.key === "Enter" && list[i]) { e.preventDefault(); go(list[i].href); }
            else if (e.key === "Escape") { e.preventDefault(); onClose(); }
            else if (e.key === "Tab") { e.preventDefault(); }
          }}
        />
        {list.length ? (
          <ul id="pal-list" role="listbox" aria-label="Results">
            {list.map((x, n) => (
              <li key={x.id} role="presentation">
                <button type="button" role="option" id={`pi-${n}`} data-pi={n} aria-selected={n === i} onMouseMove={() => setI(n)} onClick={() => go(x.href)}>
                  <span className="g">{x.g}</span>
                  <span>{x.label}</span>
                  {x.right}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="empty">Nothing matches “{q}”. Try a token symbol such as WIF, or a word like “spark”.</div>
        )}
        <div className="pal-f"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>Enter</kbd> open</span><span><kbd>Esc</kbd> close</span></div>
      </div>
    </div>
  );
}
