// One-time DEVNET setup for the test-USDC faucet: creates the faucet key (kept in ~/.long-tail/tinderbox/faucet-devnet.json, never committed),
// tops it up with a little devnet SOL from the lookout key, and hands the test mint's mint authority to it so the lookout key never has to leave the VM.
// Refuses anything that is not devnet (genesis hash checked before signing). Prints public keys only.
// Usage: npx tsx scripts/faucet-setup.ts [sol=1]
import "../worker/env";
import { LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { AuthorityType, getMint, setAuthority } from "@solana/spl-token";
import { devnetConnection, loadOrCreate } from "../worker/commit";
import { TEST_USDC_DEVNET } from "../src/lib/solana-actions";

async function main() {
  if (process.env.SOLANA_CLUSTER && process.env.SOLANA_CLUSTER !== "devnet") throw new Error("devnet only");
  const sol = Number(process.argv[2] || 1);
  const conn = await devnetConnection();
  const lookout = loadOrCreate("lookout-devnet");
  const faucet = loadOrCreate("faucet-devnet");
  const mint = new PublicKey(TEST_USDC_DEVNET);
  console.log("lookout", lookout.publicKey.toBase58(), (await conn.getBalance(lookout.publicKey)) / LAMPORTS_PER_SOL, "SOL");
  console.log("faucet ", faucet.publicKey.toBase58(), (await conn.getBalance(faucet.publicKey)) / LAMPORTS_PER_SOL, "SOL");
  const have = await conn.getBalance(faucet.publicKey);
  if (have < sol * LAMPORTS_PER_SOL * 0.5) {
    const lamports = Math.round(sol * LAMPORTS_PER_SOL);
    const sig = await sendAndConfirmTransaction(conn, new Transaction().add(SystemProgram.transfer({ fromPubkey: lookout.publicKey, toPubkey: faucet.publicKey, lamports })), [lookout]);
    console.log("funded faucet", sig);
  }
  const info = await getMint(conn, mint);
  console.log("mint", mint.toBase58(), "authority", info.mintAuthority?.toBase58());
  if (info.mintAuthority?.equals(lookout.publicKey)) {
    const sig = await setAuthority(conn, lookout, mint, lookout, AuthorityType.MintTokens, faucet.publicKey);
    console.log("mint authority -> faucet", sig);
  } else if (!info.mintAuthority?.equals(faucet.publicKey)) throw new Error("mint authority is neither lookout nor faucet");
  console.log("done; faucet", faucet.publicKey.toBase58(), (await conn.getBalance(faucet.publicKey)) / LAMPORTS_PER_SOL, "SOL");
}
main().catch((e) => { console.error(e.message); process.exit(1); });
