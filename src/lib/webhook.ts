// Fire Watch webhooks: a subscriber attaches their own Discord or Slack incoming-webhook URL to a paid
// subscription. Everything here is SSRF-safe by construction: only https URLs on discord.com / discordapp.com
// (/api/webhooks/<id>/<token>) or hooks.slack.com (/services/T/B/token) are accepted, no IPs, no ports, no
// userinfo, no query, no redirects (fetch uses redirect:"error"), 5 s timeout. The token is never logged and
// never returned: use maskWebhook() for anything a person or a log sees.
//
// Proof of possession: the request carries an ed25519 signature, made by the payer wallet of the subscription,
// over webhookMessage(...). The payment signature itself is public on chain, so it is NOT a secret; a wallet
// signature is. The message binds the subscription, the action, the sha256 of the URL and a timestamp (10 min).
import { createHash, createPublicKey, verify as nodeVerify } from "node:crypto";
import type { Store } from "./store/types";
import type { Subscription } from "./watch";

export type WebhookKind = "discord" | "slack";
export type WebhookRecord = {
  kind: WebhookKind;
  url: string;
  /** optional Spark@Q line in dollars: also alert when the spark falls under it */
  line?: number;
  createdAt: number;
  updatedAt: number;
  /** wallet that attached it (the payer) */
  by: string;
};
export type WebhookStore = Record<string, WebhookRecord>;
export const WEBHOOKS_KEY = "watch/webhooks.json";

/** Local receiver (the end-to-end test only): never on Vercel. */
export const allowLocal = () => process.env.ALERT_WEBHOOK_ALLOW_LOCAL === "1" && !process.env.VERCEL;

const DISCORD_HOSTS = new Set(["discord.com", "discordapp.com"]);
const DISCORD_PATH = /^\/api(?:\/v\d{1,2})?\/webhooks\/\d{15,25}\/[A-Za-z0-9_-]{20,120}$/;
const SLACK_PATH = /^\/services\/T[A-Z0-9]{6,20}\/B[A-Z0-9]{6,20}\/[A-Za-z0-9]{16,40}$/;
const LOCAL_PATH = /^\/(discord|slack)\/[A-Za-z0-9_-]{1,64}$/;

export type Parsed = { ok: true; kind: WebhookKind; url: string } | { ok: false; reason: string };

export function parseWebhookUrl(raw: unknown, local = allowLocal()): Parsed {
  if (typeof raw !== "string" || raw.length > 400) return { ok: false, reason: "The webhook URL is missing or too long." };
  const s = raw.trim();
  if (/[\s\\\u0000-\u001f]/.test(s)) return { ok: false, reason: "The webhook URL has characters that are not allowed." };
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return { ok: false, reason: "That is not a URL." };
  }
  if (u.username || u.password) return { ok: false, reason: "The webhook URL must not contain credentials." };
  if (u.search || u.hash) return { ok: false, reason: "The webhook URL must not have a query or fragment." };
  if (local && u.protocol === "http:" && u.hostname === "127.0.0.1" && u.port && LOCAL_PATH.test(u.pathname)) {
    return { ok: true, kind: u.pathname.startsWith("/slack/") ? "slack" : "discord", url: u.href };
  }
  if (u.protocol !== "https:") return { ok: false, reason: "The webhook URL must use https." };
  if (u.port) return { ok: false, reason: "The webhook URL must not name a port." };
  const host = u.hostname;
  if (DISCORD_HOSTS.has(host)) {
    if (!DISCORD_PATH.test(u.pathname)) return { ok: false, reason: "That is not a Discord webhook URL (https://discord.com/api/webhooks/<id>/<token>)." };
    return { ok: true, kind: "discord", url: u.href };
  }
  if (host === "hooks.slack.com") {
    if (!SLACK_PATH.test(u.pathname)) return { ok: false, reason: "That is not a Slack webhook URL (https://hooks.slack.com/services/T…/B…/…)." };
    return { ok: true, kind: "slack", url: u.href };
  }
  return { ok: false, reason: "Only Discord and Slack incoming webhooks are accepted." };
}

