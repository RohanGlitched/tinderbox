// "Check my liquidation": the position-aware Blink. Pure helpers (tested) plus the transaction builder.
// Reads are mainnet (Jupiter Perpetuals, read-only, via positionsFor); the only thing a wallet ever signs is a DEVNET memo.
import { Connection, PublicKey, Transaction, ComputeBudgetProgram } from "@solana/web3.js";
import { memoIx, rpcFor } from "./solana-actions";
import { money, pctTxt, price, type PositionRow, type PositionResponse } from "./position";

export const MEMO_PREFIX = "watch my liquidation:";

/** Plain number for the memo: up to 6 significant digits, no currency sign or separators. */
export const plainPrice = (x: number) => String(Number(x.toPrecision(6)));

export const memoText = (row: Pick<PositionRow, "market" | "side" | "liquidationPrice">) => `${MEMO_PREFIX} ${row.market} ${row.side} liq ${plainPrice(row.liquidationPrice)}`;

/** The position closest to liquidation (smallest distance), skipping ones already past it unless that is all there is. */
export function pickPosition(positions: PositionRow[]): PositionRow | null {
  if (!positions.length) return null;
  const live = positions.filter((p) => !p.pastLiquidation && p.move != null);
  if (live.length) return [...live].sort((a, b) => (a.move as number) - (b.move as number))[0];
  return positions[0];
}

/** "Your SOL long at 4.78× liquidates at $60.23, 12.4% below the oracle price ($68.80). About $4.2M of spot selling reaches it." */
export function describe(row: PositionRow, total = 1): string {
  const act = row.direction === "down" ? "selling" : "buying";
  let s = `Your ${row.market} ${row.side} at ${row.leverage.toFixed(2)}× liquidates at ${price(row.liquidationPrice)}`;
  if (row.pastLiquidation) s += `; the oracle price (${price(row.markPrice ?? 0)}) is already past it, so the keeper should close it shortly.`;
  else if (row.move != null && row.markPrice) s += `, ${pctTxt(row.move)} ${row.side === "long" ? "below" : "above"} the oracle price (${price(row.markPrice)}).`;
  else s += ".";
  const tb = row.tinderbox;
  if (!row.pastLiquidation) {
    if (!tb.rated) s += ` ${tb.reason}.`;
    else if (tb.spotToReach.basis === "measured") s += ` Measured: about ${money(tb.spotToReach.usd ?? 0)} of spot ${act} moves the price that far.`;
    else if (tb.spotToReach.basis === "extrapolated") s += ` Measured: more than ${money(tb.spotToReach.measuredUsd)} of spot ${act} (the books we can see). Modelled beyond that: about ${money(tb.spotToReach.usd ?? 0)}.`;
    else s += ` Measured: more than ${money(tb.spotToReach.measuredUsd)} of spot ${act}; the rest is beyond the modelled curve.`;
  }
  if (total > 1) s += ` (+${total - 1} more open position${total === 2 ? "" : "s"}; showing the closest to liquidation.)`;
  return s;
}

export function dialTo(actionUrl: string) {
  return `https://dial.to/?action=${encodeURIComponent(`solana-action:${actionUrl}`)}&cluster=devnet`;
}

const cache = new Map<string, { at: number; value: PositionResponse }>();
/** short in-memory cache so a double-click or a retry does not read the program accounts twice */
export function cached(wallet: string, now = Date.now()) {
  const e = cache.get(wallet);
  return e && now - e.at < 20_000 ? e.value : null;
}
export function remember(wallet: string, value: PositionResponse, now = Date.now()) {
  if (cache.size > 200) cache.clear();
  cache.set(wallet, { at: now, value });
}

/** A devnet transaction with one instruction, a memo signed by the wallet. It moves nothing. */
export async function buildMemoTx(account: PublicKey, text: string) {
  const conn = new Connection(rpcFor("devnet"), "confirmed");
  const tx = new Transaction();
  tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 100_000 }));
  tx.add(memoIx(text, account));
  tx.feePayer = account;
  tx.recentBlockhash = (await conn.getLatestBlockhash("confirmed")).blockhash;
  return tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64");
}

type ParsedTx = { meta: { err: unknown } | null; transaction: { message: { accountKeys: { pubkey: { toString(): string } }[]; instructions: { program?: string; parsed?: unknown }[] } } };
/** Did this signature land on devnet as a successful "watch my liquidation" memo from this account? Waits a few seconds for it. */
export async function memoLanded(signature: string, account: string, tries = 6): Promise<{ ok: boolean; memo: string | null }> {
  const conn = new Connection(rpcFor("devnet"), "confirmed");
  for (let i = 0; i < tries; i++) {
    const tx = (await conn.getParsedTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }).catch(() => null)) as unknown as ParsedTx | null;
    if (tx) {
      const memo = tx.transaction.message.instructions.find((i) => i.program === "spl-memo" && typeof i.parsed === "string")?.parsed as string | undefined;
      const ok = !tx.meta?.err && String(tx.transaction.message.accountKeys[0]?.pubkey) === account && Boolean(memo?.startsWith(MEMO_PREFIX));
      return { ok, memo: memo ?? null };
    }
    await new Promise((r) => setTimeout(r, 1200));
  }
  return { ok: false, memo: null };
}
