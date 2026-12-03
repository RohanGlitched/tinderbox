import { kfmt, utc } from "@/lib/format";
import type { HistPoint } from "@/app/_lib/history";

const EDGES = [0.5, 1.5, 4, 10];
/** Ignition k over time, on a log axis with the class thresholds as rules. Each dot is one stored rating run. */
export function HistoryChart({ pts, symbol }: { pts: HistPoint[]; symbol: string }) {
  const W = 760, H = 220, L = 46, R = 16, T = 14, B = 30;
  const ks = pts.map((p) => p.k).filter((k) => k > 0);
  const lo = Math.min(0.3, ...ks) * 0.9, hi = Math.max(12, ...ks) * 1.15;
  const t0 = pts[0].at, t1 = pts[pts.length - 1].at;
  const X = (t: number) => (t1 === t0 ? (L + W - R) / 2 : L + ((t - t0) / (t1 - t0)) * (W - L - R));
  const Y = (k: number) => T + (1 - (Math.log(Math.max(k, lo)) - Math.log(lo)) / (Math.log(hi) - Math.log(lo))) * (H - T - B);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${X(p.at).toFixed(1)},${Y(p.k).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${symbol} ignition over ${pts.length} stored rating runs, from ${kfmt(pts[0].k)} to ${kfmt(pts[pts.length - 1].k)}.`}>
      {EDGES.filter((e) => e > lo && e < hi).map((e) => (
        <g key={e}>
          <line className="grid" x1={L} x2={W - R} y1={Y(e)} y2={Y(e)} />
          <text x={L - 8} y={Y(e) + 4} textAnchor="end">{e}</text>
        </g>
      ))}
      <line className="axis" x1={L} x2={W - R} y1={H - B} y2={H - B} />
      <path d={d} fill="none" stroke="rgba(255,255,255,.5)" strokeWidth="1.5" />
      {pts.map((p, i) => (
        <circle key={i} cx={X(p.at)} cy={Y(p.k)} r="5" fill={`var(--${{ low: "l", moderate: "m", high: "h", veryhigh: "vh", extreme: "x" }[p.cls]})`} stroke="#fff" strokeWidth="1.2"><title>{`${utc(p.at)}: k ${kfmt(p.k)}, ${p.cls}`}</title></circle>
      ))}
      <text x={L} y={H - 8}>{utc(t0)}</text>
      {t1 !== t0 && <text x={W - R} y={H - 8} textAnchor="end">{utc(t1)}</text>}
      <text x={L + 4} y={T + 10}>k, log scale</text>
    </svg>
  );
}
