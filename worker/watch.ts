// Fire Watch worker: (1) the payment checker, (2) the Telegram link bot, (3) the alerts.
//  1. getSignaturesForAddress on the treasury's USDC token account, FINALIZED only. A payment counts when
//     the transaction succeeded, moved at least the price in USDC into the treasury account, and carries a
//     memo `tbx:watch:{coin}:{code}`. The watch lasts 30 days from the block time.
//  2. With TELEGRAM_BOT_TOKEN set, the bot answers /start (link code) and /line (a spark line). Without
//     the token this part is disabled cleanly and says so in watch/status.json.
//  3. Alerts when a watched market's class rises (held for 10 minutes), or Spark@Q falls under the line,
//     delivered to Telegram (with a token) and to each subscriber's own Discord or Slack webhook (src/lib/webhook.ts).
//     Rises go to watch/alerts.json (public log), every attempt to watch/deliveries.json (no secrets).
// Cluster comes from SOLANA_CLUSTER (devnet now). Reads only: nothing here signs.
import { log } from "./env";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";
import { getStore, type Store } from "../src/lib/store";
import { alertMessage, reviewAlerts, ALERT_CONFIRM_MS, ALERT_REARM_MS } from "../src/lib/alert-text";
import { ALERTS_KEY, DELIVERIES_KEY, addAlerts, addDeliveries, deliverySummary, emptyDeliveries, type Alert, type AlertsFile, type DeliveriesFile, type Delivery, type DeliveryChannel } from "../src/lib/alerts";
import { deliveryAllowed, getWebhooks, postWebhook, sha256, webhookBody } from "../src/lib/webhook";
import { cluster, usdcMint } from "../src/lib/solana-actions";
import { rpc } from "../src/lib/sources/solana";
import { CLASS_INDEX, CLASSES, type ClassId } from "../src/lib/model/params";
import { WATCH_DAYS, type Subscription, type WatchStatus } from "../src/lib/watch";
import type { Board } from "../src/lib/types";

const MEMO_RE = /^tbx:watch:([a-z0-9-]+):([A-Za-z0-9]{1,12}|none)$/;
type Cursor = { lastSig: string | null; seen: number; at: number };
type Links = { byCode: Record<string, { chat: number; at: number }>; lines: Record<string, Record<string, number>>; offset: number };
type Alerts = Record<string, { cls: ClassId; pending?: { cls: ClassId; since: number }; lineArmed?: Record<string, boolean>; lastAlert?: { cls: ClassId; at: number } }>;

const rpcCluster = () => (cluster() === "mainnet-beta" ? "mainnet" : "devnet") as "mainnet" | "devnet";

type Sig = { signature: string; slot: number; err: unknown; blockTime: number | null };
type Tx = {
  slot: number; blockTime: number | null; meta: { err: unknown; preTokenBalances?: TB[]; postTokenBalances?: TB[] } | null;
  transaction: { message: { accountKeys: { pubkey: string }[]; instructions: { program?: string; programId?: string; parsed?: unknown }[] } };
};
type TB = { accountIndex: number; mint: string; owner?: string; uiTokenAmount: { amount: string } };

