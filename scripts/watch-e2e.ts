// One real Fire Watch payment on DEVNET against the live store, with a Tinderbox test mint (the Circle devnet
// USDC faucet needs a human). Creates the test mint once (kept in the store as watch/testmint.json), mints a few
// test tokens to a throwaway payer, pays the live treasury through the same transaction the Blink builds, waits for
// finalization, runs the payment checker with that mint and prints the result. DEVNET ONLY: it refuses anything else.
// Usage: STORE=gcs GCS_BUCKET=... npx tsx scripts/watch-e2e.ts [coin]
import "../worker/env";
import { Keypair, SystemProgram, Transaction, sendAndConfirmTransaction, PublicKey } from "@solana/web3.js";
import { createMint, getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import { devnetConnection, loadOrCreate } from "../worker/commit";
import { getStore } from "../src/lib/store";

async function main() {
  if (process.env.SOLANA_CLUSTER && process.env.SOLANA_CLUSTER !== "devnet") throw new Error("devnet only");
  process.env.SOLANA_CLUSTER = "devnet";
  const coin = process.argv[2] || "fight-2";
  const store = getStore();
  const conn = await devnetConnection();
  const lookout = loadOrCreate("lookout-devnet");
  let tm = await store.getJSON<{ mint: string }>("watch/testmint.json");
  if (!tm) {
    const mint = await createMint(conn, lookout, lookout.publicKey, null, 6);
    tm = { mint: mint.toBase58() };
    await store.putJSON("watch/testmint.json", { ...tm, note: "Tinderbox devnet test mint, 6 decimals, used only to demonstrate the Fire Watch payment path; not USDC." });
  }
  const mint = new PublicKey(tm.mint);
  process.env.USDC_MINT_DEVNET = tm.mint;
  const payer = Keypair.generate();
  const ata = await getOrCreateAssociatedTokenAccount(conn, lookout, mint, payer.publicKey);
  await mintTo(conn, lookout, mint, ata.address, lookout, 5_000_000);
  await sendAndConfirmTransaction(conn, new Transaction().add(SystemProgram.transfer({ fromPubkey: lookout.publicKey, toPubkey: payer.publicKey, lamports: 5_000_000 })), [lookout]);
  const { buildWatchTx } = await import("../src/lib/solana-actions");
  const tx = Transaction.from(Buffer.from(await buildWatchTx(payer.publicKey, coin, "none"), "base64"));
  tx.sign(payer);
  const sig = await conn.sendRawTransaction(tx.serialize());
  console.log("payment", sig, "payer", payer.publicKey.toBase58());
  await conn.confirmTransaction(sig, "finalized");
  const { checkPayments } = await import("../worker/watch");
  console.log("checker:", await checkPayments(mint));
  console.log(`https://explorer.solana.com/tx/${sig}?cluster=devnet`);
}
main().catch((e) => { console.error(e); process.exit(1); });
