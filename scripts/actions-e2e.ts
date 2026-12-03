// End-to-end proof of the Solana Actions with an EXTERNAL signer, on DEVNET, against the live site:
//   a fresh keypair (not the treasury, not the lookout, not the faucet; it exists only for this run) ->
//   1. POST the faucet Action, sign, send: test-USDC (+ devnet SOL) arrives;
//   2. POST "Check my liquidation" (reads a mainnet Jupiter Perps wallet, read-only), sign the devnet memo, send, POST links.next;
//   3. POST the Fire Watch Action, sign, send, wait for FINALIZED;
//   4. poll /api/v1/watch until the payment checker has recorded it.
// Writes docs/actions-e2e-proof.json (signatures, Explorer links with cluster=devnet, the Action messages). Public keys and signatures only.
// DEVNET ONLY: every transaction is checked to be on the devnet chain before it is signed. Nothing is ever signed or sent on mainnet.
// Usage: SITE=https://tinderbox-six.vercel.app npx tsx scripts/actions-e2e.ts [coin=fight-2]
import { writeFileSync } from "node:fs";
import path from "node:path";
import { Connection, Keypair, Transaction } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";

const SITE = (process.env.SITE || "https://tinderbox-six.vercel.app").replace(/\/$/, "");
const DEVNET_ID = "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1";
const TEST_MINT = new PublicKey("7njmtyKbJoyEmVwkkco5io7TfxFtPamWEBAk6u9uPUj9");
const RPC = process.env.SOLANA_RPC_DEVNET || "https://api.devnet.solana.com";
const ex = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Json = Record<string, any>;
async function call(url: string, init?: RequestInit) {
  const r = await fetch(url, init);
  const body = (await r.json().catch(() => ({}))) as Json;
  return { status: r.status, body, headers: r.headers };
}
const post = (url: string, b: unknown) => call(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) });

