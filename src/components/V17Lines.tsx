import { kfmt, usd } from "@/lib/format";

type R24 = { n: number; spanH: number; k: { lo: number; hi: number }; spark: { lo: number; hi: number }; q: { lo: number; hi: number } } | null;
type Smooth = { n: number; windowMin: number; rawK: number; rawCls: string; held: boolean } | null;
type Spread = { text: string; wide: boolean } | null;

/** The 24 h range, said honestly: while the history is short it says how many reads and how many hours it covers. */
export function range24Text(r: R24): string | null {
  if (!r || r.spanH < 12) return null;
  const span = r.spanH < 24 ? `${r.n} read${r.n === 1 ? "" : "s"} in ${r.spanH < 1 ? "under an hour" : `${Math.round(r.spanH)} h`}, since the board started` : `${r.n} reads over 24 h`;
  if (r.n < 2) return `24 h range: one read so far, history starts at deploy`;
  return `24 h range: ${usd(r.spark.lo)} to ${usd(r.spark.hi)} of spot (k ${kfmt(r.k.lo)} to ${kfmt(r.k.hi)}), from ${span}`;
}

export function V17Lines({ r24, smooth, spread, only }: { r24: R24; smooth: Smooth; spread: Spread; only?: "range" | "all" }) {
  const rt = range24Text(r24);
  return (
    <>
      {rt && <p className="v17-r">{rt}</p>}
      {only !== "range" && smooth && (
        <p className="v17-s">
          Smoothed over {Math.round(smooth.windowMin / 60)} h; latest raw read k {kfmt(smooth.rawK)}.{smooth.held ? <> <b>Class held at edge</b>: the smoothed value is within 10% of a class boundary, so the class does not flip on noise.</> : null}
        </p>
      )}
      {only !== "range" && spread && <p className="v17-p">{spread.wide ? <b>Wide range. </b> : null}{spread.text}.</p>}
    </>
  );
}
