// End-to-end proof of Fire Watch alert delivery, with no real user data and no change to the live board.
//   npx tsx scripts/alert-e2e.ts              run the test in a temporary store (a copy of the stored board only)
//   npx tsx scripts/alert-e2e.ts --publish-proof   merge the saved, labelled demo record into the configured store
//                                                   (STORE=gcs ...): shows on /watch as "end-to-end test, local receiver"
// The run: a test subscription (a throwaway wallet) registers a webhook through the same code as POST
// /api/v1/watch/webhook (ed25519-signed, SSRF-checked, test message sent), then a class rise on a real stored
// market is simulated in the temporary store, the worker's alert code runs, and the Discord-format payload
// arrives at a local HTTP receiver (127.0.0.1, port chosen at runtime, ALERT_WEBHOOK_ALLOW_LOCAL=1 only here).
import { createServer } from "node:http";
import { createPrivateKey, sign } from "node:crypto";
import { mkdirSync, copyFileSync, writeFileSync, readFileSync, mkdtempSync, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Keypair } from "@solana/web3.js";

const DEMO = "end-to-end test, local receiver";
const PROOF = path.resolve(__dirname, "..", "docs", "alert-e2e-proof.json");
const PKCS8 = Buffer.from("302e020100300506032b657004220420", "hex");

async function publishProof() {
  const { getStore } = await import("../src/lib/store");
  const { addAlerts, addDeliveries, ALERTS_KEY, DELIVERIES_KEY, emptyDeliveries } = await import("../src/lib/alerts");
  const proof = JSON.parse(readFileSync(PROOF, "utf8")) as { alerts: never[]; deliveries: never[] };
  const store = getStore();
  const a = (await store.getJSON<never>(ALERTS_KEY)) ?? { total: 0, items: [] };
  const d = (await store.getJSON<never>(DELIVERIES_KEY)) ?? emptyDeliveries();
  const hasDemo = (f: { items: { demo?: string }[] }) => f.items.some((x) => x.demo === DEMO);
  if (hasDemo(a as never) || hasDemo(d as never)) return console.log("the demo record is already in the store, nothing to do");
  await store.putJSON(ALERTS_KEY, addAlerts(a, proof.alerts));
  await store.putJSON(DELIVERIES_KEY, addDeliveries(d, proof.deliveries));
  console.log(`published ${proof.alerts.length} demo alert and ${proof.deliveries.length} demo deliveries, labelled "${DEMO}"`);
}