/** The URL with its token removed, safe for logs, API responses and the page. */
export function maskWebhook(rec: { kind: WebhookKind; url: string }): string {
  try {
    const u = new URL(rec.url);
    if (rec.kind === "slack") return `${u.origin}/services/T…/B…/••••`;
    const m = u.pathname.match(/^(\/api(?:\/v\d{1,2})?\/webhooks\/)(\d+)\//);
    return m ? `${u.origin}${m[1]}${m[2]}/••••` : `${u.origin}/••••`;
  } catch {
    return "••••";
  }
}

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

// ---- signed proof ----
export const WEBHOOK_MESSAGE_TTL_MS = 10 * 60_000;
export function webhookMessage(subscription: string, action: "set" | "remove", url: string | null, ts: number): string {
  return `Tinderbox Fire Watch webhook\nsubscription: ${subscription}\naction: ${action}\nurl-sha256: ${url ? sha256(url) : "-"}\nts: ${ts}`;
}

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export function b58decode(s: string): Uint8Array | null {
  if (!/^[1-9A-HJ-NP-Za-km-z]+$/.test(s)) return null;
  let n = 0n;
  for (const c of s) n = n * 58n + BigInt(B58.indexOf(c));
  const bytes: number[] = [];
  while (n > 0n) {
    bytes.unshift(Number(n & 0xffn));
    n >>= 8n;
  }
  for (const c of s) {
    if (c === "1") bytes.unshift(0);
    else break;
  }
  return Uint8Array.from(bytes);
}

const SPKI_ED25519 = Buffer.from("302a300506032b6570032100", "hex");
export function verifyWalletSignature(wallet: string, message: string, signature: string): boolean {
  try {
    const key = b58decode(wallet);
    if (!key || key.length !== 32) return false;
    const sig = /^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(signature) ? b58decode(signature) : Buffer.from(signature, "base64");
    if (!sig || sig.length !== 64) return false;
    const pub = createPublicKey({ key: Buffer.concat([SPKI_ED25519, Buffer.from(key)]), format: "der", type: "spki" });
    return nodeVerify(null, Buffer.from(message), pub, Buffer.from(sig));
  } catch {
    return false;
  }
}

// ---- rate limiting ----
export class Limiter {
  private hits = new Map<string, number[]>();
  constructor(private max: number, private windowMs: number) {}
  /** true when the call is allowed (and counted) */
  take(key: string, now = Date.now()): boolean {
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (list.length >= this.max) {
      this.hits.set(key, list);
      return false;
    }
    list.push(now);
    this.hits.set(key, list);
    if (this.hits.size > 5000) for (const [k, v] of this.hits) if (!v.some((t) => now - t < this.windowMs)) this.hits.delete(k);
    return true;
  }
}
// registration: per IP and per subscription (best effort per serverless instance; the signature check is the real gate)
export const ipLimiter = new Limiter(12, 3600_000);
export const subLimiter = new Limiter(6, 3600_000);

// delivery: per webhook at most MAX_PER_HOUR messages and COOLDOWN_MS between two
export const MAX_PER_HOUR = Number(process.env.ALERT_WEBHOOK_MAX_PER_HOUR || 6);
export const COOLDOWN_MS = Number(process.env.ALERT_WEBHOOK_COOLDOWN_MS || 60_000);
export function deliveryAllowed(recent: number[], now: number, max = MAX_PER_HOUR, cooldown = COOLDOWN_MS): "ok" | "cooldown" | "hourly_cap" {
  const hour = recent.filter((t) => now - t < 3600_000);
  if (hour.some((t) => now - t < cooldown)) return "cooldown";
  if (hour.length >= max) return "hourly_cap";
  return "ok";
}

// ---- sending ----
export type SendResult = { ok: boolean; status: number | string; ms: number };
/** POST a JSON body to a validated webhook. No redirects, 5 s timeout. Never throws, never exposes the URL. */
export async function postWebhook(rec: { kind: WebhookKind; url: string }, body: unknown): Promise<SendResult> {
  const t0 = Date.now();
  const p = parseWebhookUrl(rec.url);
  if (!p.ok) return { ok: false, status: "invalid_url", ms: 0 };
  try {
    const r = await fetch(p.url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(5000) });
    return { ok: r.status >= 200 && r.status < 300, status: r.status, ms: Date.now() - t0 };
  } catch (e) {
    const name = (e as Error).name;
    return { ok: false, status: name === "TimeoutError" ? "timeout" : "network_error", ms: Date.now() - t0 };
  }
}

export type AlertPayloadInput = { symbol: string; title: string; text: string; url: string; color?: number; fields?: { name: string; value: string }[]; at: number };
export function webhookBody(kind: WebhookKind, a: AlertPayloadInput) {
  if (kind === "slack") return { text: `*${a.title}*\n${a.text}\n<${a.url}|Open the market>` };
  return {
    content: a.title,
    allowed_mentions: { parse: [] as string[] },
    embeds: [{ title: a.title, description: a.text, url: a.url, color: a.color ?? 0xdd8a35, fields: (a.fields ?? []).map((f) => ({ ...f, inline: true })), timestamp: new Date(a.at).toISOString(), footer: { text: "Tinderbox Fire Watch" } }],
  };
}

