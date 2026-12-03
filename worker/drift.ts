// Drift perpetuals on Solana mainnet, read on-chain (read-only): PerpMarket accounts of the Drift program decoded in src/lib/sources/drift.ts.
// Two getMultipleAccounts calls on the public RPC. Writes `solana/drift.json`; worker/pipeline.ts (refreshVenues) turns the verified rows into a
// Solana-native venue row for the markets that match a rated token. Run: `npx tsx worker/drift.ts`.
import { log } from "./env";
import { getStore } from "../src/lib/store";
import { readDriftMarkets } from "../src/lib/sources/drift";

export const DRIFT_KEY = "solana/drift.json";
export async function runDrift() {
  const snap = await readDriftMarkets();
  await getStore().putJSON(DRIFT_KEY, snap);
  log(`drift: ${snap.checks.read} active perp markets, ${snap.checks.verified} verified (identity gap max ${snap.checks.identityMaxGap}, index mismatches ${snap.checks.indexMismatch}), slot ${snap.slot}`);
  return snap;
}
if (require.main === module) runDrift().catch((e) => (console.error(e), process.exit(1)));