async function main() {
  if (process.argv.includes("--publish-proof")) {
    await import("../worker/env");
    return publishProof();
  }
  const root = mkdtempSync(path.join(os.tmpdir(), "tinderbox-alert-e2e-"));
  const src = path.resolve(__dirname, "..", "data", "store", "board", "latest.json");
  mkdirSync(path.join(root, "data", "store", "board"), { recursive: true });
  copyFileSync(src, path.join(root, "data", "store", "board", "latest.json"));
  process.env.TINDERBOX_ROOT = root;
  process.env.STORE = "local";
  process.env.ALERT_WEBHOOK_ALLOW_LOCAL = "1";
  delete process.env.VERCEL;
  delete process.env.TELEGRAM_BOT_TOKEN;
  process.env.ALERT_WEBHOOK_COOLDOWN_MS = "0";
  process.env.NEXT_PUBLIC_SITE_URL = "https://tinderbox-six.vercel.app";

  // local receiver that prints what a Discord webhook would receive
  const received: { path: string; body: unknown; at: number }[] = [];
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      received.push({ path: req.url ?? "", body: JSON.parse(raw || "{}"), at: Date.now() });
      res.writeHead(204).end();
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  const hookUrl = `http://127.0.0.1:${port}/discord/e2e-test-hook`;

  const { getStore } = await import("../src/lib/store");
  const { registerWebhook, webhookMessage } = await import("../src/lib/webhook");
  const { runAlerts } = await import("../worker/watch");
  const { CLASS_INDEX } = await import("../src/lib/model/params");
  type Board = import("../src/lib/types").Board;
  const store = getStore();
  const board = (await store.getJSON<Board>("board/latest.json"))!;
  const slat = board.slats.find((s) => CLASS_INDEX[s.worst.cls] > 0)!;

  // 1. a test subscription from a throwaway wallet
  const kp = Keypair.generate();
  const subId = "E2E" + "1".repeat(60) + "test";
  const now = Date.now();
  await store.putJSON("watch/subscriptions.json", [{ id: subId, payer: kp.publicKey.toBase58(), coin: slat.coin, code: "none", amountUsdc: 1, cluster: "devnet", startsAt: now - 60_000, endsAt: now + 30 * 86_400_000, slot: 0, memo: `tbx:watch:${slat.coin}:none`, telegramLinked: false }]);

  // 2. register the webhook through the route's own code path (signed by the payer wallet)
  const key = createPrivateKey({ key: Buffer.concat([PKCS8, Buffer.from(kp.secretKey.slice(0, 32))]), format: "der", type: "pkcs8" });
  const msg = webhookMessage(subId, "set", hookUrl, now);
  const reg = await registerWebhook({ store, ip: "127.0.0.1", now, body: { subscription: subId, wallet: kp.publicKey.toBase58(), action: "set", webhookUrl: hookUrl, ts: now, signature: sign(null, Buffer.from(msg), key).toString("base64") } });
  console.log("registration:", reg.status, JSON.stringify(reg.json));
  const bad = await registerWebhook({ store, ip: "127.0.0.2", now, body: { subscription: subId, wallet: kp.publicKey.toBase58(), action: "set", webhookUrl: "https://169.254.169.254/api/webhooks/1/x", ts: now, signature: "x" } });
  console.log("SSRF attempt refused:", bad.status, JSON.stringify(bad.json));

  // 3. simulate a class rise on the real stored market (temporary store only): it was Low, the new class has held 11 minutes
  const low = "low" as const;
  await store.putJSON("watch/alert-state.json", { [slat.coin]: { cls: low, pending: { cls: slat.worst.cls, since: now - 11 * 60_000 } } });
  const subs = (await store.getJSON<import("../src/lib/watch").Subscription[]>("watch/subscriptions.json"))!;
  const out = await runAlerts({ store, links: { byCode: {}, lines: {}, offset: 0 }, subs, board, now, telegram: false, demo: DEMO });

  // 4. show what arrived
  const alertPosts = received.filter((r) => (r.body as { embeds?: unknown }).embeds && (r.body as { content?: string }).content !== "Fire Watch connected");
  console.log("\nreceiver got", received.length, "POSTs (1 connection test + the alert)");
  console.log("alert payload at the receiver:\n" + JSON.stringify(alertPosts[0]?.body, null, 2));
  const alerts = await store.getJSON<{ total: number; items: unknown[] }>("watch/alerts.json");
  const deliveries = await store.getJSON<{ counts: unknown; items: unknown[] }>("watch/deliveries.json");
  console.log("\nwatch/deliveries.json:\n" + JSON.stringify(deliveries, null, 2));
  console.log("\nwatch/alerts.json:\n" + JSON.stringify(alerts, null, 2));
  const stored = JSON.stringify(await store.getText("watch/deliveries.json")) + JSON.stringify(await store.getText("watch/alerts.json"));
  console.log("\nsecrets in the public logs:", stored.includes("e2e-test-hook") || stored.includes("127.0.0.1") ? "FOUND (bad)" : "none");
  if (!existsSync(path.dirname(PROOF))) mkdirSync(path.dirname(PROOF), { recursive: true });
  writeFileSync(PROOF, JSON.stringify({ label: DEMO, at: new Date(now).toISOString(), note: "Written by scripts/alert-e2e.ts. A local receiver stood in for Discord. No real user, wallet or webhook is involved.", receiverPayload: alertPosts[0]?.body ?? null, alerts: out.alerts, deliveries: out.deliveries }, null, 2));
  console.log("\nproof saved to docs/alert-e2e-proof.json");
  server.close();
  if (!(reg.status === 200 && out.deliveries.some((d) => d.ok) && alertPosts.length === 1)) {
    console.error("E2E FAILED");
    process.exit(1);
  }
  console.log("E2E OK");
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
