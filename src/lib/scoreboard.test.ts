import { describe, expect, it } from "vitest";
import { buildScoreboard } from "./scoreboard";
import { PREREG, type ForwardResult } from "./forward";

const auc = (a: number) => ({ auc: a, lo: a - 0.1, hi: a + 0.1, n: 10, events: 3 });
describe("buildScoreboard", () => {
  it("says waiting with no forward result", () => {
    const s = buildScoreboard(null, PREREG.scoredFrom - 1);
    expect(s.state).toBe("waiting");
    expect(s.primary).toBeNull();
    expect(s.headline).toMatch(/No scored window yet/);
  });
  it("reports scored windows whatever they say", () => {
    const f = {
      units: [{ ratedAt: PREREG.scoredFrom + 300_000 }],
      windows: [{ coin: "x", ratedAt: PREREG.scoredFrom + 300_000, horizonH: 24, cls: "high", k: 2, side: "down", status: "scored", dirMove: true }],
      events: [], dryRun: { windows: 4 },
      v2: { primary: { kind: "dirMove", horizonH: 24 }, summaries: [{ kind: "dirMove", horizonH: 24, scored: 1, events: 1, days: 1, baseRate: 1, baseLo: 0, baseHi: 1, groups: [], k: auc(0.4), oiDepth: auc(0.6), vol: auc(0.5), kMinusVol: null, note: "" }] },
    } as unknown as ForwardResult;
    const s = buildScoreboard(f, PREREG.scoredFrom + 86_400_000);
    expect(s.state).toBe("scoring");
    expect(s.primary?.auc.k.auc).toBe(0.4);
    expect(s.headline).toMatch(/AUC 0.40/);
    expect(s.headline).toMatch(/not a result yet/);
  });
});
