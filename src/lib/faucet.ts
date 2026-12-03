// Devnet test-USDC faucet. Mints Tinderbox's test mint (no value, devnet only) to a visitor's wallet so a judge can run the paid
// Fire Watch Blink end to end with their own wallet. Two doors, one rule set:
//   - the Blink (/api/actions/faucet): returns a transaction the visitor's wallet signs and sends (the faucet key partial-signs
//     the mint, and pays the fee and the token-account rent, so a wallet with no devnet SOL can still claim);
//   - the page (/faucet -> POST /api/faucet): the server sends the same mint for a visitor with no Blink-capable wallet.
// Server-only. The faucet key (FAUCET_SECRET_KEY, a JSON byte array) is the mint authority of the test mint and holds only devnet SOL.
// Refuses anything that is not devnet. Limits: per wallet, per IP, per day, and a balance cap read from the chain.
import { createHash } from "node:crypto";
import { ComputeBudgetProgram, Connection, Keypair, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createMintToCheckedInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { getStore } from "./store";
import { createLimiter } from "./ratelimit";
import { TEST_USDC_DEVNET, cluster, memoIx, rpcFor, usdcMint } from "./solana-actions";

export const FAUCET = {
  /** test-USDC per claim (the Fire Watch price is 1, so this buys ten watches) */
  amountUsdc: 10,
  /** a wallet already holding this much is told to spend it first */
  capUsdc: 30,
  /** devnet SOL sent with a claim when the wallet is nearly empty, so it can pay the Fire Watch fee */
  topUpLamports: 5_000_000,
  topUpBelowLamports: 2_000_000,
  perWalletPerDay: 3,
  perIpPerDay: 10,
  perDay: 400,
} as const;

export const FAUCET_MEMO = "tbx:faucet:devnet-test-usdc";

export class FaucetError extends Error {
  constructor(readonly status: 400 | 404 | 422 | 429 | 502 | 503, message: string) {
    super(message);
  }
}

export function faucetKey(): Keypair | null {
  const raw = process.env.FAUCET_SECRET_KEY;
  if (!raw) return null;
  try {
    return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw)));
  } catch {
    return null;
  }
}

/** The faucet only exists on devnet and only for the test mint: anything else is a configuration error and nothing is signed. */
function assertDevnetTestMint() {
  if (cluster() !== "devnet") throw new FaucetError(503, "The faucet is devnet only and this deployment is not on devnet.");
  if (usdcMint().toBase58() !== TEST_USDC_DEVNET) throw new FaucetError(503, "The faucet mints Tinderbox's test token only, and this deployment is configured for a different mint.");
}

export function parseWallet(raw: unknown): PublicKey {
  try {
    const pk = new PublicKey(String(raw));
    if (!PublicKey.isOnCurve(pk.toBytes())) throw new Error("off curve");
    return pk;
  } catch {
    throw new FaucetError(400, "That is not a Solana wallet address (base58, 32 bytes).");
  }
}

const memWallet = createLimiter({ limit: FAUCET.perWalletPerDay, windowMs: 86_400_000 });
const memIp = createLimiter({ limit: FAUCET.perIpPerDay, windowMs: 86_400_000 });

type Ledger = { day: string; total: number; wallets: Record<string, number>; ips: Record<string, number> };
const LEDGER_KEY = "faucet/ledger.json";
const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10);
const tag = (s: string) => createHash("sha256").update(`tbx-faucet:${s}`).digest("hex").slice(0, 16);

export type Claim = { amountUsdc: number; sol: boolean; wallet: string; ata: string };

/**
 * Throws FaucetError (with the reason) unless this wallet and IP may claim now. Counts the claim.
 * Counters live in the store (shared by every server instance, best effort: a read-modify-write, not a transaction) and in memory (per instance).
 * The balance cap is read from the chain, so it holds even when the counters cannot be reached.
 */
