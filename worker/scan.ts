// One full scan by hand: universe, venues, oracle depth, Solana pools, entry prices, HL book.
// (The hosted worker runs the same jobs on a schedule, see worker/daemon.ts.)
// Usage: npx tsx worker/scan.ts [--limit N]
import { log } from "./env";
import { refreshDepth, refreshUnderlyings } from "./pipeline";
import { refreshMicro } from "./micro";
import { flushLedger } from "../src/lib/sources/http";
import { syncLedger } from "./ledger";

async function main() {
  const limit = Number(process.argv[process.argv.indexOf("--limit") + 1]) || 999;
  await refreshDepth({ limit });
  await refreshMicro();
  await refreshUnderlyings();
  await flushLedger();
  await syncLedger();
  log("scan done");
}

main().catch(async (e) => {
  console.error(e);
  await flushLedger();
  process.exit(1);
});
