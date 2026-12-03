import { describe, expect, it } from "vitest";
import { alertMessage, reviewAlert, reviewAlerts, MODEL_CHANGES, SMOOTHING_LIVE_AT } from "./alert-text";
import type { AlertsFile } from "./alerts";

describe("alertMessage", () => {
  it("leads with the measured part and labels the rest as modelled", () => {
    const m = alertMessage({ symbol: "FIGHT", label: "Extreme", k: 34.7, spark: 75_000, q: 2_600_000, moveQ: 0.049, side: "down" });
    expect(m.startsWith("$75k of spot selling moves FIGHT -4.9%")).toBe(true);
    expect(m).toContain("Modelled: puts $2.6M of leveraged longs inside the liquidation range.");
    expect(m).not.toMatch(/would trigger/);
  });
  it("says buying and shorts on the rise side", () => {
    const m = alertMessage({ symbol: "SWARMS", label: "Extreme", k: 9.9, spark: 30_000, q: 316_000, moveQ: 0.05, side: "up" });
    expect(m).toContain("$30k of spot buying moves SWARMS +5.0%");
    expect(m).toContain("leveraged shorts");
  });
});
describe("reviewAlert", () => {
  const ctx = { cannotRate: new Set(["stonk"]), now: 1 };
  it("withdraws a Cannot-rate market, flags a model change and pre-smoothing rises, keeps later ones", () => {
    expect(reviewAlert({ at: SMOOTHING_LIVE_AT + 3 * 3600_000, coin: "stonk" }, ctx).status).toBe("withdrawn");
    const v = MODEL_CHANGES.find((m) => m.version === "v1.5")!;
    expect(reviewAlert({ at: v.at + 10 * 60_000, coin: "wif" }, ctx).reason).toMatch(/v1\.5/);
    expect(reviewAlert({ at: SMOOTHING_LIVE_AT - 10 * 60_000, coin: "wif" }, ctx).status).toBe("suspect");
    expect(reviewAlert({ at: SMOOTHING_LIVE_AT + 3 * 3600_000, coin: "wif" }, ctx).status).toBe("ok");
  });
  it("reviews a file once and returns null when nothing changes", () => {
    const file = { total: 1, items: [{ id: "a", coin: "wif", at: SMOOTHING_LIVE_AT - 1 }] } as unknown as AlertsFile;
    const r = reviewAlerts(file, ctx)!;
    expect(r.items[0].review?.status).toBe("suspect");
    expect(reviewAlerts(r, ctx)).toBeNull();
  });
});
