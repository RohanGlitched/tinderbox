// Solana Actions helpers for the Fire Watch Blink. The cluster comes from env (devnet now);
// switching to mainnet is a config change, not a code change.
import { Connection, PublicKey, Transaction, TransactionInstruction, ComputeBudgetProgram } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createTransferCheckedInstruction, getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";

export const MEMO_PROGRAM = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");

export function cluster(): "devnet" | "mainnet-beta" {
  return process.env.SOLANA_CLUSTER === "mainnet-beta" ? "mainnet-beta" : "devnet";
}
/** Explorer link for a transaction on the configured cluster. */
export function explorerTx(sig: string, c = cluster()) {
  return `https://explorer.solana.com/tx/${sig}${c === "mainnet-beta" ? "" : "?cluster=devnet"}`;
}
/** First 32 characters of the cluster's genesis hash: checked before anything is signed. */
export function genesisPrefix(c = cluster()) {
  return c === "mainnet-beta" ? "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp" : "EtWTRABZaYq6iMfeYKouRu166VU2xqa1";
}
export function rpcFor(c = cluster()) {
  return c === "mainnet-beta" ? process.env.SOLANA_RPC_MAINNET || "https://api.mainnet-beta.solana.com" : process.env.SOLANA_RPC_DEVNET || "https://api.devnet.solana.com";
}
export function blockchainId(c = cluster()) {
  return c === "mainnet-beta" ? "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp" : "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1";
}
/** Tinderbox's devnet test-USDC: 6 decimals, no value, minted by the /faucet so anyone can try the paid Fire Watch Blink. Circle's devnet USDC needs a human faucet, so it cannot be used for a judge-run flow. */
export const TEST_USDC_DEVNET = "7njmtyKbJoyEmVwkkco5io7TfxFtPamWEBAk6u9uPUj9";
export function usdcMint(c = cluster()) {
  return new PublicKey(c === "mainnet-beta" ? "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" : process.env.USDC_MINT_DEVNET || TEST_USDC_DEVNET);
}

export const ACTION_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Action-Version, X-Blockchain-Ids",
  "Access-Control-Expose-Headers": "X-Action-Version, X-Blockchain-Ids",
  "X-Action-Version": "2.4",
};

export function memoIx(text: string, signer: PublicKey) {
  return new TransactionInstruction({ programId: MEMO_PROGRAM, keys: [{ pubkey: signer, isSigner: true, isWritable: false }], data: Buffer.from(text, "utf8") });
}

/** 1 USDC (or WATCH_PRICE_USDC) from the payer to the treasury, plus a memo that names the market. */
export async function buildWatchTx(payer: PublicKey, coin: string, code: string) {
  const treasuryStr = process.env.TREASURY_WALLET;
  if (!treasuryStr) throw new Error("TREASURY_WALLET is not set");
  const treasury = new PublicKey(treasuryStr);
  const mint = usdcMint();
  const price = Number(process.env.WATCH_PRICE_USDC || 1);
  const amount = BigInt(Math.round(price * 1e6));
  const conn = new Connection(rpcFor(), "confirmed");
  const fromAta = getAssociatedTokenAddressSync(mint, payer);
  const toAta = getAssociatedTokenAddressSync(mint, treasury);
  const bal = await conn.getTokenAccountBalance(fromAta).catch(() => null);
  if (!bal || BigInt(bal.value.amount) < amount) {
    throw new Error(`This wallet needs ${price} USDC on Solana ${cluster()} to start a watch.`);
  }
  const tx = new Transaction();
  tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 80_000 }));
  tx.add(createAssociatedTokenAccountIdempotentInstruction(payer, toAta, treasury, mint));
  tx.add(createTransferCheckedInstruction(fromAta, mint, toAta, payer, amount, 6, [], TOKEN_PROGRAM_ID));
  tx.add(memoIx(`tbx:watch:${coin}:${code || "none"}`, payer));
  tx.feePayer = payer;
  const { blockhash } = await conn.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;
  return tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64");
}
