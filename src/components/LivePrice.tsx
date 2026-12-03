"use client";
import { useEffect, useRef, useState } from "react";

const fmtPx = (v: number) => (v >= 100 ? v.toFixed(2) : v >= 1 ? v.toFixed(3) : v >= 0.01 ? v.toFixed(4) : v.toPrecision(3));
const POLL_MS = 20_000;

/**
 * Price beside the rating. Starts from the price in the rating (so the server render is complete), then, only while the tab is visible,
 * asks the edge-cached price route every 20 s. If the route is missing or fails the rating price simply stays; nothing breaks.
 */
export function LivePrice({ coin, symbol, price, at, driftOnly }: { coin: string; symbol: string; price: number | null; at: number; driftOnly?: boolean }) {
  const [p, setP] = useState<{ v: number | null; at: number; live: boolean; src?: string }>({ v: price, at, live: false });
  const [flash, setFlash] = useState<"up" | "down" | null>(null);
  const [now, setNow] = useState<number | null>(null);
  const last = useRef<number | null>(price);
  const dead = useRef(false);

  useEffect(() => {
    let stop = false;
    setNow(Date.now());
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = async () => {
      if (stop || dead.current) return;
      if (document.visibilityState === "visible") {
        try {
          const r = await fetch(`/api/v1/tick?coin=${encodeURIComponent(symbol)}`, { cache: "default" });
          if (r.status === 404 || r.status === 400) { dead.current = true; return; }
          if (r.ok) {
            const j = await r.json();
            const row = (j.prices ?? []).find((x: { coin?: string; symbol?: string }) => x.coin === coin) ?? (j.prices ?? [])[0];
            const v = Number(row?.price);
            const t = Number(row?.at ?? j.at ?? Date.now());
            const src = String(row?.source ?? "");
            if (Number.isFinite(v) && v > 0 && src !== "stored") {
              if (last.current != null && v !== last.current) { setFlash(v > last.current ? "up" : "down"); setTimeout(() => setFlash(null), 900); }
              last.current = v;
              setP({ v, at: t, live: true, src });
            }
          }
        } catch { /* keep the last price */ }
      }
      timer = setTimeout(tick, POLL_MS);
    };
    const onVis = () => { if (document.visibilityState === "visible" && !dead.current) { if (timer) clearTimeout(timer); void tick(); } };
    document.addEventListener("visibilitychange", onVis);
    timer = setTimeout(tick, 1500);
    const clock = setInterval(() => setNow(Date.now()), 5000);
    return () => { stop = true; if (timer) clearTimeout(timer); document.removeEventListener("visibilitychange", onVis); clearInterval(clock); };
  }, [coin, symbol]);

  if (p.v == null) return null;
  const drift = p.live && price ? p.v / price - 1 : null;
  const driftEl = drift != null && Math.abs(drift) > 0.02
    ? <span className="lp-drift" role="status">Price {drift > 0 ? "up" : "down"} {Math.abs(drift * 100).toFixed(1)}% since this rating (${fmtPx(price!)} then, ${fmtPx(p.v)} now): the headline figures are for the earlier price.</span>
    : null;
  if (driftOnly) return driftEl;
  const age = now == null ? 0 : Math.max(0, Math.round((now - p.at) / 1000));
  const ago = now == null ? "" : age < 90 ? `${age}s ago` : age < 5400 ? `${Math.round(age / 60)} min ago` : `${Math.round(age / 3600)} h ago`;
  return (
    <>
    <span className={`lp${flash ? ` lp-${flash}` : ""}`} title={p.live ? "Live price, refreshed about every 20 seconds while this tab is open" : "The price used in the latest rating"}>
      <span className="lp-v num">${fmtPx(p.v)}</span>
      <span className="lp-a">{p.live ? `live, ${p.src === "hyperliquid" ? "Hyperliquid" : p.src === "jupiter" ? "Jupiter" : p.src}` : "at rating"}{ago ? ` · ${ago}` : ""}</span>
    </span>
    {driftEl}
    </>
  );
}
