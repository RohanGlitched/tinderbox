"use client";
import { useEffect, useState } from "react";

type Health = { ok: boolean; boardAgeMin: number; version: string; sources: Record<string, { ageMin: number; limitMin: number; ok: boolean }>; coingecko?: { callsToday: number; dailyCap: number }; freshness?: { indiaFast?: { ageMin: number } } };

const ago = (m: number) => (m < 1 ? "just now" : m < 90 ? `${m} min ago` : `${Math.round(m / 60)} h ago`);

/** Freshness of the board and its inputs, read from the CDN-cached /api/v1/health. Shows the snapshot time until it loads. */
export function HealthBadge({ stamp, className }: { stamp: string; className?: string }) {
  const [h, setH] = useState<Health | null>(null);
  useEffect(() => {
    let live = true;
    const load = () => fetch("/api/v1/health").then((r) => (r.ok ? r.json() : null)).then((j) => { if (live && j) setH(j); }).catch(() => {});
    load();
    const t = setInterval(load, 120_000);
    return () => { live = false; clearInterval(t); };
  }, []);
  if (!h) return <span className={className ?? "stamp"} aria-label="Snapshot time">{stamp}</span>;
  const bad = Object.entries(h.sources).filter(([, v]) => !v.ok).map(([k]) => k);
  const tip = Object.entries(h.sources).map(([k, v]) => `${k} ${v.ageMin} of ${v.limitMin} min`).join(" · ");
  return (
    <a className={`${className ?? "stamp"} hb`} data-ok={h.ok ? "1" : "0"} href="/api/v1/health" title={tip} aria-label={h.ok ? `Fresh · rated ${ago(h.boardAgeMin)} · ${h.version}. Open the health report` : `Stale: ${bad[0] ?? "board"}${bad.length > 1 ? ` +${bad.length - 1}` : ""} · ${h.version}. Some inputs are stale: ${bad.join(", ") || "board age"}`}>
      <i aria-hidden="true" />
      {h.ok ? `Fresh · rated ${ago(h.boardAgeMin)}` : `Stale: ${bad[0] ?? "board"}${bad.length > 1 ? ` +${bad.length - 1}` : ""}`}
      {h.ok && h.freshness?.indiaFast ? <span className="hb-x"> · top markets re-read {h.freshness.indiaFast.ageMin} min ago</span> : null}
      <span className="hb-v"> · {h.version}</span>
    </a>
  );
}