export async function checkPayments(mintOverride?: PublicKey): Promise<{ added: number; seen: number }> {
  const store = getStore();
  const treasury = process.env.TREASURY_WALLET;
  if (!treasury) throw new Error("TREASURY_WALLET is not set");
  const mint = mintOverride ?? usdcMint();
  const cursorKey = mintOverride ? `watch/cursor-${mint.toBase58().slice(0, 8)}.json` : "watch/cursor.json";
  const ata = getAssociatedTokenAddressSync(mint, new PublicKey(treasury));
  const price = Number(process.env.WATCH_PRICE_USDC || 1);
  const need = BigInt(Math.round(price * 1e6));
  const cursor = (await store.getJSON<Cursor>(cursorKey)) ?? { lastSig: null, seen: 0, at: 0 };
  const subs = (await store.getJSON<Subscription[]>("watch/subscriptions.json")) ?? [];
  const links = (await store.getJSON<Links>("watch/telegram-links.json")) ?? { byCode: {}, lines: {}, offset: 0 };

  const sigs = await rpc<Sig[]>(rpcCluster(), "getSignaturesForAddress", [ata.toBase58(), { limit: 100, commitment: "finalized", ...(cursor.lastSig ? { until: cursor.lastSig } : {}) }]);
  let added = 0;
  for (const s of [...sigs].reverse()) {
    if (s.err || subs.some((x) => x.id === s.signature)) continue;
    const tx = await rpc<Tx | null>(rpcCluster(), "getTransaction", [s.signature, { commitment: "finalized", encoding: "jsonParsed", maxSupportedTransactionVersion: 0 }]);
    if (!tx || tx.meta?.err) continue;
    const bal = (list?: TB[]) => (list ?? []).filter((b) => b.mint === mint.toBase58() && b.owner === treasury).reduce((a, b) => a + BigInt(b.uiTokenAmount.amount), 0n);
    const delta = bal(tx.meta?.postTokenBalances) - bal(tx.meta?.preTokenBalances);
    if (delta < need) continue;
    const memoIxn = tx.transaction.message.instructions.find((i) => (i.program === "spl-memo" || i.programId === "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr") && typeof i.parsed === "string");
    const m = typeof memoIxn?.parsed === "string" ? memoIxn.parsed.match(MEMO_RE) : null;
    if (!m) continue;
    // the payer is the owner whose USDC balance fell
    const post = tx.meta?.postTokenBalances ?? [], pre = tx.meta?.preTokenBalances ?? [];
    const payer = pre.find((p) => {
      const q = post.find((x) => x.accountIndex === p.accountIndex);
      return p.mint === mint.toBase58() && p.owner !== treasury && q && BigInt(q.uiTokenAmount.amount) < BigInt(p.uiTokenAmount.amount);
    })?.owner ?? tx.transaction.message.accountKeys[0].pubkey;
    const startsAt = (tx.blockTime ?? s.blockTime ?? Math.floor(Date.now() / 1000)) * 1000;
    subs.push({
      id: s.signature, payer, coin: m[1], code: m[2], amountUsdc: Number(delta) / 1e6, cluster: cluster(),
      startsAt, endsAt: startsAt + WATCH_DAYS * 86_400_000, slot: tx.slot, mint: mint.toBase58(), memo: memoIxn!.parsed as string, telegramLinked: m[2] !== "none" && Boolean(links.byCode[m[2]]),
    });
    added++;
    log(`watch: new finalized payment ${s.signature.slice(0, 12)}… ${m[1]} from ${payer.slice(0, 6)}…`);
  }
  for (const s of subs) s.telegramLinked = s.code !== "none" && Boolean(links.byCode[s.code]);
  await store.putJSON("watch/subscriptions.json", subs);
  const newest = sigs[0]?.signature ?? cursor.lastSig;
  await store.putJSON(cursorKey, { lastSig: newest, seen: cursor.seen + sigs.length, at: Date.now() } satisfies Cursor);
  return { added, seen: cursor.seen + sigs.length };
}

// ---- Telegram ----
const tgToken = () => process.env.TELEGRAM_BOT_TOKEN || "";
async function tg<T>(method: string, body: Record<string, unknown>): Promise<T | null> {
  const r = await fetch(`https://api.telegram.org/bot${tgToken()}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error(`telegram ${method}: HTTP ${r.status}`);
  const j = (await r.json()) as { ok: boolean; result: T };
  return j.ok ? j.result : null;
}
const siteUrl = () => process.env.NEXT_PUBLIC_SITE_URL || "https://tinderbox-six.vercel.app";

async function telegramUpdates(links: Links, board: Board | null) {
  const updates = (await tg<{ update_id: number; message?: { chat: { id: number }; text?: string } }[]>("getUpdates", { offset: links.offset, timeout: 0, allowed_updates: ["message"] })) ?? [];
  for (const u of updates) {
    links.offset = u.update_id + 1;
    const text = u.message?.text?.trim() ?? "";
    const chat = u.message?.chat.id;
    if (!chat) continue;
    if (/^\/start/.test(text)) {
      let code = Object.entries(links.byCode).find(([, v]) => v.chat === chat)?.[0];
      if (!code) {
        code = Array.from({ length: 8 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 32)]).join("");
        links.byCode[code] = { chat, at: Date.now() };
      }
      await tg("sendMessage", { chat_id: chat, text: `Your Fire Watch link code is ${code}. Put it in the memo when you pay: ${siteUrl()}/watch\n\nSend /line WIF 50000 to be told when a market's spark falls below that many dollars.` });
    } else if (/^\/line\b/.test(text)) {
      const [, sym, amt] = text.split(/\s+/);
      const slat = board?.slats.find((s) => s.symbol.toLowerCase() === (sym ?? "").toLowerCase());
      const usd = Number(amt);
      if (!slat || !(usd > 0)) await tg("sendMessage", { chat_id: chat, text: "Usage: /line SYMBOL DOLLARS, for example /line WIF 50000" });
      else {
        links.lines[String(chat)] = { ...(links.lines[String(chat)] ?? {}), [slat.coin]: usd };
        await tg("sendMessage", { chat_id: chat, text: `Line set: you will be told when ${slat.symbol}'s Spark@Q falls below $${usd.toLocaleString("en-US")}.` });
      }
    } else await tg("sendMessage", { chat_id: chat, text: "Send /start for a link code, then pay on the Fire Watch page. /line SYMBOL DOLLARS sets a spark line." });
  }
}

