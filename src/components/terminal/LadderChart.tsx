import { usd } from "@/lib/format";
import type { ClassId } from "@/lib/model/params";

type Props = {
  curve: [number, number][];
  q: number;
  spark: number;
  side: "up" | "down";
  cls: ClassId;
  W?: number;
  H?: number;
  /** font size multiplier for the market page's larger canvas */
  big?: boolean;
};

/** Liquidation ladder: how many dollars of liquidations each dollar of spot sets off, on a log spot axis. */
export function LadderChart({ curve, q, spark, side, cls, W = 300, H = 150, big }: Props) {
  const L = big ? 56 : 34, R = big ? 16 : 8, T = big ? 16 : 8, B = big ? 30 : 22;
  const x0 = curve[0][0], x1 = curve[curve.length - 1][0];
  const ymax = Math.max(q * 1.25, Math.max(...curve.map((p) => p[1])) * 1.02);
  const lx = (v: number) => L + (Math.log(v / x0) / Math.log(x1 / x0)) * (W - L - R);
  const ly = (v: number) => T + (1 - v / ymax) * (H - T - B);
  let d = `M${lx(curve[0][0]).toFixed(1)},${ly(0).toFixed(1)}`;
  curve.forEach((p) => { d += ` L${lx(p[0]).toFixed(1)},${ly(p[1]).toFixed(1)}`; });
  const area = `${d} L${lx(x1).toFixed(1)},${ly(0).toFixed(1)} Z`;
  const qy = ly(q);
  const fs = big ? 12 : 11;
  const ticks = [1e3, 1e4, 1e5, 1e6, 1e7, 1e8].filter((v) => v >= x0 && v <= x1);
  const inside = spark >= x0 && spark <= x1;
  const sx = inside ? lx(spark) : 0;
  const tw = (`spark ${usd(spark)}`.length + 1) * (fs + 0.5) * 0.62;
  // anchor on whichever side of the marker has room for the whole label
  const right = sx + 6 + tw > W - R && sx - 6 - tw >= L - 2 ? true : sx - 6 - tw >= L - 2 && sx > W * 0.6;
  const lblX = right ? Math.max(sx - 6, L + tw) : Math.min(sx + 6, W - R - tw);
  const c = `var(--ct)`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Liquidations triggered as spot ${side === "up" ? "buying" : "selling"} grows, log scale. The spark is ${usd(spark)}.`}>
      {ticks.map((v) => (
        <g key={v}>
          <line x1={lx(v)} x2={lx(v)} y1={T} y2={H - B} stroke="rgba(255,255,255,.07)" />
          <text x={lx(v)} y={H - (big ? 9 : 7)} textAnchor={lx(v) > W - R - 16 ? "end" : "middle"} style={{ fontSize: fs }}>{usd(v).replace(".0", "")}</text>
        </g>
      ))}
      <line x1={L} x2={W - R} y1={H - B} y2={H - B} stroke="rgba(255,255,255,.22)" />
      <path d={area} fill="var(--c)" opacity=".24" />
      <path d={d} fill="none" stroke={c} strokeWidth={big ? 2.4 : 1.9} strokeLinejoin="round" />
      <line x1={L} x2={W - R} y1={qy} y2={qy} stroke="var(--chart)" strokeDasharray="3 3" opacity=".75" />
      <text x={L - 4} y={qy + 3} textAnchor="end" style={{ fill: "var(--chart)", fontSize: fs }}>Q</text>
      <text x={L - 4} y={T + 8} textAnchor="end" style={{ fontSize: fs }}>{usd(ymax).replace(/\.\d+/, "")}</text>
      {inside ? (
        <g>
          <line x1={sx} x2={sx} y1={T} y2={H - B} stroke="#fff" strokeWidth="1.5" />
          <circle cx={sx} cy={qy} r={big ? 4.5 : 3.5} fill="var(--chart-strong)" stroke="var(--c)" strokeWidth="2" />
          <text x={lblX} y={T + (big ? 14 : 11)} textAnchor={right ? "end" : "start"} style={{ fill: "var(--chart-strong)", fontWeight: 600, fontSize: fs + 0.5 }}>spark {usd(spark)}</text>
        </g>
      ) : (
        <text x={W - R - 2} y={T + 11} textAnchor="end" style={{ fill: "var(--chart-strong)", fontSize: fs }}>spark {usd(spark)} (beyond the chart)</text>
      )}
    </svg>
  );
}
