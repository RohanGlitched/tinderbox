"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { DOC_INDEX, DOC_TABS, docHref } from "@/app/docs/_index";

export function DocsSearch() {
  const [q, setQ] = useState("");
  const res = useMemo(() => {
    const w = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!w.length) return [];
    return DOC_INDEX.filter((d) => w.every((t) => `${d.title} ${d.text}`.toLowerCase().includes(t))).slice(0, 8);
  }, [q]);
  return (
    <div className="ds">
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><circle cx="7" cy="7" r="5" /><path d="M11 11l3.5 3.5" /></svg>
      <label className="sr" htmlFor="docs-q">Search the docs</label>
      <input id="docs-q" className="input" type="search" placeholder="Search the docs" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
      {q.trim() && (
        <div className="d-res" role="region" aria-label="Search results" style={{ marginTop: 10 }}>
          {res.length ? res.map((d) => (
            <Link key={`${d.tab}-${d.anchor}`} href={docHref(d)} onClick={() => setQ("")}><b>{d.title}</b><span>{DOC_TABS.find((t) => t.slug === d.tab)?.label}</span></Link>
          )) : <p className="note" style={{ padding: "6px 2px" }}>No section matches “{q}”.</p>}
        </div>
      )}
    </div>
  );
}