export async function admit(wallet: PublicKey, ip: string, conn: Connection, now = Date.now()): Promise<Claim & { ata: string; topUp: boolean }> {
  assertDevnetTestMint();
  const mint = new PublicKey(TEST_USDC_DEVNET);
  const ata = getAssociatedTokenAddressSync(mint, wallet);
  const bal = await conn.getTokenAccountBalance(ata).catch(() => null);
  const have = bal ? Number(bal.value.amount) / 1e6 : 0;
  if (have >= FAUCET.capUsdc) throw new FaucetError(429, `This wallet already holds ${have} test-USDC (the faucet tops up wallets under ${FAUCET.capUsdc}). Spend it on a Fire Watch first.`);
  const w = tag(wallet.toBase58()), i = tag(ip);
  if (!memWallet(w, now).ok) throw new FaucetError(429, `This wallet has claimed ${FAUCET.perWalletPerDay} times today. Try again tomorrow (UTC).`);
  if (!memIp(i, now).ok) throw new FaucetError(429, `This network address has made ${FAUCET.perIpPerDay} claims today. Try again tomorrow (UTC).`);
  try {
    const store = getStore();
    let led = await store.getJSON<Ledger>(LEDGER_KEY);
    if (!led || led.day !== dayOf(now)) led = { day: dayOf(now), total: 0, wallets: {}, ips: {} };
    if ((led.wallets[w] ?? 0) >= FAUCET.perWalletPerDay) throw new FaucetError(429, `This wallet has claimed ${FAUCET.perWalletPerDay} times today. Try again tomorrow (UTC).`);
    if ((led.ips[i] ?? 0) >= FAUCET.perIpPerDay) throw new FaucetError(429, `This network address has made ${FAUCET.perIpPerDay} claims today. Try again tomorrow (UTC).`);
    if (led.total >= FAUCET.perDay) throw new FaucetError(429, "The faucet has reached its daily limit for everyone. Try again tomorrow (UTC).");
    led.total++;
    led.wallets[w] = (led.wallets[w] ?? 0) + 1;
    led.ips[i] = (led.ips[i] ?? 0) + 1;
    await store.putJSON(LEDGER_KEY, led);
  } catch (e) {
    if (e instanceof FaucetError) throw e;
    /* the shared counters are unreachable: the in-memory counters and the balance cap still apply */
  }
  const lamports = await conn.getBalance(wallet).catch(() => 0);
  return { amountUsdc: FAUCET.amountUsdc, sol: lamports < FAUCET.topUpBelowLamports, topUp: lamports < FAUCET.topUpBelowLamports, wallet: wallet.toBase58(), ata: ata.toBase58() };
}

/**
 * The claim transaction, fee payer and mint authority = the faucet. With `forWallet` the wallet's own memo is added (it makes the wallet a signer,
 * which is what lets the wallet sign and show the transaction); the server-sent version leaves it out. Returns the partially signed transaction.
 */
export async function buildFaucetTx(wallet: PublicKey, conn: Connection, opts: { topUp: boolean; forWallet: boolean }) {
  assertDevnetTestMint();
  const faucet = faucetKey();
  if (!faucet) throw new FaucetError(503, "The faucet is not configured on this deployment.");
  const mint = new PublicKey(TEST_USDC_DEVNET);
  const ata = getAssociatedTokenAddressSync(mint, wallet);
  const tx = new Transaction();
  tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 60_000 }));
  if (opts.topUp) tx.add(SystemProgram.transfer({ fromPubkey: faucet.publicKey, toPubkey: wallet, lamports: FAUCET.topUpLamports }));
  tx.add(createAssociatedTokenAccountIdempotentInstruction(faucet.publicKey, ata, wallet, mint));
  tx.add(createMintToCheckedInstruction(mint, ata, faucet.publicKey, BigInt(FAUCET.amountUsdc) * 1_000_000n, 6));
  if (opts.forWallet) tx.add(memoIx(FAUCET_MEMO, wallet));
  tx.feePayer = faucet.publicKey;
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;
  tx.partialSign(faucet);
  return { tx, lastValidBlockHeight, faucet: faucet.publicKey.toBase58() };
}

export const devnetConn = () => new Connection(rpcFor("devnet"), "confirmed");

/** Page door: the server sends the claim itself. */
export async function sendClaim(wallet: PublicKey, ip: string) {
  const conn = devnetConn();
  const claim = await admit(wallet, ip, conn);
  const { tx, lastValidBlockHeight } = await buildFaucetTx(wallet, conn, { topUp: claim.topUp, forWallet: false });
  let signature: string;
  try {
    signature = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: false });
    const r = await conn.confirmTransaction({ signature, blockhash: tx.recentBlockhash!, lastValidBlockHeight }, "confirmed");
    if (r.value.err) throw new Error(JSON.stringify(r.value.err));
  } catch (e) {
    throw new FaucetError(502, `Devnet did not accept the claim: ${(e as Error).message.slice(0, 160)}. Try again in a minute.`);
  }
  return { signature, ...claim };
}
