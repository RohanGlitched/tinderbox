// v1.8 (R6): the Fire Watch alert text leads with the measured part and labels the rest as modelled; logged alerts caused by a model change,
// or by a market that is now Cannot rate, are marked; and the worker adds hysteresis before it alerts again on the same coin.
import type { Alert, AlertsFile } from "./alerts";

const money = (x: number) => (x >= 1e6 ? "$" + (x / 1e6).toFixed(x >= 1e7 ? 0 : 1) + "M" : x >= 1e3 ? "$" + Math.round(x / 1e3) + "k" : "$" + Math.round(x));

/** "$75k of spot selling moves FIGHT -4.9% (measured ...). Modelled: puts $2.6M of leveraged longs inside the liquidation range. FIGHT rose to Extreme (k 34.7)." Never says "would trigger". */
export function alertMessage(a: { symbol: string; label: string; k: number; spark: number; q: number; moveQ: number; side: "up" | "down" }): string {
  const act = a.side === "up" ? "buying" : "selling";
  const who = a.side === "up" ? "short" : "long";
  const mv = (a.side === "up" ? "+" : "-") + (a.moveQ * 100).toFixed(1) + "%";
  const k = a.k < 10 ? a.k.toFixed(2) : a.k.toFixed(1);
  return `${money(a.spark)} of spot ${act} moves ${a.symbol} ${mv} (measured from the order books and Jupiter quotes). Modelled: puts ${money(a.q)} of leveraged ${who}s inside the liquidation range. ${a.symbol} rose to ${a.label} (k ${k}).`;
}

/** The moments a model version went live on the worker (UTC ms, Dec 3 2026): a class rise soon after one may be the model, not the market. */
export const MODEL_CHANGES: { version: string; at: number }[] = [
  { version: "v1.2", at: Date.UTC(2026, 11, 3, 10, 40) }, { version: "v1.3", at: Date.UTC(2026, 11, 3, 11, 30) }, { version: "v1.4", at: Date.UTC(2026, 11, 3, 12, 40) },
  { version: "v1.5", at: Date.UTC(2026, 11, 3, 13, 45) }, { version: "v1.6", at: Date.UTC(2026, 11, 3, 14, 50) }, { version: "v1.7", at: Date.UTC(2026, 11, 3, 17, 49) }, { version: "v1.8", at: Date.UTC(2026, 11, 3, 19, 50) },
];
export const MODEL_CHANGE_WINDOW_MS = 45 * 60_000;
/** smoothing and class hysteresis went live with v1.7: a rise logged before then may be one read crossing an edge */
export const SMOOTHING_LIVE_AT = Date.UTC(2026, 11, 3, 17, 49);
/** an alert on the same coin is suppressed for this long unless the class is strictly higher than the one last alerted */
export const ALERT_REARM_MS = 6 * 3600_000;
/** a class must hold this long (the smoothed class, already held by hysteresis) before it alerts */
export const ALERT_CONFIRM_MS = 30 * 60_000;

type Review = NonNullable<Alert["review"]>;
export function reviewAlert(a: Pick<Alert, "at" | "coin" | "demo">, ctx: { cannotRate: Set<string>; now: number }): Review {
  if (a.demo) return { status: "ok", reason: "demonstration record", at: ctx.now };
  if (ctx.cannotRate.has(a.coin)) return { status: "withdrawn", reason: "this market is now Cannot rate (traced open interest under 25% of the total), so the class this alert reported is not one the board gives it", at: ctx.now };
  const ch = MODEL_CHANGES.find((m) => a.at >= m.at && a.at - m.at <= MODEL_CHANGE_WINDOW_MS);
  if (ch) return { status: "suspect", reason: `raised within 45 minutes of model ${ch.version} going live: it may be the model change, not the market`, at: ctx.now };
  if (a.at < SMOOTHING_LIVE_AT) return { status: "suspect", reason: "raised before the smoothed headline and class hysteresis (model v1.7): one read crossing a class edge could have caused it", at: ctx.now };
  return { status: "ok", reason: "raised under model v1.7 or later with hysteresis", at: ctx.now };
}

/** Mark logged alerts that have no review yet (or whose market has since become Cannot rate); returns the new file, or null when nothing changed. */
export function reviewAlerts(file: AlertsFile, ctx: { cannotRate: Set<string>; now: number }): AlertsFile | null {
  let changed = false;
  const items = file.items.map((a) => {
    if (a.review && !(a.review.status !== "withdrawn" && ctx.cannotRate.has(a.coin))) return a;
    changed = true;
    return { ...a, review: reviewAlert(a, ctx) };
  });
  return changed ? { ...file, items } : null;
}
