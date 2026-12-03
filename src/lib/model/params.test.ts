import { describe, expect, it } from "vitest";
import { MAJOR_HEDGED, SCENARIOS, isMajor, paramsFor } from "./params";
import { impactRows, summariseDrift } from "../drift";

describe("per-token hedged share", () => {
  it("only deep markets are majors", () => {
    expect(isMajor(3_968e6, 28e6)).toBe(true);
    expect(isMajor(163e6, 1.4e6)).toBe(false);
    expect(isMajor(300e6, 152e6)).toBe(false); // inflated summed depth no longer makes a major
  });
  it("majors get the higher hedged share in every scenario, others keep the published one", () => {
    const m = paramsFor(3_968e6, 28e6), o = paramsFor(50e6, 1e6);
    expect(m.central.hedged).toBe(MAJOR_HEDGED.central);
    expect(o.central.hedged).toBe(SCENARIOS.central.hedged);
    expect(m.hot.levMix).toEqual(SCENARIOS.hot.levMix);
  });
});

describe("Loop B drift", () => {
  const ladder = (k: number) => ({
    coin: "x", at: 1, startedAt: 1, source: "t", errors: [],
    buy: [100, 10_000, 100_000].map((usd) => ({ usd, out: (usd / 1) * (1 - (usd === 100 ? 0 : usd === 10_000 ? 0.001 * k : 0.02 * k)), route: [] as string[] })),
    sell: [] as { usd: number; inAmount: number; usdOut: number; route: string[] }[],
  });
  it("reports the relative change of impact at fixed sizes", () => {
    const rows = impactRows(ladder(1), ladder(2));
    const r = rows.find((x) => x.usd === 100_000 && x.side === "up")!;
    expect(r.rel).toBeGreaterThan(0.8);
  });
  it("summarises without entries", () => {
    expect(summariseDrift([], 0).entries).toBe(0);
  });
});
