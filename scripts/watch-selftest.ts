// End-to-end check of the Fire Watch payment path on DEVNET with a throwaway test mint (the Circle devnet
// USDC faucet needs a human): create a 6-decimals mint, pay the treasury through the same transaction the
// Blink builds, wait for finalization, and run the payment checker against a scratch local store.
// Usage: npx tsx scripts/watch-selftest.ts
import "../worker/env";
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Keypair, Transaction } from "@solana/web3.js";
import { createMint, getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import { devnetConnection, loadOrCreate } from "../worker/commit";

async function main() {
  if (process.env.SOLANA_CLUSTER && process.env.SOLANA_CLUSTER !== "devnet") throw new Error("devnet only");
  const conn = await devnetConnection();
  const lookout = loadOrCreate("lookout-devnet");
  const mint = await createMint(conn, lookout, lookout.publicKey, null, 6);
  process.env.USDC_MINT_DEVNET = mint.toBase58();
  process.env.TINDERBOX_ROOT = mkdtempSync(path.join(os.tmpdir(), "tb-watch-"));
  process.env.STORE = "local";
  const payer = Keypair.generate();
  const ata = await getOrCreateAssociatedTokenAccount(conn, lookout, mint, payer.publicKey);
  await mintTo(conn, lookout, mint, ata.address, lookout, 5_000_000);
  // fund the payer's fee from the lookout (devnet)
  const { SystemProgram, sendAndConfirmTransaction } = await import("@solana/web3.js");
  await sendAndConfirmTransaction(conn, new Transaction().add(SystemProgram.transfer({ fromPubkey: lookout.publicKey, toPubkey: payer.publicKey, lamports: 5_000_000 })), [lookout]);
  const { buildWatchTx } = await import("../src/lib/solana-actions");
  const b64 = await buildWatchTx(payer.publicKey, "dogwifcoin", "TEST1234");
  const tx = Transaction.from(Buffer.from(b64, "base64"));
  tx.sign(payer);
  const sig = await conn.sendRawTransaction(tx.serialize());
  console.log("payment", sig);
  await conn.confirmTransaction(sig, "finalized");
  const { checkPayments } = await import("../worker/watch");
  const r = await checkPayments();
  const { getSubscriptions } = await import("../src/lib/watch");
  console.log("checker:", r, JSON.stringify(await getSubscriptions(), null, 1));
}
main().catch((e) => { console.error(e); process.exit(1); });
