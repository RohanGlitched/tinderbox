"use client";
import { useEffect, useState } from "react";

const pad = (n: number) => String(n).padStart(2, "0");

/** Counts down to a UTC instant. Renders the same text on server and first client paint, then ticks. */
export function Countdown({ to, label, compact }: { to: number; label: string; compact?: boolean }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = now == null ? null : Math.max(0, to - now);
  const d = left == null ? null : Math.floor(left / 86_400_000);
  const h = left == null ? 0 : Math.floor((left % 86_400_000) / 3_600_000);
  const m = left == null ? 0 : Math.floor((left % 3_600_000) / 60_000);
  const s = left == null ? 0 : Math.floor((left % 60_000) / 1000);
  return (
    <div className={compact ? "cd cd-c" : "cd"} role="timer" aria-label={`${label || "First board scored in"}: ${d ?? 0} days ${h} hours ${m} minutes`}>
      {!compact && <span className="lab">{label}</span>}
      {left === 0 ? <b className="cd-n">Scoring has started</b> : (
        <b className="cd-n" suppressHydrationWarning>{d == null ? "–" : `${d}d ${pad(h)}h ${pad(m)}m ${pad(s)}s`}</b>
      )}
    </div>
  );
}
