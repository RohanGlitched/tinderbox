import { describe, expect, it } from "vitest";
import { appendPoint, holdClass, smoothHeadline, SMOOTH, type HistPoint, type SidePoint } from "./smooth";

const sp = (k: number, cls: SidePoint["cls"] = "moderate"): SidePoint => ({ k, spark: 1000 / k, q: 1000, moveQ: 0.04, cls });
const H = 3600_000;
const pt = (t: number, k: number, pub: SidePoint["cls"] = "moderate"): HistPoint => ({ t, up: sp(0.2, "low"), down: sp(k), pub: { up: "low", down: pub } });

describe("holdClass", () => {
  it("keeps a class when k sits just across an edge (MET at 0.4999)", () => {
    expect(holdClass(0.4999, "moderate").cls).toBe("moderate");
    expect(holdClass(0.4999, "moderate").held).toBe(true);
  });
  it("moves down only past the margin, up only past the margin", () => {
    expect(holdClass(0.44, "moderate").cls).toBe("low");
    expect(holdClass(1.55, "moderate").cls).toBe("moderate");
    expect(holdClass(1.7, "moderate").cls).toBe("high");
  });
  it("takes the raw class with no history", () => {
    expect(holdClass(1.55, null).cls).toBe("high");
  });
});

describe("smoothHeadline", () => {
  it("rates the true median k of the last 3 hours (mean of the two middle reads when the count is even), not the latest read", () => {
    const now = 10 * H;
    const hist = [pt(now - 150 * 60_000, 1.6, "high"), pt(now - 120 * 60_000, 1.2), pt(now - 90 * 60_000, 1.1), pt(now - 60 * 60_000, 1.0), pt(now - 30 * 60_000, 1.05)];
    const s = smoothHeadline(now, hist, { up: sp(0.2, "low"), down: sp(0.97) });
    expect(s.side).toBe("down");
    expect(s.k).toBeCloseTo(1.075, 5);
    expect(s.smoothing.method).toBe("median");
    expect(s.smoothing.rawK).toBe(0.97);
    expect(s.smoothing.from).toBe(now - 30 * 60_000);
  });
  it("takes the middle read for an odd count and explains a held class", () => {
    const now = 10 * H;
    const hist = [pt(now - 60 * 60_000, 9.9, "extreme"), pt(now - 30 * 60_000, 9.95, "extreme")];
    const s = smoothHeadline(now, hist, { up: sp(0.2, "low"), down: sp(9.91, "veryhigh") });
    expect(s.k).toBeCloseTo(9.91, 5);
    expect(s.cls).toBe("extreme");
    expect(s.smoothing.medianCls).toBe("veryhigh");
    expect(s.smoothing.held).toBe(true);
    expect(s.smoothing.heldReason).toMatch(/stays Extreme until k falls 10% below the Extreme edge of 10 \(to 9\.00\)/);
  });
  it("ignores history older than the window and in the future", () => {
    const now = 10 * H;
    const s = smoothHeadline(now, [pt(now - 5 * H, 9), pt(now + H, 9)], { up: sp(0.2, "low"), down: sp(1) });
    expect(s.k).toBe(1);
    expect(s.smoothing.n).toBe(1);
  });
  it("reports the 24 h range", () => {
    const now = 30 * H;
    const hist = [pt(now - 20 * H, 3, "high"), pt(now - 10 * H, 1.2), pt(now - 1 * H, 1.1)];
    const s = smoothHeadline(now, hist, { up: sp(0.2, "low"), down: sp(1.0) });
    expect(s.range24h.k.lo).toBe(1);
    expect(s.range24h.k.hi).toBe(3);
    expect(s.range24h.n).toBe(4);
  });
});

describe("appendPoint", () => {
  it("adds at most one point per 15 minutes and drops what is older than 26 h", () => {
    const t0 = 100 * H;
    let h: HistPoint[] = [pt(t0 - 27 * H, 1)];
    h = appendPoint(h, pt(t0, 1));
    expect(h.length).toBe(1);
    h = appendPoint(h, pt(t0 + 5 * 60_000, 1));
    expect(h.length).toBe(1);
    h = appendPoint(h, pt(t0 + SMOOTH.minGapMs, 1));
    expect(h.length).toBe(2);
  });
});
