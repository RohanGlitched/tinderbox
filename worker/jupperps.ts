// Jupiter Perpetuals as a Solana-native fuel source: open interest per market (SOL, ETH, BTC), pool AUM, reserves,
// utilisation and borrow rates, read from the JLP pool's custody accounts on mainnet (read-only), plus a position scan of
// the SOL market that sums open positions and bands their liquidation prices. Writes store key `solana/jupperps.json`.
// Cost per run: 2 getMultipleAccounts + 2 getProgramAccounts (about 15 MB, 3 s) on the public RPC, 1 call to Jupiter's
// keyless perps API (jlp-info) to cross-check the decoded aggregates. Run: `npx tsx worker/jupperps.ts` (`--no-scan` skips the scan).
import { log } from "./env";
import { syncLedger } from "./ledger";
import { flushLedger, fetchJSON, Gate } from "../src/lib/sources/http";
import { getStore } from "../src/lib/store";
import { pickExampleWallet } from "./example-wallet";
import { pickHyperliquidExample } from "./example-hl";
import { readPerpsState, scanPositions, summarise, type JupPerpsSnapshot, type PerpsState } from "../src/lib/sources/jupperps";

export const JUPPERPS_KEY = "solana/jupperps.json";

type JlpInfo = { aumUsd: string; custodies: { pubkey: string; symbol: string; owned: string; locked: string; guaranteedUsd: string; globalShortSizes: string; globalShortAveragePrice: string }[] };
export type JupPerpsCheck = {
  source: string; at: number;
  /** largest relative difference between a decoded figure and Jupiter's API figure for the same account */
  maxRelDiff: number;
  rows: { symbol: string; field: string; decoded: number; api: number; relDiff: number }[];
};

const gate = new Gate({ name: "jup-perps-api", maxInFlight: 1, minSpacingMs: 1000, perMinute: 20 });

/** Compare the decoded custody aggregates with perps-api.jup.ag/v1/jlp-info (Jupiter's own published figures). */
export async function crossCheck(st: PerpsState): Promise<JupPerpsCheck> {
  const r = await fetchJSON<JlpInfo>({ source: "jupiter-perps-api", gate, url: "https://perps-api.jup.ag/v1/jlp-info", logPath: "/v1/jlp-info", ttlMs: 0, retries: 1, timeoutMs: 20_000 });
  const rows: JupPerpsCheck["rows"] = [];
  const add = (symbol: string, field: string, decoded: bigint, api: string) => {
    const d = Number(decoded), a = Number(api);
    rows.push({ symbol, field, decoded: d, api: a, relDiff: a === 0 && d === 0 ? 0 : Math.abs(d - a) / Math.max(Math.abs(a), 1) });
  };
  add("POOL", "aumUsd", st.pool.aumUsd, r.data.aumUsd);
  for (const c of r.data.custodies) {
    const k = st.custodies.get(c.pubkey);
    if (!k) continue;
    // the API reports owned and locked including what the custody has lent out (JLP loans), as ownedOf/lockedOf do
    const debt = k.debt > k.borrowLendInterestsAccured ? (k.debt - k.borrowLendInterestsAccured + 999_999_999n) / 1_000_000_000n : 0n;
    add(c.symbol, "owned", k.assets.owned + debt, c.owned);
    add(c.symbol, "locked", k.assets.locked + debt, c.locked);
    add(c.symbol, "guaranteedUsd", k.assets.guaranteedUsd, c.guaranteedUsd);
    add(c.symbol, "globalShortSizes", k.assets.globalShortSizes, c.globalShortSizes);
  }
  return { source: "https://perps-api.jup.ag/v1/jlp-info", at: r.fetchedAt, maxRelDiff: Math.max(0, ...rows.map((x) => x.relDiff)), rows };
}

export async function runJupiterPerps(o: { scan?: boolean } = {}): Promise<JupPerpsSnapshot & { check: JupPerpsCheck | null; scanError?: string; checkError?: string }> {
  const st = await readPerpsState();
  let check: JupPerpsCheck | null = null;
  let checkError: string | undefined;
  try {
    check = await crossCheck(st); // straight after the on-chain read, so both describe (nearly) the same moment
  } catch (e) {
    checkError = (e as Error).message.slice(0, 200);
  }
  let scan = null;
  let scanError: string | undefined;
  if (o.scan !== false) {
    try {
      scan = await scanPositions(st, ["SOL"], 2);
    } catch (e) {
      scanError = (e as Error).message.slice(0, 200);
      log(`jupperps scan failed (stored without it): ${scanError}`);
    }
  }
  const out = { ...summarise(st, scan), check, ...(scanError ? { scanError } : {}), ...(checkError ? { checkError } : {}) };
  await getStore().putJSON(JUPPERPS_KEY, out);
  const sol = out.markets.find((m) => m.symbol === "SOL");
  if (sol)
    log(`jupperps: SOL long $${(sol.long.oiUsd / 1e6).toFixed(2)}M at mark (size at entry ${sol.long.sizeUsd ? "$" + (sol.long.sizeUsd / 1e6).toFixed(2) + "M scanned" : "not scanned"}), short $${(sol.short.sizeUsd / 1e6).toFixed(2)}M, AUM $${(out.pool.aumUsd / 1e6).toFixed(1)}M, check max diff ${check ? (check.maxRelDiff * 100).toFixed(3) + "%" : checkError}`);
  if (o.scan !== false) {
    try {
      await pickExampleWallet();
      await pickHyperliquidExample();
    } catch (e) {
      log(`example wallet step failed: ${(e as Error).message.slice(0, 160)}`);
    }
  }
  await flushLedger();
  await syncLedger();
  return out;
}

if (require.main === module) {
  runJupiterPerps({ scan: !process.argv.includes("--no-scan") }).catch(async (e) => {
    console.error(e);
    await flushLedger();
    process.exit(1);
  });
}
