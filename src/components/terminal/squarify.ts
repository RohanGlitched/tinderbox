export type Placed<T> = { r: T; x: number; y: number; w: number; h: number };

/** Squarified treemap (Bruls et al.). Items must be sorted descending by v. */
export function squarify<T>(items: { r: T; v: number }[], x: number, y: number, w: number, h: number): Placed<T>[] {
  const out: Placed<T>[] = [];
  const total = items.reduce((s, i) => s + i.v, 0);
  const scale = (w * h) / total;
  const its = items.map((i) => ({ r: i.r, a: i.v * scale }));
  const worstR = (row: { a: number }[], side: number) => {
    const s = row.reduce((t, i) => t + i.a, 0);
    let mx = 0, mn = 1e18;
    row.forEach((i) => { mx = Math.max(mx, i.a); mn = Math.min(mn, i.a); });
    return Math.max((side * side * mx) / (s * s), (s * s) / (side * side * mn));
  };
  const lay = (row: { r: T; a: number }[], x0: number, y0: number, w0: number, h0: number) => {
    const s = row.reduce((t, i) => t + i.a, 0);
    let pos = 0;
    if (w0 >= h0) {
      const cw = s / h0;
      row.forEach((i) => { const ch = i.a / cw; out.push({ r: i.r, x: x0, y: y0 + pos, w: cw, h: ch }); pos += ch; });
      return { x: x0 + cw, y: y0, w: w0 - cw, h: h0 };
    }
    const rh = s / w0;
    row.forEach((i) => { const cw2 = i.a / rh; out.push({ r: i.r, x: x0 + pos, y: y0, w: cw2, h: rh }); pos += cw2; });
    return { x: x0, y: y0 + rh, w: w0, h: h0 - rh };
  };
  let row: { r: T; a: number }[] = [];
  let rect = { x, y, w, h };
  its.forEach((it) => {
    const side = Math.min(rect.w, rect.h);
    if (!row.length || worstR(row.concat([it]), side) <= worstR(row, side)) row.push(it);
    else { rect = lay(row, rect.x, rect.y, rect.w, rect.h); row = [it]; }
  });
  if (row.length) lay(row, rect.x, rect.y, rect.w, rect.h);
  return out;
}

/** Tile weight: area follows the square root of open interest, floored so small markets stay legible. */
export function weights<T extends { oi: number }>(rows: T[], rank?: (r: T) => number) {
  const items = rows.map((r) => ({ r, v: Math.pow(r.oi, 0.42) }));
  const tot = items.reduce((s, i) => s + i.v, 0);
  const floor = tot * 0.021;
  items.forEach((i) => { i.v = Math.max(i.v, floor); });
  // one giant market (SOL) must not fill the first screen: cap any tile at 7% of the total weight
  const cap = items.reduce((s, i) => s + i.v, 0) * 0.07;
  items.forEach((i) => { if (i.v > cap) i.v = cap; });
  // area always follows the weight; `rank` only decides which tiles are laid out first (top left)
  items.sort((a, b) => (rank ? rank(b.r) - rank(a.r) || b.v - a.v : b.v - a.v));
  return items;
}

/** Coins whose tile area was capped: the same rule as `weights`, so the map can say so. */
export function cappedCoins<T extends { oi: number; coin: string }>(rows: T[]): Set<string> {
  const items = rows.map((r) => ({ c: r.coin, v: Math.pow(r.oi, 0.42) }));
  const tot = items.reduce((s, i) => s + i.v, 0);
  const floor = tot * 0.021;
  const lifted = items.map((i) => Math.max(i.v, floor));
  const cap = lifted.reduce((s, v) => s + v, 0) * 0.07;
  return new Set(items.filter((_, n) => lifted[n] > cap).map((i) => i.c));
}
