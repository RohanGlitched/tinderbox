// Fire Watch: stored subscriptions and their lookup. Written by worker/watch.ts from finalized USDC
// payments to the treasury; read by /api/v1/watch. Types are stable: pages may import them.
import { getStore } from "./store";

export type Subscription = {
  /** the payment's transaction signature */
  id: string;
  payer: string;
  coin: string;
  /** Telegram link code from the memo, or "none" */
  code: string;
  amountUsdc: number;
  cluster: "devnet" | "mainnet-beta";
  /** block time of the finalized payment, ms */
  startsAt: number;
  /** startsAt + 30 days, ms */
  endsAt: number;
  slot: number;
  memo: string;
  /** true once a Telegram chat is linked to the code */
  telegramLinked: boolean;
  /** the USDC mint that was paid (a devnet test mint is labelled as such in the status) */
  mint?: string;
};

export type WatchStatus = {
  at: number;
  cluster: "devnet" | "mainnet-beta";
  treasury: string | null;
  treasuryUsdcAccount: string | null;
  usdcMint: string;
  priceUsdc: number;
  /** finalized only: a payment counts after it is finalized */
  commitment: "finalized";
  lastCheckedAt: number | null;
  paymentsSeen: number;
  activeSubscriptions: number;
  telegram: { enabled: boolean; reason: string | null; botUsername: string | null };
  /** delivered-alert counts by channel and the latest attempt (no secrets) */
  deliveries?: { total: number; ok: number; failed: number; discord: number; slack: number; telegram: number; last: { at: number; coin: string; symbol: string; channel: string; ok: boolean; status: number | string; demo: string | null } | null };
  webhooks?: { kinds: string[]; registered: number };
  /** finalized, verified payments on file (all mints), and the latest one: signature (look it up on the explorer), market, amount, mint, whether the mint is the configured USDC or a test mint */
  paymentsVerified?: number;
  lastVerified?: { signature: string; coin: string; amountUsdc: number; mint: string | null; testMint: boolean; at: number; cluster: "devnet" | "mainnet-beta" } | null;
};

export const WATCH_DAYS = 30;

export async function getSubscriptions(): Promise<Subscription[]> {
  return (await getStore().getJSON<Subscription[]>("watch/subscriptions.json")) ?? [];
}

/** Subscriptions for one payer wallet (the only way to look them up: the list is never published). */
export async function subscriptionsFor(wallet: string) {
  const now = Date.now();
  return (await getSubscriptions()).filter((s) => s.payer === wallet).map((s) => ({ ...s, active: s.endsAt > now }));
}

export async function getWatchStatus() {
  return getStore().getJSON<WatchStatus>("watch/status.json");
}
