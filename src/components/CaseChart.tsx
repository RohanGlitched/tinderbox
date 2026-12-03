/** Hourly aggregate spot for a case file on a log axis, with the day before and the peak marked. */
export function CaseChart({ spot, before, name }: { spot: [number, number][]; before: number; name: string }) {
  const W = 520, H = 132, P = 8;
  let mn = Infinity, mx = 0, maxI = 0;
  spot.forEach((p, i) => { mn = Math.min(mn, p[1]); if (p[1] > mx) { mx = p[1]; maxI = i; } });
  mn = Math.min(mn, before);
  const lmn = Math.log(mn), lmx = Math.log(mx);
  const X = (i: number) => P + (i / (spot.length - 1)) * (W - 2 * P);
  const Y = (v: number) => P + (1 - (Math.log(v) - lmn) / (lmx - lmn || 1)) * (H - 2 * P);
  const d = spot.map((p, i) => `${i ? "L" : "M"}${X(i).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(" ");
  const by = Y(before);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${name} hourly spot price, log scale. It peaks at ${((mx / before - 1) * 100).toFixed(0)} percent above the price before.`}>
      <line x1={P} x2={W - P} y1={by} y2={by} stroke="rgba(255,255,255,.3)" strokeDasharray="3 4" />
      <text x={P + 2} y={by < 22 ? by + 13 : by - 5}>spot before</text>
      <path d={d} fill="none" stroke="var(--chart2)" strokeWidth="1.5" strokeLinejoin="round" />
      <circle cx={X(maxI)} cy={Y(spot[maxI][1])} r="4.5" fill="var(--x)" stroke="#fff" strokeWidth="1.5" />
    </svg>
  );
}
