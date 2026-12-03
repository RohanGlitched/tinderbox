// /api/v1/spark, as a pure function of a stored market: one rule for the path and the spend, so the headline, the calculator chip
// and the API agree. Rule: the headline is the path that SET the rating (slat.worst.path), on the worse side, on the Central
// parameters, at the market's own Spark@Q spend (slat.worst.spark), on the stored inputs (their reference price is inputs.price).
import { cascade, classOf, firebreak, fuelAt, fuelMap, indexPaths, invert, perpPath, rateSide, sparkAt, xMaxFor, type FuelMap, type MarketInputs } from "./model/model";
import { SCENARIOS, type ClassId, type Params, type ScenarioId, type Side } from "./model/params";

export type PathId = "spot" | "perp" | "index";
export const PATH_IDS: PathId[] = ["spot", "perp", "index"];

type Curve = { F: (x: number) => number; f: FuelMap; Q: number; moveQ: number; spark: number; k: number; lowerBound?: boolean; measured?: number; venue?: string };

/** the three firebreaks for one side; perp and index are null where the market has no such book or index */
export function pathCurves(inp: MarketInputs, side: Side, p: Params): Record<PathId, Curve | null> {
  const sp = sparkAt(inp, side, p);
  const pp = perpPath(inp, side, p);
  const ipAll = indexPaths(inp, side, p);
  const ip = ipAll?.set ?? ipAll?.any ?? null; // the one that can set the rating, else the worst venue as a lower bound
  return {
    spot: { F: sp.F, f: sp.f, Q: sp.Q, moveQ: sp.moveQ, spark: sp.spark, k: sp.spark > 0 ? sp.Q / sp.spark : Infinity },
    perp: pp ? { F: pp.F, f: pp.f, Q: pp.Q, moveQ: pp.moveQ, spark: pp.spark, k: pp.k } : null,
    index: ip ? { F: ip.F, f: ip.f, Q: ip.Q, moveQ: ip.moveQ, spark: ip.spark, k: ip.k, lowerBound: ip.lowerBound, measured: ip.measured, venue: ip.venue } : null,
  };
}

const r0 = (x: number) => Math.round(x);
const r4 = (x: number) => (Number.isFinite(x) ? Math.round(x * 1e4) / 1e4 : x);
const fin = (x: number) => (Number.isFinite(x) ? x : null);

/** what `usd` of spot (or of the path's own book) does on this path: the price move and the leveraged positions that move reaches */
function spendOn(c: Curve, side: Side, usd: number) {
  const x = invert(c.F, usd, xMaxFor(side));
  const burn = fuelAt(c.f, x);
  return { usd: Math.round(usd * 100) / 100, move: r4(x), reachedUsd: r0(burn), liquidated: r0(burn), ignition: usd > 0 ? r4(burn / usd) : 0 };
}

export type SparkMarket = {
  inputs: MarketInputs;
  params?: Record<ScenarioId, Params>;
  slat: { cannotRate?: unknown; worst: { path?: PathId; pathUsed?: PathId; side: Side; spark: number; k: number } };
};

export type SparkQuery = { side?: Side; scenario?: ScenarioId; path?: PathId; usd?: number; solanaOnly?: boolean };

export function sparkReport(m: SparkMarket, q: SparkQuery = {}) {
  const worst = m.slat.worst;
  const side: Side = q.side ?? worst.side;
  const sc: ScenarioId = q.scenario ?? "central";
  const p = m.params?.[sc] ?? SCENARIOS[sc];
  const rating = rateSide(m.inputs, side, p);
  const curves = pathCurves(m.inputs, side, p);
  const ratingPath: PathId = rating.path;
  const sel: PathId = q.path && curves[q.path] ? q.path : q.path ? "spot" : ratingPath;
  // the spend every path is asked about: the caller's, else this market's own headline spend (so the three paths are comparable)
  const headlineSpend = worst.spark;
  const usd = q.usd ?? headlineSpend;

  const paths = {} as Record<PathId, Record<string, unknown> | null>;
  for (const id of PATH_IDS) {
    const c = curves[id];
    if (!c) { paths[id] = null; continue; }
    paths[id] = {
      k: fin(r4(c.k)), spark: r0(c.spark), q: r0(c.Q), moveQ: r4(c.moveQ), sets: id === ratingPath,
      ...(id === "index" ? { venue: c.venue ?? null, measured: c.measured != null ? r4(c.measured) : null, lowerBound: Boolean(c.lowerBound) } : {}),
      spend: spendOn(c, side, usd),
    };
  }

  // the selected path (default: the one that set the rating) is what the top-level fields describe
  const s = curves[sel]!;
  const useSolana = q.solanaOnly && sel === "spot";
  const sf = useSolana ? firebreak(m.inputs, side, p, "solana") : s.F;
  const spendSel = { ...spendOn({ ...s, F: sf }, side, usd), solanaLeg: r0(firebreak(m.inputs, side, p, "solana")(invert(sf, usd, xMaxFor(side)))) };
  const casc = cascade(sf, s.f, usd, p, side);

  // headline: central, worse side, rating path, spend = slat.worst.spark. Independent of side/scenario/usd in the query.
  const hp = SCENARIOS.central;
  const hpar = m.params?.central ?? hp;
  const hSide = worst.side;
  const hPath: PathId = (worst.pathUsed ?? worst.path ?? "spot");
  const hc = (hSide === side && sc === "central" ? curves : pathCurves(m.inputs, hSide, hpar))[hPath] ?? pathCurves(m.inputs, hSide, hpar).spot!;
  const hx = invert(hc.F, headlineSpend, xMaxFor(hSide));
  const headline = m.slat.cannotRate ? null : { path: hPath, spend: r0(headlineSpend), reachedUsd: r0(fuelAt(hc.f, hx)), k: fin(r4(hc.k)), side: hSide };

  return {
    side, scenario: sc, path: sel, ratingPath,
    referencePrice: m.inputs.price,
    q: r0(s.Q), moveQ: r4(s.moveQ), spark: r0(s.spark), k: fin(r4(s.k)),
    class: (sel === ratingPath ? rating.cls : classOf(s.k)) as ClassId,
    sparkSolana: rating.sparkSolana, sparkCex: rating.sparkCex,
    spend: { ...spendSel, cascade: { finalMove: casc.finalMove, burn: casc.burn, steps: casc.steps } },
    paths,
    headline,
  };
}