// ---- registration (the route is a thin wrapper) ----
export type RegisterBody = { subscription?: unknown; wallet?: unknown; action?: unknown; webhookUrl?: unknown; ts?: unknown; signature?: unknown; sparkLine?: unknown };
export type RegisterResult = { status: number; json: Record<string, unknown> };

export async function registerWebhook(opts: { store: Store; body: RegisterBody; ip: string; now?: number; verifyDelivery?: boolean }): Promise<RegisterResult> {
  const now = opts.now ?? Date.now();
  const b = opts.body ?? {};
  const err = (status: number, error: string): RegisterResult => ({ status, json: { error } });
  if (!ipLimiter.take(`ip:${opts.ip}`, now)) return err(429, "Too many webhook changes from this address. Try again in an hour.");
  const id = typeof b.subscription === "string" ? b.subscription : "";
  const wallet = typeof b.wallet === "string" ? b.wallet : "";
  const action = b.action === "remove" ? "remove" : "set";
  const ts = Number(b.ts);
  const signature = typeof b.signature === "string" ? b.signature : "";
  if (!/^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(id) && !/^[A-Za-z0-9_-]{6,100}$/.test(id)) return err(400, "subscription must be the payment signature of a verified Fire Watch payment.");
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)) return err(400, "wallet must be the payer's Solana address.");
  if (!Number.isFinite(ts) || Math.abs(now - ts) > WEBHOOK_MESSAGE_TTL_MS) return err(400, "ts is missing or more than 10 minutes away from now.");
  let parsed: Extract<Parsed, { ok: true }> | null = null;
  if (action === "set") {
    const p = parseWebhookUrl(b.webhookUrl);
    if (!p.ok) return err(400, p.reason);
    parsed = p;
  }
  if (!verifyWalletSignature(wallet, webhookMessage(id, action, parsed?.url ?? null, ts), signature)) return err(401, "The signature does not match: sign the message from GET /api/v1/watch/webhook with the payer wallet.");
  if (!subLimiter.take(`sub:${id}`, now)) return err(429, "Too many webhook changes for this subscription. Try again in an hour.");
  const subs = (await opts.store.getJSON<Subscription[]>("watch/subscriptions.json")) ?? [];
  const sub = subs.find((s) => s.id === id);
  if (!sub || sub.payer !== wallet) return err(403, "No verified Fire Watch payment from this wallet has that signature.");
  if (sub.endsAt <= now) return err(403, "That subscription has ended.");
  const hooks = (await opts.store.getJSON<WebhookStore>(WEBHOOKS_KEY)) ?? {};
  if (action === "remove") {
    delete hooks[id];
    await opts.store.putJSON(WEBHOOKS_KEY, hooks);
    return { status: 200, json: { ok: true, subscription: id, webhook: null } };
  }
  const line = b.sparkLine === undefined || b.sparkLine === null || b.sparkLine === "" ? undefined : Number(b.sparkLine);
  if (line !== undefined && !(line > 0 && line < 1e12)) return err(400, "sparkLine must be a positive number of dollars.");
  const rec: WebhookRecord = { kind: parsed!.kind, url: parsed!.url, ...(line ? { line } : {}), createdAt: hooks[id]?.createdAt ?? now, updatedAt: now, by: wallet };
  if (opts.verifyDelivery !== false) {
    const r = await postWebhook(rec, webhookBody(rec.kind, { symbol: sub.coin, title: "Fire Watch connected", text: `You will get an alert here when ${sub.coin}'s fire danger class rises${line ? ` or its Spark@Q falls under $${line.toLocaleString("en-US")}` : ""}. Remove this webhook any time from the Fire Watch page.`, url: process.env.NEXT_PUBLIC_SITE_URL || "https://tinderbox-six.vercel.app", color: 0x5b9fb0, at: now }));
    if (!r.ok) return err(422, `The webhook did not accept a test message (${r.status}). Check the URL and try again.`);
  }
  hooks[id] = rec;
  await opts.store.putJSON(WEBHOOKS_KEY, hooks);
  return { status: 200, json: { ok: true, subscription: id, webhook: { kind: rec.kind, masked: maskWebhook(rec), line: rec.line ?? null, since: rec.createdAt, updatedAt: rec.updatedAt } } };
}

export async function getWebhooks(store: Store): Promise<WebhookStore> {
  return (await store.getJSON<WebhookStore>(WEBHOOKS_KEY)) ?? {};
}
export function publicWebhook(rec?: WebhookRecord | null) {
  return rec ? { kind: rec.kind, masked: maskWebhook(rec), line: rec.line ?? null, since: rec.createdAt } : null;
}
