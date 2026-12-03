import { describe, expect, it } from "vitest";
import { addAlerts, addDeliveries, buildFeed, emptyDeliveries, xmlEscape, type Alert, type Delivery } from "./alerts";

const alert = (at: number, over: Partial<Alert> = {}): Alert => ({ id: `a${at}`, coin: "fight-2", symbol: "FIGHT", kind: "class_rise", from: "low", to: "extreme", fromLabel: "Low", toLabel: "Extreme", k: 25, spark: 1, message: `A & B <script>"x" 'y' ${at}`, url: "https://tinderbox-six.vercel.app/m/fight-2", at, ...over });

// a tiny well-formedness check: balanced tags, no raw & < > in text, attributes quoted
function wellFormed(xml: string) {
  const body = xml.replace(/<\?xml[^>]*\?>/, "");
  const stack: string[] = [];
  for (const m of body.matchAll(/<(\/?)([A-Za-z:]+)((?:\s+[A-Za-z:]+="[^"<&]*")*)\s*(\/?)>|([^<]+)/g)) {
    if (m[5] !== undefined) {
      if (/[<>]|&(?!(amp|lt|gt|quot|apos);)/.test(m[5])) return false;
    } else if (m[4]) continue;
    else if (m[1]) {
      if (stack.pop() !== m[2]) return false;
    } else stack.push(m[2]);
  }
  return stack.length === 0 && !/<[^>]*[^"\w\s/?-][^>]*"[^>]*[^"]>$/.test("");
}

describe("feeds", () => {
  it("escapes xml", () => {
    expect(xmlEscape(`<a href="x">&'</a>\u0001`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&apos;&lt;/a&gt;");
  });
  it("Atom is well formed, escaped, with stable ids", () => {
    const xml = buildFeed([alert(2000), alert(1000)], { site: "https://tinderbox-six.vercel.app/", coin: "fight-2", symbol: "FIGHT", format: "atom" });
    expect(wellFormed(xml)).toBe(true);
    expect(xml).toContain('<feed xmlns="http://www.w3.org/2005/Atom">');
    expect(xml).toContain("<id>tag:tinderbox,2026:alert:fight-2:2000</id>");
    expect(xml).toContain("A &amp; B &lt;script&gt;");
    expect(xml).not.toContain("<script>");
    expect(xml).toContain('rel="self" href="https://tinderbox-six.vercel.app/api/v1/feed/fight-2"');
    expect(buildFeed([alert(2000), alert(1000)], { site: "https://tinderbox-six.vercel.app", coin: "fight-2", symbol: "FIGHT", format: "atom" })).toBe(xml);
  });
  it("RSS 2.0 is well formed and an empty feed is valid", () => {
    const xml = buildFeed([alert(2000, { demo: "end-to-end test, local receiver" })], { site: "https://x.test", format: "rss" });
    expect(wellFormed(xml)).toBe(true);
    expect(xml).toContain('<rss version="2.0"');
    expect(xml).toContain('<guid isPermaLink="false">tag:tinderbox,2026:alert:fight-2:2000</guid>');
    expect(xml).toContain("(end-to-end test, local receiver)");
    expect(wellFormed(buildFeed([], { site: "https://x.test", coin: "wif", format: "atom" }))).toBe(true);
    expect(wellFormed(buildFeed([], { site: "https://x.test", format: "rss" }))).toBe(true);
  });
});

describe("logs", () => {
  it("alerts are newest first and capped", () => {
    let f = { total: 0, items: [] as Alert[] };
    for (let i = 0; i < 350; i++) f = addAlerts(f, [alert(i)]);
    expect(f.total).toBe(350);
    expect(f.items).toHaveLength(300);
    expect(f.items[0].at).toBe(349);
  });
  it("delivery counts only count ok messages per channel", () => {
    const d = (ok: boolean, channel: Delivery["channel"], at: number): Delivery => ({ id: String(at), at, coin: "c", symbol: "C", kind: "class_rise", channel, ok, status: ok ? 204 : "timeout", ms: 1, sub: "abcd1234" });
    const f = addDeliveries(emptyDeliveries(), [d(true, "discord", 1), d(true, "slack", 2), d(false, "discord", 3)]);
    expect(f.counts).toMatchObject({ total: 3, ok: 2, failed: 1, discord: 1, slack: 1, telegram: 0 });
    expect(f.items[0].at).toBe(3);
  });
});
