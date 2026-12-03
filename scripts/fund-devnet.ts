// Move a little DEVNET SOL from a devnet key to the lookout key (the faucet needs a human).
// Usage: npx tsx scripts/fund-devnet.ts <path-to-devnet-keypair.json> [sol=0.5]
// Refuses anything that is not devnet: the cluster's genesis hash is checked before signing.
import "../worker/env";
import { readFileSync } from "node:fs";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { DEVNET_GENESIS } from "../worker/commit";

async function main() {
  const [file, sol = "0.5"] = process.argv.slice(2);
  if (!file) throw new Error("usage: fund-devnet.ts <keypair.json> [sol]");
  const rpc = process.env.SOLANA_RPC_DEVNET || "https://api.devnet.solana.com";
  if (process.env.SOLANA_CLUSTER && process.env.SOLANA_CLUSTER !== "devnet") throw new Error("SOLANA_CLUSTER is not devnet");
  const conn = new Connection(rpc, "confirmed");
  const genesis = await conn.getGenesisHash();
  if (!genesis.startsWith(DEVNET_GENESIS)) throw new Error(`refusing: genesis ${genesis} is not devnet`);
  const from = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(file, "utf8"))));
  const to = new PublicKey(process.env.LOOKOUT_PUBKEY!);
  const lamports = Math.round(Number(sol) * LAMPORTS_PER_SOL);
  const bal = await conn.getBalance(from.publicKey);
  console.log(`devnet (genesis ${genesis.slice(0, 8)}…): ${from.publicKey.toBase58()} has ${bal / LAMPORTS_PER_SOL} SOL; sending ${sol} to ${to.toBase58()}`);
  if (bal < lamports + 0.01 * LAMPORTS_PER_SOL) throw new Error("source balance too low");
  const sig = await sendAndConfirmTransaction(conn, new Transaction().add(SystemProgram.transfer({ fromPubkey: from.publicKey, toPubkey: to, lamports })), [from]);
  console.log("signature", sig, "lookout balance", (await conn.getBalance(to)) / LAMPORTS_PER_SOL);
}
main().catch((e) => { console.error(e.message); process.exit(1); });
