import { usd } from "@/lib/format";

/** Mirrored bars: short liquidations per 1% band above the line, long liquidations below. */
import type { ClassId } from "@/lib/model/params";

export function FuelMap({ up, down, symbol, cls = "extreme" }: { up: number[]; down: number[]; symbol: string; cls?: ClassId }) {
  const n = Math.min(up.length, down.length, 25);
  const W = 720;
  const H = 300;
  const M = { l: 58, r: 12, t: 16, b: 16 };
  const mid = (H - M.t - M.b) / 2 + M.t;
  const max = Math.max(...up.slice(0, n), ...down.slice(0, n), 1);
  const bw = (W - M.l - M.r) / n;
  const h = (v: number) => (v / max) * (mid - M.t - 14);
  const total = (a: number[]) => a.slice(0, n).reduce((s, v) => s + v, 0);
  return (
    <figure style={{ margin: 0 }} data-c={cls}>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img"
        aria-label={`Fuel map for ${symbol}: ${usd(total(up))} of short liquidations and ${usd(total(down))} of long liquidations within 25%, per 1% band.`}>
        <line className="axis" x1={M.l} x2={W - M.r} y1={mid} y2={mid} />
        <text x={M.l - 8} y={M.t + 10} textAnchor="end">{usd(max)}</text>
        <text x={M.l - 8} y={mid + 4} textAnchor="end">0</text>
        <text x={M.l - 8} y={H - M.b - 2} textAnchor="end">{usd(max)}</text>
        {Array.from({ length: n }, (_, i) => (
          <g key={i}>
            <rect x={M.l + i * bw + 1} y={mid - h(up[i])} width={bw - 2} height={h(up[i])} fill="var(--c)" />
            <rect x={M.l + i * bw + 1} y={mid} width={bw - 2} height={h(down[i])} fill="var(--c)" opacity="0.5" />
            {i % 5 === 0 && <text x={M.l + i * bw + 2} y={mid - 4} style={{ fontSize: 11 }}>{i}%</text>}
          </g>
        ))}
        <text x={W - M.r} y={M.t + 10} textAnchor="end">▲ shorts liquidated as price rises</text>
        <text x={W - M.r} y={H - M.b - 2} textAnchor="end">▼ longs liquidated as price falls</text>
      </svg>
      <figcaption className="note" style={{ marginTop: 8 }}>Each bar is the leveraged open interest (Central scenario) whose liquidation price sits in that 1% band away from today&apos;s price. Positions within 1% are assumed topped up.</figcaption>
    </figure>
  );
}
