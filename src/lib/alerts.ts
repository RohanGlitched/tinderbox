// Fire Watch alert log and delivery log, plus the Atom / RSS feeds built from them.
// watch/alerts.json: every alert the worker fired (public: coin, kind, class change, message; no subscriber data).
// watch/deliveries.json: every delivery attempt (time, coin, channel, ok/status; no URL, no token, no wallet).
// Both are written only by the worker (newest first, capped) and read through the CDN-cached API routes.
import { getStore } from "./store";

export type AlertKind = "class_rise";
export type Alert = {
  id: string;
  coin: string;
  symbol: string;
  kind: AlertKind;
  from: string;
  to: string;
  fromLabel: string;
  toLabel: string;
  k: number;
  spark: number;
  message: string;
  url: string;
  at: number;
  /** v1.8: the model version that rated the board the alert came from */
  modelVersion?: string;
  /** v1.8: review of a logged alert: ok, suspect (across a model change, or before smoothing existed) or withdrawn (the market is now Cannot rate) */
  review?: { status: "ok" | "suspect" | "withdrawn"; reason: string; at: number };
  /** set only on a labelled demonstration record, never on a real alert */
  demo?: string;
};
export type AlertsFile = { total: number; items: Alert[] };

export type DeliveryChannel = "discord" | "slack" | "telegram";
export type Delivery = {
  id: string;
  at: number;
  coin: string;
  symbol: string;
  /** class_rise, or spark_line for a subscriber's own line (not public) */
  kind: "class_rise" | "spark_line";
  channel: DeliveryChannel;
  ok: boolean;
  /** HTTP status, or timeout / network_error / invalid_url / cooldown / hourly_cap / no_token */
  status: number | string;
  ms: number;
  /** first 8 hex of sha256(subscription id): enough to see two alerts went to one subscription, nothing more */
  sub: string;
  demo?: string;
};
export type DeliveriesFile = { counts: { total: number; ok: number; failed: number; discord: number; slack: number; telegram: number }; items: Delivery[] };

export const ALERTS_KEY = "watch/alerts.json";
export const DELIVERIES_KEY = "watch/deliveries.json";
export const ALERTS_CAP = 300;
export const DELIVERIES_CAP = 200;

export const emptyDeliveries = (): DeliveriesFile => ({ counts: { total: 0, ok: 0, failed: 0, discord: 0, slack: 0, telegram: 0 }, items: [] });

export async function getAlerts(): Promise<AlertsFile> {
  return (await getStore().getJSON<AlertsFile>(ALERTS_KEY)) ?? { total: 0, items: [] };
}
export async function getDeliveries(): Promise<DeliveriesFile> {
  return (await getStore().getJSON<DeliveriesFile>(DELIVERIES_KEY)) ?? emptyDeliveries();
}

export function addAlerts(file: AlertsFile, add: Alert[]): AlertsFile {
  return { total: file.total + add.length, items: [...add, ...file.items].sort((a, b) => b.at - a.at).slice(0, ALERTS_CAP) };
}
export function addDeliveries(file: DeliveriesFile, add: Delivery[]): DeliveriesFile {
  const counts = { ...file.counts };
  for (const d of add) {
    counts.total++;
    counts[d.ok ? "ok" : "failed"]++;
    if (d.ok) counts[d.channel]++;
  }
  return { counts, items: [...add, ...file.items].sort((a, b) => b.at - a.at).slice(0, DELIVERIES_CAP) };
}

/** What the status endpoint shows: counts of delivered messages by channel, and the latest attempt. No secrets. */
export function deliverySummary(f: DeliveriesFile) {
  const l = f.items[0];
  return { ...f.counts, last: l ? { at: l.at, coin: l.coin, symbol: l.symbol, channel: l.channel, ok: l.ok, status: l.status, demo: l.demo ?? null } : null };
}

