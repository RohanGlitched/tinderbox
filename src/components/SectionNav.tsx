"use client";
import { useEffect, useMemo, useState } from "react";

/** Sticky in-page links, grouped. A group links to its first section and stays lit while any of its sections is in view. */
export function SectionNav({ items }: { items: { id: string; label: string; also?: string[] }[] }) {
  const [on, setOn] = useState(items[0]?.id);
  const owner = useMemo(() => {
    const m: Record<string, string> = {};
    items.forEach((i) => { m[i.id] = i.id; (i.also ?? []).forEach((a) => { m[a] = i.id; }); });
    return m;
  }, [items]);
  useEffect(() => {
    const els = Object.keys(owner).map((id) => document.getElementById(id)).filter(Boolean) as HTMLElement[];
    const io = new IntersectionObserver(
      (es) => {
        const vis = es.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (vis) setOn(owner[vis.target.id]);
      },
      { rootMargin: "-110px 0px -65% 0px" },
    );
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, [owner]);
  return (
    <nav className="secnav" aria-label="On this page">
      <div className="secnav-in">
        {items.map((i) => (
          <a key={i.id} href={`#${i.id}`} aria-current={on === i.id ? "true" : undefined}>{i.label}</a>
        ))}
      </div>
    </nav>
  );
}