const label = (c: ClassId) => CLASSES[CLASS_INDEX[c]].label;
const subTag = (id: string) => sha256(id).slice(0, 8);

export type AlertRun = { store: Store; links: Links; subs: Subscription[]; board: Board; now?: number; telegram?: boolean; demo?: string };

/**
 * Class rises (held 10 minutes) and spark lines, delivered on every channel a subscription has:
 * Telegram (only with a token and a linked chat), Discord or Slack (the subscriber's own webhook, rate-limited).
 * Each rise is written once to watch/alerts.json (public) and every attempt to watch/deliveries.json (no secrets).
 */
export async function runAlerts(run: AlertRun) {
  const { store, links, subs, board } = run;
  const now = run.now ?? Date.now();
  const state = (await store.getJSON<Alerts>("watch/alert-state.json")) ?? {};
  const hooks = await getWebhooks(store);
  const log0 = (await store.getJSON<DeliveriesFile>(DELIVERIES_KEY)) ?? emptyDeliveries();
  const sentTimes = new Map<string, number[]>();
  const times = (tag: string) => sentTimes.get(tag) ?? sentTimes.set(tag, []).get(tag)!;
  for (const d of log0.items) if (d.ok && d.channel !== "telegram") times(d.sub).push(d.at);
  const newAlerts: Alert[] = [];
  const newDeliveries: Delivery[] = [];
  const record = (slat: { coin: string; symbol: string }, kind: Delivery["kind"], channel: DeliveryChannel, sub: string, r: { ok: boolean; status: number | string; ms: number }) =>
    newDeliveries.push({ id: `${now}-${slat.coin}-${sub}-${channel}-${kind}`, at: Date.now(), coin: slat.coin, symbol: slat.symbol, kind, channel, ok: r.ok, status: r.status, ms: r.ms, sub, ...(run.demo ? { demo: run.demo } : {}) });
  const sendTg = async (chat: number, text: string) => {
    try {
      await tg("sendMessage", { chat_id: chat, text });
      return { ok: true, status: 200, ms: 0 };
    } catch (e) {
      log(`telegram send failed: ${(e as Error).message.replace(/bot[^/\s]+/, "bot…")}`);
      return { ok: false, status: "error", ms: 0 };
    }
  };
  const sendHook = async (sub: Subscription, slat: Board["slats"][number], kind: Delivery["kind"], title: string, text: string, fields: { name: string; value: string }[]) => {
    const rec = hooks[sub.id];
    if (!rec) return;
    const tag = subTag(sub.id);
    const gate = deliveryAllowed(times(tag), Date.now());
    if (gate !== "ok") {
      record(slat, kind, rec.kind, tag, { ok: false, status: gate, ms: 0 });
      log(`webhook: ${slat.symbol} ${rec.kind} skipped (${gate}) for sub ${tag}`);
      return;
    }
    const r = await postWebhook(rec, webhookBody(rec.kind, { symbol: slat.symbol, title, text, url: `${siteUrl()}/m/${slat.coin}`, fields, at: now, color: 0xc1442f }));
    record(slat, kind, rec.kind, tag, r);
    if (r.ok) times(tag).push(Date.now());
    log(`webhook: ${slat.symbol} ${rec.kind} sub ${tag} -> ${r.ok ? "delivered" : "failed"} (${r.status})`);
  };

  // v1.8: a model-version change re-baselines every coin silently (a class that moved because the model changed is not a rise), a Cannot-rate market never alerts,
  // a class must hold 30 minutes (on the smoothed, hysteresis-held class) and the same coin does not alert again for 6 hours unless the class is higher than the last alert
  const stateVersion = (state as Record<string, unknown>)["__version"] as string | undefined;
  const rebaseline = Boolean(stateVersion) && stateVersion !== board.version;
  (state as Record<string, unknown>)["__version"] = board.version;
  for (const slat of board.slats) {
    if (slat.cannotRate) continue;
    const st = (state[slat.coin] ??= { cls: slat.worst.cls });
    const cur = slat.worst.cls;
    if (rebaseline) { st.cls = cur; st.pending = undefined; }
    let rose = false;
    let prev = st.cls;
    if (cur === st.cls) st.pending = undefined;
    else if (!st.pending || st.pending.cls !== cur) st.pending = { cls: cur, since: now };
    else if (now - st.pending.since >= ALERT_CONFIRM_MS) {
      rose = CLASS_INDEX[cur] > CLASS_INDEX[st.cls];
      prev = st.cls;
      st.cls = cur;
      st.pending = undefined;
      if (rose && st.lastAlert && now - st.lastAlert.at < ALERT_REARM_MS && CLASS_INDEX[cur] <= CLASS_INDEX[st.lastAlert.cls]) {
        log(`alert: ${slat.symbol} rose ${prev} -> ${cur}, suppressed (already alerted ${st.lastAlert.cls} within 6 h)`);
        rose = false;
      }
      if (rose) { st.lastAlert = { cls: cur, at: now }; log(`alert: ${slat.symbol} rose ${prev} -> ${cur}`); }
    }
    const message = alertMessage({ symbol: slat.symbol, label: label(cur), k: slat.worst.k, spark: slat.worst.spark, q: slat.worst.q, moveQ: slat.worst.moveQ, side: slat.worst.side });
    if (rose) {
      newAlerts.push({ id: `${slat.coin}-${now}`, coin: slat.coin, symbol: slat.symbol, kind: "class_rise", from: prev, to: cur, fromLabel: label(prev), toLabel: label(cur), k: slat.worst.k, spark: slat.worst.spark, message, url: `${siteUrl()}/m/${slat.coin}`, at: now, modelVersion: board.version, review: { status: "ok", reason: "raised under model " + board.version + " with hysteresis", at: now }, ...(run.demo ? { demo: run.demo } : {}) });
    }
    const watchers = subs.filter((s) => s.coin === slat.coin && s.endsAt > now);
    for (const w of watchers) {
      const tag = subTag(w.id);
      const chat = w.code !== "none" && links.byCode[w.code] ? links.byCode[w.code].chat : null;
      const fields = [{ name: "Class", value: label(cur) }, { name: "k", value: slat.worst.k.toFixed(1) }, { name: "Spark@Q", value: `$${Math.round(slat.worst.spark).toLocaleString("en-US")}` }];
      if (rose) {
        if (chat !== null && run.telegram) record(slat, "class_rise", "telegram", tag, await sendTg(chat, `${message}\n${siteUrl()}/m/${slat.coin}`));
        await sendHook(w, slat, "class_rise", `${slat.symbol} fire danger rose to ${label(cur)}`, message, fields);
      }
      // spark lines: a Telegram chat's /line, or the line stored with the webhook
      const lines: { key: string; line: number; via: "telegram" | "hook" }[] = [];
      if (chat !== null && run.telegram && links.lines[String(chat)]?.[slat.coin]) lines.push({ key: String(chat), line: links.lines[String(chat)][slat.coin], via: "telegram" });
      if (hooks[w.id]?.line) lines.push({ key: `wh:${tag}`, line: hooks[w.id].line!, via: "hook" });
      for (const l of lines) {
        const armed = (st.lineArmed ??= {});
        if (slat.worst.spark < l.line && armed[l.key] !== false) {
          armed[l.key] = false;
          const text = `${slat.symbol}'s Spark@Q is $${Math.round(slat.worst.spark).toLocaleString("en-US")}, under your line of $${l.line.toLocaleString("en-US")}.`;
          if (l.via === "telegram") record(slat, "spark_line", "telegram", tag, await sendTg(chat!, `${text}\n${slat.sentence}\n${siteUrl()}/m/${slat.coin}`));
          else await sendHook(w, slat, "spark_line", `${slat.symbol} spark under your line`, `${text} ${slat.sentence}`, fields);
        } else if (slat.worst.spark > l.line * 1.25) armed[l.key] = true;
      }
    }
  }
  await store.putJSON("watch/alert-state.json", state);
  // mark logged alerts caused by a model change or by a market that is now Cannot rate (no purge: the record stays, with its reason)
  {
    const cur = (await store.getJSON<AlertsFile>(ALERTS_KEY)) ?? { total: 0, items: [] };
    const marked = reviewAlerts(cur, { cannotRate: new Set(board.slats.filter((x) => x.cannotRate).map((x) => x.coin)), now });
    if (marked) await store.putJSON(ALERTS_KEY, marked);
  }
  if (newAlerts.length) await store.putJSON(ALERTS_KEY, addAlerts((await store.getJSON<AlertsFile>(ALERTS_KEY)) ?? { total: 0, items: [] }, newAlerts));
  if (newDeliveries.length) await store.putJSON(DELIVERIES_KEY, addDeliveries(log0, newDeliveries));
  return { alerts: newAlerts, deliveries: newDeliveries };
}

