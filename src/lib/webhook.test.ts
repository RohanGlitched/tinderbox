import { describe, expect, it } from "vitest";
import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { Limiter, deliveryAllowed, maskWebhook, parseWebhookUrl, postWebhook, registerWebhook, verifyWalletSignature, webhookMessage } from "./webhook";
import type { Store } from "./store/types";

const TOKEN = "a".repeat(30) + "-_" + "B".repeat(30);
const DISCORD = `https://discord.com/api/webhooks/123456789012345678/${TOKEN}`;
// assembled from parts so that no complete webhook URL sits in the source (secret scanners match the whole URL)
const SLACK = ["https://hooks.slack.com/services", "T01234ABCDE", "B01234ABCDE", "abcdefghijklmnopqrstuvwx"].join("/");

describe("webhook URL validation", () => {
  it("accepts good Discord and Slack URLs", () => {
    expect(parseWebhookUrl(DISCORD, false)).toMatchObject({ ok: true, kind: "discord" });
    expect(parseWebhookUrl(DISCORD.replace("discord.com", "discordapp.com"), false)).toMatchObject({ ok: true, kind: "discord" });
    expect(parseWebhookUrl(DISCORD.replace("/api/", "/api/v10/"), false)).toMatchObject({ ok: true });
    expect(parseWebhookUrl(SLACK, false)).toMatchObject({ ok: true, kind: "slack" });
  });
  it.each([
    ["http", DISCORD.replace("https", "http")],
    ["IPv4", "https://127.0.0.1/api/webhooks/123456789012345678/" + TOKEN],
    ["metadata IP", "https://169.254.169.254/latest/meta-data"],
    ["IPv6", "https://[::1]/api/webhooks/123456789012345678/" + TOKEN],
    ["decimal IP", "https://2130706433/api/webhooks/123456789012345678/" + TOKEN],
    ["localhost", "https://localhost/api/webhooks/123456789012345678/" + TOKEN],
    ["userinfo", `https://discord.com@evil.example/api/webhooks/123456789012345678/${TOKEN}`],
    ["userinfo2", `https://user:pw@discord.com/api/webhooks/123456789012345678/${TOKEN}`],
    ["lookalike host", `https://discord.com.evil.example/api/webhooks/123456789012345678/${TOKEN}`],
    ["subdomain", `https://evil.discord.com/api/webhooks/123456789012345678/${TOKEN}`],
    ["suffix host", `https://notdiscord.com/api/webhooks/123456789012345678/${TOKEN}`],
    ["port", `https://discord.com:8443/api/webhooks/123456789012345678/${TOKEN}`],
    ["query", DISCORD + "?wait=true"],
    ["fragment", DISCORD + "#x"],
    ["backslash", `https://discord.com\\@evil.example/api/webhooks/123456789012345678/${TOKEN}`],
    ["traversal", `https://discord.com/api/webhooks/123456789012345678/../../x`],
    ["wrong path", "https://discord.com/channels/1/2"],
    ["slack wrong path", "https://hooks.slack.com/anything"],
    ["other host", "https://example.com/hook"],
    ["not a url", "hello"],
    ["empty", ""],
  ])("rejects %s", (_n, url) => {
    expect(parseWebhookUrl(url, false).ok).toBe(false);
  });
  it("rejects non-strings and long input", () => {
    expect(parseWebhookUrl(null, false).ok).toBe(false);
    expect(parseWebhookUrl("https://discord.com/" + "a".repeat(500), false).ok).toBe(false);
  });
  it("accepts a 127.0.0.1 receiver only when local is allowed", () => {
    const u = "http://127.0.0.1:5555/discord/test-hook";
    expect(parseWebhookUrl(u, false).ok).toBe(false);
    expect(parseWebhookUrl(u, true)).toMatchObject({ ok: true, kind: "discord" });
    expect(parseWebhookUrl("http://localhost:5555/discord/x", true).ok).toBe(false);
    expect(parseWebhookUrl("http://127.0.0.1/discord/x", true).ok).toBe(false);
    expect(parseWebhookUrl("http://10.0.0.1:5555/discord/x", true).ok).toBe(false);
  });
  it("masks the token", () => {
    expect(maskWebhook({ kind: "discord", url: DISCORD })).toBe("https://discord.com/api/webhooks/123456789012345678/••••");
    expect(maskWebhook({ kind: "slack", url: SLACK })).not.toContain("abcdefghij");
  });
  it("never follows a redirect (fetch is called with redirect:error)", async () => {
    const orig = globalThis.fetch;
    let seen: RequestInit | undefined;
    globalThis.fetch = (async (_u: unknown, init?: RequestInit) => {
      seen = init;
      throw new TypeError("redirect mode is set to error");
    }) as typeof fetch;
    try {
      const r = await postWebhook({ kind: "discord", url: DISCORD }, { content: "x" });
      expect(seen?.redirect).toBe("error");
      expect(seen?.signal).toBeTruthy();
      expect(r).toMatchObject({ ok: false, status: "network_error" });
      expect(JSON.stringify(r)).not.toContain(TOKEN);
    } finally {
      globalThis.fetch = orig;
    }
  });
  it("refuses to post to an invalid stored URL", async () => {
    expect(await postWebhook({ kind: "discord", url: "https://evil.example/x" }, {})).toMatchObject({ ok: false, status: "invalid_url" });
  });
});

