"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

const LINKS = [
  { href: "/", label: "Board" },
  { href: "/spark", label: "Spark calculator" },
  { href: "/cases", label: "Case files" },
  { href: "/record", label: "Record" },
  { href: "/docs", label: "Field guide" },
  { href: "/pricing", label: "Pricing" },
];

export function Mark({ size = 28 }: { size?: number }) {
  // a wedge of the danger dial: the product's mark
  return (
    <svg width={size} height={size * 0.62} viewBox="0 0 40 25" aria-hidden="true">
      <path d="M2 24 A18 18 0 0 1 9.5 9.4 L20 24 Z" fill="var(--c-low)" />
      <path d="M9.5 9.4 A18 18 0 0 1 20 6 L20 24 Z" fill="var(--c-moderate)" />
      <path d="M20 6 A18 18 0 0 1 30.5 9.4 L20 24 Z" fill="var(--c-high)" />
      <path d="M30.5 9.4 A18 18 0 0 1 38 24 L20 24 Z" fill="var(--c-extreme)" />
      <path d="M20 24 L31 11" stroke="var(--pine)" strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="20" cy="24" r="2.6" fill="var(--pine)" />
    </svg>
  );
}

export function Header() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark" | null>(null);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    const t = document.documentElement.dataset.theme as "light" | "dark" | undefined;
    setTheme(t ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  }, []);
  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("tbx-theme", next);
    } catch {}
    setTheme(next);
  };
  const isCur = (h: string) => (h === "/" ? path === "/" : path?.startsWith(h));
  return (
    <header className="top">
      <div className="wrap">
        <Link href="/" className="brand" aria-label="Tinderbox, today's board">
          <Mark /> Tinderbox
        </Link>
        <nav className="nav" id="site-nav" data-open={open} aria-label="Main">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} aria-current={isCur(l.href) ? "page" : undefined}>
              {l.label}
            </Link>
          ))}
          <Link href="/watch" aria-current={isCur("/watch") ? "page" : undefined}>Fire Watch</Link>
        </nav>
        <div className="top-actions">
          <button className="icon-btn" onClick={toggleTheme} aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"} title="Theme">
            {theme === "dark" ? (
              <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="5" fill="currentColor" /><g stroke="currentColor" strokeWidth="2" strokeLinecap="round">{[0, 45, 90, 135, 180, 225, 270, 315].map((a) => <line key={a} x1="12" y1="2.5" x2="12" y2="4.5" transform={`rotate(${a} 12 12)`} />)}</g></svg>
            ) : (
              <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" fill="currentColor" /></svg>
            )}
          </button>
          <Link href="/watch" className="btn btn-primary btn-watch">Watch a market</Link>
          <button className="icon-btn menu-btn" aria-expanded={open} aria-controls="site-nav" onClick={() => setOpen((o) => !o)}>
            <span className="sr-only">Menu</span>
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d={open ? "M5 5l14 14M19 5L5 19" : "M3 7h18M3 12h18M3 17h18"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
          </button>
        </div>
      </div>
    </header>
  );
}