let lastPay = 0;

export async function watchTick() {
  const store = getStore();
  const enabled = Boolean(tgToken());
  let seen = 0;
  const subs0 = (await store.getJSON<Subscription[]>("watch/subscriptions.json")) ?? [];
  // payments once a minute (the worker ticks every minute), RPC errors are logged and retried
  if (Date.now() - lastPay >= 55_000) {
    lastPay = Date.now();
    try {
      seen = (await checkPayments()).seen;
    } catch (e) {
      log(`watch: payment check failed: ${(e as Error).message}`);
    }
  }
  try {
    const links = (await store.getJSON<Links>("watch/telegram-links.json")) ?? { byCode: {}, lines: {}, offset: 0 };
    const board = await store.getJSON<Board>("board/latest.json");
    if (enabled) await telegramUpdates(links, board);
    const subs = (await store.getJSON<Subscription[]>("watch/subscriptions.json")) ?? subs0;
    if (board) await runAlerts({ store, links, subs, board, telegram: enabled });
    if (enabled) await store.putJSON("watch/telegram-links.json", links);
  } catch (e) {
    log(`watch: alerts/telegram failed: ${(e as Error).message.replace(/bot[^/\s]+/, "bot…")}`);
  }
  const treasury = process.env.TREASURY_WALLET ?? null;
  const subs = (await store.getJSON<Subscription[]>("watch/subscriptions.json")) ?? [];
  const cur = await store.getJSON<Cursor>("watch/cursor.json");
  const status: WatchStatus = {
    at: Date.now(), cluster: cluster(), treasury,
    treasuryUsdcAccount: treasury ? getAssociatedTokenAddressSync(usdcMint(), new PublicKey(treasury)).toBase58() : null,
    usdcMint: usdcMint().toBase58(), priceUsdc: Number(process.env.WATCH_PRICE_USDC || 1), commitment: "finalized",
    paymentsVerified: subs.length,
    lastVerified: subs.length ? (() => { const l = [...subs].sort((a, b) => b.startsAt - a.startsAt)[0]; return { signature: l.id, coin: l.coin, amountUsdc: l.amountUsdc, mint: l.mint ?? null, testMint: Boolean(l.mint) && l.mint !== usdcMint().toBase58(), at: l.startsAt, cluster: l.cluster }; })() : null,
    lastCheckedAt: cur?.at ?? null, paymentsSeen: cur?.seen ?? seen, activeSubscriptions: subs.filter((s) => s.endsAt > Date.now()).length,
    deliveries: deliverySummary((await store.getJSON<DeliveriesFile>(DELIVERIES_KEY)) ?? emptyDeliveries()),
    webhooks: { kinds: ["discord", "slack"], registered: Object.keys(await getWebhooks(store)).length },
    telegram: enabled ? { enabled: true, reason: null, botUsername: process.env.TELEGRAM_BOT_USERNAME ?? null } : { enabled: false, reason: "TELEGRAM_BOT_TOKEN is not set, so no bot is running and no alerts are sent", botUsername: null },
  };
  await store.putJSON("watch/status.json", status);
}

if (require.main === module) {
  watchTick().then(() => log("watch tick done")).catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
