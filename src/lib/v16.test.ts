import { describe, expect, it } from "vitest";
import { baselineCheck, capView, classStability, spearman, solanaFuel } from "./v16";
import type { SideSummary } from "./types";

const sens = (ks: number[]) => [{ group: "Base", label: "Central", up: { cls: "moderate" as const, k: 1.45 }, down: { cls: "moderate" as const, k: 1.45 } },
  ...ks.map((k, i) => ({ group: "g", label: "r" + i, up: { cls: (k >= 1.5 ? "high" : "moderate") as "high" | "moderate", k }, down: { cls: (k >= 1.5 ? "high" : "moderate") as "high" | "moderate", k } }))];

describe("classStability", () => {
  it("says 'Moderate, could be High' when 9 of 20 rows flip up (R4: SOL)", () => {
    const ks = [...Array(9).fill(1.7), ...Array(11).fill(1.2)];
    const s = classStability("down", "moderate", 1.45, sens(ks), { lo: 1.1, hi: 2.0 });
    expect(s.text).toBe("Moderate, could be High");
    expect(s.flipCount).toBe(9);
    expect(s.rows).toBe(20);
    expect(s.firm).toBe(false);
    expect(s.nextUp?.threshold).toBe(1.5);
  });
  it("stays firm when nothing flips", () => {
    const s = classStability("down", "moderate", 0.9, sens(Array(10).fill(0.9)).map((r) => ({ ...r, up: { cls: "moderate" as const, k: 0.9 }, down: { cls: "moderate" as const, k: 0.9 } })), { lo: 0.8, hi: 1.0 });
    expect(s.text).toBe("Moderate");
    expect(s.firm).toBe(true);
  });
});

describe("capView", () => {
  const w = { k: 40, kSpot: 20, kPerp: 12, kIndex: 40, pathUsed: "index", path: "index", indexVenue: "Binance", side: "down" } as unknown as SideSummary;
  it("builds the cap for an index-set rating on that venue's OI, not on all traced OI", () => {
    const v = capView(w, 10_000_000, [{ venue: "Binance", oi: 4_000_000 }], { low: 100, high: 500, rows: 20, saturated: 0 }, 375_000, { up: 40_000, down: 30_000 });
    expect(v.setBy.scope).toBe("venue");
    expect(v.venueCap?.cap).toBe(150_000);
    expect(v.capToLiquidDepth).toBeCloseTo(12.5, 1);
    expect(v.leadWith).toBe("band");
  });
});

describe("baselineCheck", () => {
  it("spearman is 1 for the same order and -1 reversed", () => {
    expect(spearman([1, 2, 3, 4], [10, 20, 30, 40])).toBeCloseTo(1, 6);
    expect(spearman([1, 2, 3, 4], [40, 30, 20, 10])).toBeCloseTo(-1, 6);
  });
  it("counts the doors and reports no Low", () => {
    const items = [1, 2, 3, 4].map((i) => ({ coin: "c" + i, symbol: "C" + i, k: i, cls: "high" as const, door: (i % 2 ? "index" : "spot") as "index" | "spot", oi: i * 100, liquidUp: 10, liquidDown: 20 }));
    const b = baselineCheck(items);
    expect(b.doors.index).toBe(2);
    expect(b.lowCount).toBe(0);
    expect(b.spearman).toBeCloseTo(1, 6);
  });
});

describe("solanaFuel (v1.8)", () => {
  it("counts Jupiter at (long + short) / 2 and shows the rated side's on-chain figure beside it", () => {
    const jup = { longOi: 34_900_000, shortOi: 6_070_000 };
    const counted = [{ id: "jupiter_perps", name: "Jupiter Perps", oi: (jup.longOi + jup.shortOi) / 2 }];
    const f = solanaFuel(counted, 800_000_000, jup, "down", 1.2);
    expect(f.jupiter!.countedOi).toBe(Math.round((jup.longOi + jup.shortOi) / 2));
    expect(f.jupiter!.ratedSideOi).toBe(34_900_000);
    expect(f.jupiter!.ratedSide).toBe("long");
    expect(f.jupiter!.longOi + f.jupiter!.shortOi).toBeCloseTo(2 * f.jupiter!.countedOi, -1);
    expect(f.jupiter!.convention).toMatch(/\(long \+ short\) \/ 2/);
  });
  it("reports Drift as counted, verified-not-counted or not listed, and splits Solana-native from the rest", () => {
    const drift = { name: "SOL-PERP", long: 375_000, short: -396_000, mult: 1, maxLev: 20, verified: true, at: 1, slot: 2 };
    const counted = [{ id: "drift", name: "Drift", oi: 25_700_000 }];
    const a = solanaFuel(counted, 1_000_000_000, null, "down", 1, drift, 66.8);
    expect(a.drift.status).toBe("counted");
    expect(a.drift.longUsd).toBe(Math.round(375_000 * 66.8));
    expect(a.split.solanaNative.oi).toBe(25_700_000);
    expect(a.split.cex.oi).toBe(974_300_000);
    expect(solanaFuel([], 1e9, null, "down", 1, drift, 66.8).drift.status).toBe("verified");
    expect(solanaFuel([], 1e9, null, "down", 1, { ...drift, verified: false }, 66.8).drift.status).toBe("unverified");
    expect(solanaFuel([], 1e9, null, "down", 1).drift.status).toBe("not-listed");
    expect(solanaFuel([], 1e9, null, "down", 1).split.text).toMatch(/offshore/);
  });
});