describe("rate limiting", () => {
  it("Limiter allows max per window and recovers", () => {
    const l = new Limiter(2, 1000);
    expect(l.take("a", 0)).toBe(true);
    expect(l.take("a", 10)).toBe(true);
    expect(l.take("a", 20)).toBe(false);
    expect(l.take("b", 20)).toBe(true);
    expect(l.take("a", 1100)).toBe(true);
  });
  it("delivery: cooldown and hourly cap", () => {
    const now = 10_000_000;
    expect(deliveryAllowed([], now, 3, 60_000)).toBe("ok");
    expect(deliveryAllowed([now - 30_000], now, 3, 60_000)).toBe("cooldown");
    expect(deliveryAllowed([now - 600_000, now - 900_000, now - 1_200_000], now, 3, 60_000)).toBe("hourly_cap");
    expect(deliveryAllowed([now - 4_000_000, now - 4_100_000, now - 4_200_000], now, 3, 60_000)).toBe("ok");
  });
});

function memStore(init: Record<string, unknown> = {}): Store {
  const m = new Map<string, unknown>(Object.entries(init));
  return { getJSON: async <T>(k: string) => (m.get(k) as T) ?? null, putJSON: async (k, v) => void m.set(k, JSON.parse(JSON.stringify(v))), getText: async () => null, putText: async () => {}, list: async () => [], appendLine: async () => {} };
}
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const b58 = (buf: Buffer) => {
  let n = BigInt("0x" + buf.toString("hex")), out = "";
  while (n > 0n) { out = B58[Number(n % 58n)] + out; n /= 58n; }
  for (const b of buf) { if (b === 0) out = "1" + out; else break; }
  return out;
};
type Kp = { wallet: string; key: KeyObject };
const newKp = (): Kp => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return { wallet: b58(publicKey.export({ format: "der", type: "spki" }).subarray(-32)), key: privateKey };
};
const signer = (kp: Kp) => kp.key;

describe("webhook registration", () => {
  const kp = newKp();
  const wallet = kp.wallet;
  const id = "5obP6KDWMqVtvTHBYYfgagfHb32HreHa8Ni5KetYRGPyMQSh4NedeafgqAp59HiQeEHPXNpDW8reiBkoWrhRUNW8";
  const now = 1_800_000_000_000;
  const sub = { id, payer: wallet, coin: "fight-2", endsAt: now + 1e9 };
  const body = (over: Record<string, unknown> = {}, url = DISCORD, ts = now) => ({ subscription: id, wallet, action: "set", webhookUrl: url, ts, signature: sign(null, Buffer.from(webhookMessage(id, "set", url, ts)), signer(kp)).toString("base64"), ...over });

  it("verifies a wallet signature and rejects a forged one", () => {
    const m = "hello";
    const sig = sign(null, Buffer.from(m), signer(kp)).toString("base64");
    expect(verifyWalletSignature(wallet, m, sig)).toBe(true);
    expect(verifyWalletSignature(wallet, "other", sig)).toBe(false);
    expect(verifyWalletSignature(newKp().wallet, m, sig)).toBe(false);
  });
  it("stores a webhook for the payer (test delivery skipped) and never returns the token", async () => {
    const store = memStore({ "watch/subscriptions.json": [sub] });
    const r = await registerWebhook({ store, body: body(), ip: "t1", now, verifyDelivery: false });
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.json)).not.toContain(TOKEN);
    expect(Object.keys((await store.getJSON<object>("watch/webhooks.json"))!)).toEqual([id]);
  });
  it("refuses a signature from another wallet, a stale ts, a bad URL, and an unknown subscription", async () => {
    const store = memStore({ "watch/subscriptions.json": [sub] });
    const other = newKp();
    const forged = body({ signature: sign(null, Buffer.from(webhookMessage(id, "set", DISCORD, now)), signer(other)).toString("base64") });
    expect((await registerWebhook({ store, body: forged, ip: "t2", now, verifyDelivery: false })).status).toBe(401);
    expect((await registerWebhook({ store, body: body({}, DISCORD, now - 3600_000), ip: "t2", now, verifyDelivery: false })).status).toBe(400);
    expect((await registerWebhook({ store, body: body({}, "https://169.254.169.254/x"), ip: "t2", now, verifyDelivery: false })).status).toBe(400);
    const ghost = memStore({ "watch/subscriptions.json": [] });
    expect((await registerWebhook({ store: ghost, body: body(), ip: "t2", now, verifyDelivery: false })).status).toBe(403);
    const ended = memStore({ "watch/subscriptions.json": [{ ...sub, endsAt: now - 1 }] });
    expect((await registerWebhook({ store: ended, body: body(), ip: "t2", now, verifyDelivery: false })).status).toBe(403);
    expect(await store.getJSON("watch/webhooks.json")).toBeNull();
  });
  it("rate-limits registration per IP", async () => {
    const store = memStore({ "watch/subscriptions.json": [sub] });
    let last = 0;
    for (let i = 0; i < 14; i++) last = (await registerWebhook({ store, body: { subscription: "x" }, ip: "flood", now })).status;
    expect(last).toBe(429);
  });
});
