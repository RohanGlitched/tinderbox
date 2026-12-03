"use client";
import { useEffect, useState } from "react";

/** Sticky in-page section links with a scroll-spy highlight. */
export function SectionNav({ items }: { items: { id: string; label: string }[] }) {
  const [on, setOn] = useState(items[0]?.id);
  useEffect(() => {
    const els = items.map((i) => document.getElementById(i.id)).filter(Boolean) as HTMLElement[];
    const io = new IntersectionObserver(
      (es) => {
        const vis = es.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (vis) setOn(vis.target.id);
      },
      { rootMargin: "-110px 0px -65% 0px" },
    );
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, [items]);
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
