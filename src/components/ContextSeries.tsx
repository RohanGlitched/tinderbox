import { usd, utc } from "@/lib/format";
import type { HistPoint } from "@/app/_lib/history";

function Line({ pts, get, fmt, label }: { pts: HistPoint[]; get: (p: HistPoint) => number | undefined; fmt: (v: number) => string; label: string }) {
  const xs = pts.map((p) => ({ t: p.at, v: get(p) })).filter((p): p is { t: number; v: number } => p.v != null && Number.isFinite(p.v));
  if (xs.length < 2) return null;
  const W = 360, H = 110, L = 8, R = 8, T = 12, B = 20;
  const t0 = xs[0].t, t1 = xs[xs.length - 1].t;
  let lo = Math.min(...xs.map((p) => p.v)), hi = Math.max(...xs.map((p) => p.v));
  if (hi === lo) { hi += Math.abs(hi) * 0.05 || 1; lo -= Math.abs(lo) * 0.05 || 1; }
  const X = (t: number) => L + (t1 === t0 ? 0.5 : (t - t0) / (t1 - t0)) * (W - L - R);
  const Y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const d = xs.map((p, i) => `${i ? "L" : "M"}${X(p.t).toFixed(1)},${Y(p.v).toFixed(1)}`).join(" ");
  return (
    <figure className="cs-f">
      <figcaption><b>{label}</b> <span className="muted">{fmt(xs[xs.length - 1].v)} now · {fmt(lo)} to {fmt(hi)} over {Math.max(1, Math.round((t1 - t0) / 360_000) / 10)} h</span></figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label} from ${fmt(xs[0].v)} to ${fmt(xs[xs.length - 1].v)}, ${utc(t0)} to ${utc(t1)}`}>
        <line className="axis" x1={L} x2={W - R} y1={H - B} y2={H - B} />
        <path d={d} fill="none" stroke="currentColor" strokeWidth="1.8" />
        {xs.map((p, i) => <circle key={i} cx={X(p.t)} cy={Y(p.v)} r="2.6" fill="currentColor"><title>{`${utc(p.t)}: ${fmt(p.v)}`}</title></circle>)}
        <text x={L} y={H - 5}>{utc(t0, false)}</text><text x={W - R} y={H - 5} textAnchor="end">{utc(t1, false)}</text>
      </svg>
    </figure>
  );
}

/** Open interest and funding over the same reads as the rating history. Shown only when at least two reads carry them. */
export function ContextSeries({ pts }: { pts: HistPoint[] }) {
  const oi = pts.filter((p) => p.oi != null).length >= 2, fu = pts.filter((p) => p.funding != null).length >= 2;
  if (!oi && !fu) return null;
  return (
    <div className="cs">
      <Line pts={pts} get={(p) => p.oi} fmt={usd} label="Open interest" />
      <Line pts={pts} get={(p) => p.funding} fmt={(v) => `${v.toFixed(4)}%`} label="Funding (percent per interval, as reported)" />
    </div>
  );
}
