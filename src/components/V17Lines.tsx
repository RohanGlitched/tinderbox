import { kfmt, usd } from "@/lib/format";

type R24 = { n: number; spanH: number; k: { lo: number; hi: number }; spark: { lo: number; hi: number }; q: { lo: number; hi: number }; enough?: boolean; minSpanH?: number } | null;
type Smooth = { n: number; windowMin: number; rawK: number; rawCls: string; held: boolean; medianCls?: string; heldReason?: string | null } | null;
type Spread = { text: string; wide: boolean } | null;

const CLS: Record<string, string> = { low: "Low", moderate: "Moderate", high: "High", veryhigh: "Very High", extreme: "Extreme" };
const HYST = "A class changes only when the smoothed k clears a class edge by 10%, so a market sitting near a boundary does not flip on noise.";

/** The 24 h range, only once there is enough history (the backend says when); until then the smoothed read is all there is. */
export function range24Text(r: R24): string | null {
  if (!r) return null;
  const enough = r.enough ?? r.spanH >= 12;
  if (!enough) return `24 h range: not shown until there are ${r.minSpanH ?? 12} h of reads (${r.n} reads over ${r.spanH < 1 ? "under an hour" : `${Math.round(r.spanH)} h`} so far). The headline is smoothed over 3 h.`;
  return `24 h range: ${usd(r.spark.lo)} to ${usd(r.spark.hi)} of spot (k ${kfmt(r.k.lo)} to ${kfmt(r.k.hi)}), from ${r.n} reads over ${Math.round(r.spanH)} h`;
}

/** When the class is held at an edge, say both, so the badge and the "could be" line never seem to disagree. */
export function HeldLine({ cls, smooth }: { cls: string; smooth: Smooth }) {
  if (!smooth?.held) return null;
  return (
    <p className="v17-held">
      <b>{CLS[cls] ?? cls}</b> (held; latest raw read <b>{CLS[smooth.rawCls] ?? smooth.rawCls}</b>). {smooth.heldReason ? `${smooth.heldReason} ` : ""}{HYST}
    </p>
  );
}

export function V17Lines({ r24, smooth, spread, only }: { r24: R24; smooth: Smooth; spread: Spread; only?: "range" | "all" }) {
  const rt = range24Text(r24);
  return (
    <>
      {rt && <p className="v17-r">{rt}</p>}
      {only !== "range" && smooth && (
        <p className="v17-s">
          Smoothed over {Math.round(smooth.windowMin / 60)} h (median of the reads); latest raw read k {kfmt(smooth.rawK)} ({CLS[smooth.rawCls] ?? smooth.rawCls}).{!smooth.held ? ` ${HYST}` : ""}
        </p>
      )}
      {only !== "range" && spread && <p className="v17-p">{spread.wide ? <b>Wide range. </b> : null}{spread.text}.</p>}
    </>
  );
}
