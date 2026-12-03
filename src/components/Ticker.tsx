import { CLASS_ORDER, type SlimRow } from "@/app/_lib/terminal";
import { label, usd } from "@/lib/format";
import type { ClassId } from "@/lib/model/params";

export function Ticker({ rows, counts, calls, cannot = 0 }: { rows: SlimRow[]; counts: Record<ClassId, number>; calls: Record<string, number>; cannot?: number }) {
  const tot = rows.reduce((s, r) => s + r.oi, 0);
  const ex = rows.filter((r) => r.cls === "extreme").reduce((s, r) => s + r.oi, 0);
  const vh = rows.filter((r) => r.cls === "extreme" || r.cls === "veryhigh").reduce((s, r) => s + r.oi, 0);
  const cg = calls.coingecko ?? 0, jup = calls.jupiter ?? 0;
  return (
    <div className="ticker" role="region" aria-label="Market summary">
      <div className="ticker-in" tabIndex={0} role="group" aria-label="Market counts, scrollable">
        {CLASS_ORDER.map((c) => (
          <span key={c} className="tk" data-c={c}><i className="sw" /><span className="a">{label(c)}</span><span className="b">{counts[c]}</span></span>
        ))}
        {cannot > 0 && <span className="tk" data-c="none"><i className="sw" /><span className="a">Cannot rate</span><span className="b">{cannot}</span></span>}
        <span className="tk"><span className="a">Rated OI</span><span className="b">{usd(tot)}</span></span>
        <span className="tk"><span className="a">Extreme OI</span><span className="b">{usd(ex)}</span></span>
        <span className="tk"><span className="a">Very High and up</span><span className="b">{tot ? Math.round((vh / tot) * 100) : 0}% of OI</span></span>
        <span className="tk"><span className="a">Calls today</span><span className="b">{cg} Coingecko · {jup} Jupiter</span></span>
      </div>
    </div>
  );
}