async function main() {
  const conn = new Connection(RPC, "confirmed");
  const genesis = await conn.getGenesisHash();
  if (!genesis.startsWith("EtWTRABZaYq6iMfeYKouRu166VU2xqa1")) throw new Error(`refusing: ${RPC} is not devnet`);
  const coin = process.argv[2] || "fight-2";
  const user = Keypair.generate();
  const account = user.publicKey.toBase58();
  console.log("external signer (fresh devnet keypair):", account);
  const proof: Json = { label: "Solana Actions end to end, external signer, devnet", at: new Date().toISOString(), site: SITE, cluster: "devnet", chain: DEVNET_ID, signer: account, signerNote: "A fresh keypair made for this run. It is not the treasury, the lookout key or the faucet key.", steps: [] };

  async function signAndSend(label: string, b64: string, finalized = false) {
    const tx = Transaction.from(Buffer.from(b64, "base64"));
    const g = await conn.getGenesisHash();
    if (!g.startsWith("EtWTRABZaYq6iMfeYKouRu166VU2xqa1")) throw new Error("not devnet");
    tx.partialSign(user);
    const sig = await conn.sendRawTransaction(tx.serialize());
    const bh = await conn.getLatestBlockhash();
    await conn.confirmTransaction({ signature: sig, ...bh }, finalized ? "finalized" : "confirmed");
    console.log(label, sig);
    return { sig, feePayer: tx.feePayer?.toBase58(), signers: tx.signatures.filter((s) => s.signature).map((s) => s.publicKey.toBase58()) };
  }
  const headerCheck = (h: Headers) => ({ "x-action-version": h.get("x-action-version"), "x-blockchain-ids": h.get("x-blockchain-ids"), cors: h.get("access-control-allow-origin") });

  // 1. faucet
  const f = await post(`${SITE}/api/actions/faucet`, { account });
  if (f.status !== 200) throw new Error(`faucet: ${f.status} ${JSON.stringify(f.body)}`);
  if (f.headers.get("x-blockchain-ids") !== DEVNET_ID) throw new Error("faucet chain id is not devnet");
  const fs1 = await signAndSend("faucet claim", f.body.transaction);
  const ata = getAssociatedTokenAddressSync(TEST_MINT, user.publicKey);
  const bal = await conn.getTokenAccountBalance(ata);
  const sol = await conn.getBalance(user.publicKey);
  proof.steps.push({ step: "1. faucet Action", endpoint: `${SITE}/api/actions/faucet`, headers: headerCheck(f.headers), message: f.body.message, signature: fs1.sig, explorer: ex(fs1.sig), feePayer: fs1.feePayer, signers: fs1.signers, result: { testUsdc: bal.value.uiAmountString, devnetSol: sol / 1e9 } });

  // 2. check my liquidation, reading another (mainnet) wallet's position read-only; the fresh key signs only the devnet memo
  const lq = await call(`${SITE}/api/actions/liquidation`);
  const exWallet = (lq.body.links?.actions as Json[] | undefined)?.find((a) => /example/i.test(a.label))?.href?.split("wallet=")[1];
  if (exWallet) {
    const l = await post(`${SITE}/api/actions/liquidation?wallet=${exWallet}`, { account });
    if (l.status !== 200) throw new Error(`liquidation: ${l.status} ${JSON.stringify(l.body)}`);
    const ls = await signAndSend("liquidation memo", l.body.transaction);
    const next = await post(l.body.links.next.href, { account, signature: ls.sig });
    proof.steps.push({ step: "2. Check my liquidation Action (mainnet read-only, devnet memo)", endpoint: `${SITE}/api/actions/liquidation?wallet=${exWallet}`, headers: headerCheck(l.headers), readWallet: exWallet, readWalletNote: "A mainnet wallet with an open Jupiter Perps position; only read.", message: l.body.message, signature: ls.sig, explorer: ex(ls.sig), chainedNext: { href: l.body.links.next.href, status: next.status, title: next.body.title, label: next.body.label, actions: (next.body.links?.actions ?? []).map((a: Json) => a.label), description: next.body.description } });
  } else proof.steps.push({ step: "2. Check my liquidation Action", skipped: "no example wallet is published right now" });

  // 3. Fire Watch
  const w = await post(`${SITE}/api/actions/watch?token=${coin}`, { account });
  if (w.status !== 200) throw new Error(`watch: ${w.status} ${JSON.stringify(w.body)}`);
  if (w.headers.get("x-blockchain-ids") !== DEVNET_ID) throw new Error("watch chain id is not devnet");
  const ws = await signAndSend("fire watch payment", w.body.transaction, true);
  proof.steps.push({ step: "3. Fire Watch Action (1 test-USDC to the treasury, memo names the market)", endpoint: `${SITE}/api/actions/watch?token=${coin}`, headers: headerCheck(w.headers), message: w.body.message, signature: ws.sig, explorer: ex(ws.sig), finalized: true, payer: account });

  // 4. the payment checker (worker on the VM, once a minute, finalized only)
  let seen: Json | null = null;
  for (let i = 0; i < 24; i++) {
    const s = await call(`${SITE}/api/v1/watch?wallet=${account}&t=${Date.now()}`);
    const sub = (s.body.subscriptions as Json[] | undefined)?.find((x) => x.id === ws.sig);
    if (sub) {
      seen = { subscription: sub, status: { paymentsSeen: s.body.status?.paymentsSeen, paymentsVerified: s.body.status?.paymentsVerified, activeSubscriptions: s.body.status?.activeSubscriptions, lastCheckedAt: s.body.status?.lastCheckedAt } };
      break;
    }
    await sleep(15_000);
  }
  proof.steps.push({ step: "4. payment checker", endpoint: `${SITE}/api/v1/watch?wallet=${account}`, seen: Boolean(seen), ...(seen ?? { note: "not recorded within 6 minutes" }) });
  proof.ok = Boolean(seen);
  writeFileSync(path.resolve(__dirname, "../docs/actions-e2e-proof.json"), JSON.stringify(proof, null, 2) + "\n");
  console.log(JSON.stringify(proof.steps.map((s: Json) => ({ step: s.step, explorer: s.explorer, seen: s.seen })), null, 1));
  if (!seen) process.exit(2);
}
main().catch((e) => { console.error(e.message); process.exit(1); });