// ---- feeds ----
export function xmlEscape(s: string): string {
  return s
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}
const entryTitle = (a: Alert) => `${a.symbol} fire danger rose to ${a.toLabel}${a.demo ? ` (${a.demo})` : ""}`;
const guid = (a: Alert) => `tag:tinderbox,2026:alert:${a.coin}:${a.at}`;

export type FeedMeta = { site: string; coin?: string; symbol?: string; format: "atom" | "rss" };
export function buildFeed(allAlerts: Alert[], meta: FeedMeta): string {
  // a withdrawn alert (its market is now Cannot rate) is kept in the log with its reason but is not pushed to a feed reader
  const alerts = allAlerts.filter((a) => a.review?.status !== "withdrawn");
  const site = meta.site.replace(/\/$/, "");
  const scope = meta.coin ? `${meta.symbol ?? meta.coin}` : "all markets";
  const title = `Tinderbox Fire Watch: ${scope}`;
  const sub = meta.coin ? `Fire-danger class rises for ${scope}, held for 30 minutes and not repeated for the same market within 6 hours unless the class is higher.` : "Fire-danger class rises for every rated perp market, held for 30 minutes and not repeated for the same market within 6 hours unless the class is higher.";
  const selfPath = meta.coin ? `/api/v1/feed/${meta.coin}` : "/api/v1/feed";
  const self = `${site}${selfPath}${meta.format === "rss" ? "?format=rss" : ""}`;
  const home = meta.coin ? `${site}/m/${meta.coin}` : `${site}/watch`;
  const newest = alerts.length ? Math.max(...alerts.map((a) => a.at)) : 0;
  const upd = new Date(newest || Date.UTC(2026, 11, 3)).toISOString();
  const head = '<?xml version="1.0" encoding="utf-8"?>\n';
  if (meta.format === "rss") {
    const items = alerts
      .map(
        (a) =>
          `    <item>\n      <title>${xmlEscape(entryTitle(a))}</title>\n      <link>${xmlEscape(site + a.url.replace(/^https?:\/\/[^/]+/, ""))}</link>\n      <guid isPermaLink="false">${xmlEscape(guid(a))}</guid>\n      <pubDate>${new Date(a.at).toUTCString()}</pubDate>\n      <category>${xmlEscape(a.coin)}</category>\n      <description>${xmlEscape(a.message)}</description>\n    </item>`,
      )
      .join("\n");
    return `${head}<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">\n  <channel>\n    <title>${xmlEscape(title)}</title>\n    <link>${xmlEscape(home)}</link>\n    <description>${xmlEscape(sub)}</description>\n    <language>en</language>\n    <lastBuildDate>${new Date(newest || Date.UTC(2026, 11, 3)).toUTCString()}</lastBuildDate>\n    <atom:link href="${xmlEscape(self)}" rel="self" type="application/rss+xml"/>\n${items}\n  </channel>\n</rss>\n`;
  }
  const entries = alerts
    .map(
      (a) =>
        `  <entry>\n    <id>${xmlEscape(guid(a))}</id>\n    <title>${xmlEscape(entryTitle(a))}</title>\n    <link href="${xmlEscape(site + a.url.replace(/^https?:\/\/[^/]+/, ""))}"/>\n    <updated>${new Date(a.at).toISOString()}</updated>\n    <category term="${xmlEscape(a.coin)}"/>\n    <summary>${xmlEscape(a.message)}</summary>\n  </entry>`,
    )
    .join("\n");
  return `${head}<feed xmlns="http://www.w3.org/2005/Atom">\n  <id>tag:tinderbox,2026:feed:${xmlEscape(meta.coin ?? "all")}</id>\n  <title>${xmlEscape(title)}</title>\n  <subtitle>${xmlEscape(sub)}</subtitle>\n  <updated>${upd}</updated>\n  <link rel="self" href="${xmlEscape(self)}"/>\n  <link rel="alternate" href="${xmlEscape(home)}"/>\n${entries}\n</feed>\n`;
}
