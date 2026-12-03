import { describe, expect, it } from "vitest";
import { auc, fitLogistic, scoreWindow, summarise, wilson, type RatedLeaf, type Sample } from "./forward";

const T0 = Date.UTC(2026, 11, 5, 0, 5);
const leaf = (over: Partial<RatedLeaf> = {}): RatedLeaf => ({ coin: "x", at: T0, side: "up", cls: "veryhigh", k: 6, ...over });
const flat = (n: number, price = 1): Sample[] => Array.from({ length: n }, (_, i) => ({ t: T0 + (i + 1) * 300_000, price, ch1h: 0 }));

describe("flare-up detector", () => {
  it("finds a hard move and a flare-up when the OI drop comes with it", () => {
    const s = flat(288);
    for (let i = 100; i < 288; i++) s[i] = { ...s[i], price: 1.1, ch1h: i === 110 ? -12 : 0 };
    const w = scoreWindow(leaf(), s, 24, T0 + 25 * 3600_000);
    expect(w.status).toBe("scored");
    expect(w.move?.inRatedDirection).toBe(true);
    expect(w.flare?.oiCh1h).toBe(-12);
  });
  it("a move without the OI drop is not a flare-up", () => {
    const s = flat(288);
    for (let i = 100; i < 288; i++) s[i] = { ...s[i], price: 1.1 };
    const w = scoreWindow(leaf(), s, 24, T0 + 25 * 3600_000);
    expect(w.move).not.toBeNull();
    expect(w.flare).toBeNull();
  });
  it("a window with missing samples is excluded, an unfinished one is open", () => {
    expect(scoreWindow(leaf(), flat(100), 24, T0 + 25 * 3600_000).status).toBe("excluded");
    expect(scoreWindow(leaf(), flat(100), 24, T0 + 8 * 3600_000).status).toBe("open");
  });
  it("direction is judged against the rated side", () => {
    const s = flat(288);
    for (let i = 100; i < 288; i++) s[i] = { ...s[i], price: 0.9 };
    expect(scoreWindow(leaf({ side: "up" }), s, 24, T0 + 25 * 3600_000).move?.inRatedDirection).toBe(false);
    expect(scoreWindow(leaf({ side: "down" }), s, 24, T0 + 25 * 3600_000).move?.inRatedDirection).toBe(true);
  });
});

describe("statistics", () => {
  it("Wilson interval brackets the rate", () => {
    const w = wilson(3, 20);
    expect(w.lo).toBeLessThan(0.15);
    expect(w.hi).toBeGreaterThan(0.15);
  });
  it("AUC is 1 for perfect separation and 0.5 for ties", () => {
    expect(auc([1, 2, 10, 20], [0, 0, 1, 1])).toBe(1);
    expect(auc([5, 5], [0, 1])).toBe(0.5);
  });
  it("logistic fit slopes up when high k carries the events", () => {
    const ks = [0.5, 1, 1.5, 2, 4, 6, 9, 12, 20, 30], ys = [0, 0, 0, 0, 0, 1, 0, 1, 1, 1];
    expect(fitLogistic(ks, ys).b).toBeGreaterThan(0);
  });
  it("no probability map without enough events, and the note says so", () => {
    const wins = Array.from({ length: 10 }, (_, i) => scoreWindow(leaf({ k: i + 1, cls: i > 5 ? "veryhigh" : "high" }), flat(288), 24, T0 + 25 * 3600_000));
    const s = summarise(wins, "flare", 24);
    expect(s.fit).toBeNull();
    expect(s.fitNote).toMatch(/until there are 5/);
    expect(s.scored).toBe(10);
  });
});
