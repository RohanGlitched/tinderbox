// Live example wallet for /api/v1/position: a mainnet wallet with an open Jupiter Perps position TODAY (read-only).
// Every run: keep the stored wallet while it still has an open position, otherwise scan the SOL market's current position
// window (one getProgramAccounts, ~1.5 MB sliced) and rotate to the largest non-whale open position that reads cleanly.
// Stores `solana/example-wallet.json`. Called at the end of worker/jupperps.ts (every 2 h); `npx tsx worker/example-wallet.ts` runs it alone.
import { log } from "./env";
import { getStore } from "../src/lib/store";
import { PERPS_PROGRAM, KNOWN_CUSTODIES, b58decode, b58encode, rpcCall, usd6 } from "../src/lib/sources/jupperps";
import { positionsFor } from "../src/lib/position";
import { EXAMPLE_WALLET_KEY, rankCandidates, summarisePositions, type Candidate, type ExampleWallet } from "../src/lib/example-wallet";

async function check(wallet: string): Promise<ExampleWallet | null> {
  const r = await positionsFor(wallet);
  if (!r.positions.length) return null;
  return { wallet, picked: 0, positions: summarisePositions(r.positions), message: r.message, checkedAt: Date.now() };
}

/** Owners of open SOL-market positions updated in the current (and, if empty, the previous) ~194-day window. */
async function scanOwners(): Promise<Candidate[]> {
  const cur = Math.floor(Date.now() / 1000 / 2 ** 24) & 0xff;
  const out: Candidate[] = [];
  for (const byte of [cur, cur - 1]) {
    if (byte < 0) continue;
    const res = await rpcCall<{ pubkey: string; account: { data: [string, string] } }[]>("getProgramAccounts", [PERPS_PROGRAM, {
      encoding: "base64", commitment: "confirmed", dataSlice: { offset: 8, length: 161 },
      filters: [{ dataSize: 216 }, { memcmp: { offset: 72, bytes: KNOWN_CUSTODIES.SOL } }, { memcmp: { offset: 147, bytes: b58encode(Uint8Array.from([byte])) } }],
    }], { retries: 2, timeoutMs: 90_000 });
    for (const a of res) {
      const b = Buffer.from(a.account.data[0], "base64");
      const side = b[144];
      const sizeUsd = usd6(b.readBigUInt64LE(153));
      if (sizeUsd > 0 && (side === 1 || side === 2)) out.push({ owner: b58encode(b.subarray(0, 32)), sizeUsd, side: side === 1 ? "long" : "short" });
    }
    if (out.length) break;
  }
  return out;
}

export async function pickExampleWallet(): Promise<ExampleWallet | null> {
  const store = getStore();
  const prev = await store.getJSON<ExampleWallet>(EXAMPLE_WALLET_KEY);
  if (prev?.wallet) {
    try {
      const kept = await check(prev.wallet);
      if (kept) {
        const out = { ...kept, picked: prev.picked || Date.now() };
        await store.putJSON(EXAMPLE_WALLET_KEY, out);
        log(`example wallet ${prev.wallet} still open (${out.positions.length} position${out.positions.length === 1 ? "" : "s"}), kept`);
        return out;
      }
    } catch (e) {
      log(`example wallet recheck failed (${(e as Error).message.slice(0, 120)}), scanning`);
    }
  }
  const ranked = rankCandidates(await scanOwners());
  for (const c of ranked.slice(0, 8)) {
    try {
      b58decode(c.owner);
      const v = await check(c.owner);
      if (!v) continue;
      const out = { ...v, picked: Date.now() };
      await store.putJSON(EXAMPLE_WALLET_KEY, out);
      log(`example wallet picked ${c.owner}: ${out.message}`);
      return out;
    } catch (e) {
      log(`candidate ${c.owner} failed: ${(e as Error).message.slice(0, 120)}`);
    }
  }
  log("no live example wallet found; the stored one (if any) is unchanged");
  return null;
}

if (require.main === module) {
  pickExampleWallet().then((r) => { console.log(JSON.stringify(r, null, 1)); process.exit(0); }).catch((e) => { console.error(e); process.exit(1); });
}
