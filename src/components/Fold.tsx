"use client";
import { useEffect, useState, type ReactNode } from "react";

/** A section whose body is collapsed by default; opens on click or when its anchor is linked. */
export function Fold({ id, title, hint, alt, children }: { id: string; title: string; hint: string; alt?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const check = () => { if (location.hash === `#${id}`) setOpen(true); };
    check();
    addEventListener("hashchange", check);
    return () => removeEventListener("hashchange", check);
  }, [id]);
  return (
    <section className={`body-sec fold${alt ? " alt" : ""}`} aria-labelledby={id}>
      <div className="body-in">
        <h2 id={id}>
          <button type="button" className="fold-btn" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            <span>{title}</span>
            <span className="fold-hint">{open ? "Hide" : hint}</span>
          </button>
        </h2>
        {open && <div className="fold-body">{children}</div>}
      </div>
    </section>
  );
}
