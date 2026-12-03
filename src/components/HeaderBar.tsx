"use client";
import { ThemeToggle } from "./ThemeToggle";
import { HealthBadge } from "./HealthBadge";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "@/components/bits";
import { Palette, type PalMarket } from "@/components/Palette";

const NAV: { href: string; label: string; opt?: boolean; blurb: string }[] = [
  { href: "/board", label: "Board", blurb: "Every rated market" },
  { href: "/spark", label: "Calculator", blurb: "Try a spend" },
  { href: "/position", label: "Position", blurb: "Your liquidation price" },
  { href: "/cases", label: "Cases", blurb: "Four real squeezes" },
  { href: "/record", label: "Record", blurb: "Proof and forward test", opt: true },
  { href: "/watch", label: "Fire Watch", blurb: "Alerts for 1 USDC", opt: true },
  { href: "/docs", label: "Docs", blurb: "Model, data and API" },
  { href: "/pricing", label: "Pricing", blurb: "Free to desk plans", opt: true },
];

const DEMO = process.env.NEXT_PUBLIC_DEMO_URL || "";

export function HeaderBar({ markets, stamp }: { markets: PalMarket[]; stamp: string }) {
  const path = usePathname() || "/";
  const [pal, setPal] = useState(false);
  const [menu, setMenu] = useState(false);
  useEffect(() => { setMenu(false); }, [path]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPal((v) => !v); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    document.body.style.overflow = menu ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [menu]);
  const on = (h: string) => (h === "/" ? path === "/" : path === h || path.startsWith(h + "/"));
  return (
    <>
      <header className="top">
        <div className="top-in">
          <Link className="brand" href="/" aria-label="Tinderbox home"><Logo /><span>Tinderbox</span></Link>
          <nav className="nav" aria-label="Primary">
            {NAV.map((n) => (
              <Link key={n.href} href={n.href} className={n.opt ? "opt" : undefined} aria-current={on(n.href) ? "page" : undefined}>{n.label}</Link>
            ))}
          </nav>
          <div className="top-r">
            <HealthBadge stamp={stamp} />
            <button type="button" className="kbtn" onClick={() => setPal(true)} aria-label="Search markets, pages and docs">
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><circle cx="7" cy="7" r="5" /><path d="M11 11l3.5 3.5" /></svg>
              <span className="kt">Search</span><kbd>⌘K</kbd>
            </button>
            {DEMO ? <a className="btn demo-link" href={DEMO} target="_blank" rel="noopener">Watch the 3-min demo</a> : null}
            <Link className="btn top-cta" href="/position">Check your position</Link>
            <Link className="btn" href="/watch">Watch a market</Link>
            <ThemeToggle />
            <button type="button" className="burger" aria-label="Open menu" aria-expanded={menu} onClick={() => setMenu(true)}>
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M3 6h14M3 10h14M3 14h14" /></svg>
            </button>
          </div>
        </div>
      </header>
      {menu && (
        <div className="mnav" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="mnav-h">
            <Link className="brand" href="/" aria-label="Tinderbox home"><Logo /><span>Tinderbox</span></Link>
            <button type="button" className="burger" aria-label="Close menu" onClick={() => setMenu(false)} style={{ display: "inline-flex" }}>
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M4 4l12 12M16 4L4 16" /></svg>
            </button>
          </div>
          <button type="button" className="kbtn" style={{ minHeight: 48, marginTop: 6 }} onClick={() => { setMenu(false); setPal(true); }}>
            <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><circle cx="7" cy="7" r="5" /><path d="M11 11l3.5 3.5" /></svg>
            Search markets, pages and docs
          </button>
          {NAV.concat([{ href: "/about", label: "About", blurb: "Why this exists" }]).map((n) => (
            <Link key={n.href} className="mi" href={n.href} aria-current={on(n.href) ? "page" : undefined}>{n.label}<span>{n.blurb}</span></Link>
          ))}
          {DEMO ? <a className="btn" href={DEMO} target="_blank" rel="noopener">Watch the 3-min demo</a> : null}
          <Link className="btn" href="/position">Check your position</Link>
          <Link className="btn primary" href="/watch">Watch a market</Link>
          <HealthBadge stamp={stamp} className="mstamp" />
        </div>
      )}
      <Palette markets={markets} open={pal} onClose={() => setPal(false)} />
    </>
  );
}
