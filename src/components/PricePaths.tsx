/** Coingecko hourly aggregate spot (line) against Hyperliquid 4 h perp candles (high–low bars). */
export function PricePaths({ spot, perp, event, token }: { spot: [number, number][]; perp?: { t: number; h: number; l: number; c: number }[]; event: number; token: string }) {
  const W = 720;
  const H = 320;
  const M = { l: 78, r: 14, t: 14, b: 34 };
  const ts = [...spot.map((s) => s[0]), ...(perp ?? []).map((k) => k.t)];
  const t0 = Math.min(...ts);
  const t1 = Math.max(...ts);
  const vals = [...spot.map((s) => s[1]), ...(perp ?? []).flatMap((k) => [k.h, k.l])].filter((v) => v > 0);
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const sx = (t: number) => M.l + ((t - t0) / (t1 - t0 || 1)) * (W - M.l - M.r);
  const sy = (v: number) => H - M.b - ((Math.log(v) - Math.log(lo)) / (Math.log(hi) - Math.log(lo) || 1)) * (H - M.t - M.b);
  const line = spot.filter((s) => s[1] > 0).map(([t, v], i) => `${i ? "L" : "M"}${sx(t).toFixed(1)} ${sy(v).toFixed(1)}`).join(" ");
  const ticks = [lo, Math.sqrt(lo * hi), hi];
  const days: number[] = [];
  for (let d = Math.ceil(t0 / 86_400_000) * 86_400_000; d <= t1; d += 86_400_000) days.push(d);
  const fmt = (v: number) => (v >= 1 ? `$${v.toFixed(2)}` : v >= 0.01 ? `$${v.toFixed(3)}` : `$${v.toFixed(5)}`);
  return (
    <figure style={{ margin: 0 }}>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${token} price paths: Coingecko aggregate spot hourly${perp ? " and Hyperliquid perp 4 hour candles" : ""}, log scale.`}>
        {ticks.map((v, i) => (
          <g key={i}>
            <line className="grid" x1={M.l} x2={W - M.r} y1={sy(v)} y2={sy(v)} />
            <text x={M.l - 8} y={sy(v) + 4} textAnchor="end">{fmt(v)}</text>
          </g>
        ))}
        {days.map((d, i) => (
          <text key={d} x={sx(d)} y={H - M.b + 20} textAnchor={i === days.length - 1 && sx(d) > W - M.r - 30 ? "end" : "middle"}>{new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}</text>
        ))}
        <line x1={sx(event)} x2={sx(event)} y1={M.t} y2={H - M.b} stroke="var(--c-extreme)" strokeDasharray="4 3" />
        <text x={sx(event) + 6} y={M.t + 12} style={{ fill: "var(--c-extreme-text)" }}>event</text>
        {perp?.map((k) => (
          <line key={k.t} x1={sx(k.t + 2 * 3600_000)} x2={sx(k.t + 2 * 3600_000)} y1={sy(k.h)} y2={sy(k.l)} stroke="var(--fuel)" strokeWidth="5" opacity="0.75" />
        ))}
        <path d={line} fill="none" stroke="var(--retardant)" strokeWidth="2.2" />
      </svg>
      <div className="legend" style={{ marginTop: 6 }}>
        <span><i style={{ background: "var(--retardant)" }} />Coingecko aggregate spot, hourly</span>
        {perp && <span><i style={{ background: "var(--fuel)", height: 8 }} />Hyperliquid perp, 4 h high to low</span>}
      </div>
    </figure>
  );
}
