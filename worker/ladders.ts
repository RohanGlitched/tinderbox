// Jupiter ladder sweep: the measured Solana firebreak. For each market, buy (USDC → token) and
// sell (token → USDC, sized at the $100 reference price) quotes at fixed rungs. Paced by the
// Jupiter gate (1 request a second, keyless or keyed). Writes curves/{coin}.json and a history copy.
// Usage: npx tsx worker/ladders.ts [--only coin1,coin2]
import { log } from "./env";
import { jupQuote, jupMode, USDC_MINT } from "../src/lib/sources/jup";
import { flushLedger } from "../src/lib/sources/http";
import { syncLedger } from "./ledger";
import { getStore } from "../src/lib/store";
import type { StoredInputs } from "../src/lib/build";

export const RUNGS = [100, 1_000, 10_000, 25_000, 50_000, 100_000, 250_000, 1_000_000];

type Uni = { markets: { id: string; symbol: string; mint: string }[] };

/** `between` runs after each market, so the scheduler can slot its 5-minute jobs into a long sweep. */
export async function runLadders(opts: { only?: Set<string> | null; between?: () => Promise<void> } = {}) {
  const store = getStore();
  const uni = await store.getJSON<Uni>("universe/latest.json");
  if (!uni) throw new Error("run worker/scan.ts first");
  const only = opts.only ?? null;
  const mode = jupMode();
  const sourceLabel = mode.keyed ? "api.jup.ag (key)" : "api.jup.ag (keyless)";
  log(`Jupiter ${sourceLabel} at ${mode.rps} req/s; ${uni.markets.length} markets × ${RUNGS.length * 2} quotes`);
  for (const m of uni.markets) {
    if (only && !only.has(m.id)) continue;
    if ((m as { anchor?: boolean }).anchor) continue; // reference anchors have no Solana pool to quote
    const startedAt = Date.now();
    const buy: { usd: number; out: number; route: string[]; priceImpactPct: number }[] = [];
    const sell: { usd: number; inAmount: number; usdOut: number; route: string[]; priceImpactPct: number }[] = [];
    const errors: string[] = [];
    for (const usd of RUNGS) {
      try {
        const q = (await jupQuote(USDC_MINT, m.mint, usd * 1e6, 0)).data;
        buy.push({ usd, out: Number(q.outAmount), route: q.routePlan.map((r) => r.swapInfo.label ?? "?"), priceImpactPct: Number(q.priceImpactPct) });
      } catch (e) {
        errors.push(`buy ${usd}: ${(e as Error).message}`);
      }
    }
    const ref = buy.find((b) => b.usd === 100);
    if (ref) {
      const perUsd = ref.out / 100;
      for (const usd of RUNGS) {
        const amt = BigInt(Math.floor(perUsd * usd));
        try {
          const q = (await jupQuote(m.mint, USDC_MINT, amt, 0)).data;
          sell.push({ usd, inAmount: Number(amt), usdOut: Number(q.outAmount) / 1e6, route: q.routePlan.map((r) => r.swapInfo.label ?? "?"), priceImpactPct: Number(q.priceImpactPct) });
        } catch (e) {
          errors.push(`sell ${usd}: ${(e as Error).message}`);
        }
      }
    }
    // the Coingecko price at the time of the sweep (v1.3): the price gap check compares like with like, not against a live price an hour later
    const inp = await store.getJSON<StoredInputs>(`inputs/${m.id}.json`);
    const dec = inp?.mintInfo?.decimals;
    const refPrice = inp?.underlying.price ?? null;
    const jupPrice = ref && dec != null ? 100 / (ref.out / 10 ** dec) : null;
    const rec = { coin: m.id, symbol: m.symbol, mint: m.mint, startedAt, at: Date.now(), source: sourceLabel, rungs: RUNGS, buy, sell, errors, refPrice, refPriceAt: inp?.underlying.at ?? null, jupPrice };
    // a sweep that got nothing (outage) must not overwrite the last good ladder
    if (buy.length) {
      await store.putJSON(`curves/${m.id}.json`, rec);
      await store.putJSON(`curves/history/${m.id}/${new Date(startedAt).toISOString().slice(0, 16).replace(/[-:]/g, "")}.json`, rec);
    } else log(`${m.symbol}: no quotes at all, kept the previous ladder (${errors[0] ?? "?"})`);
    const imp = (b: (typeof buy)[number]) => (ref ? (ref.out / 100 / (b.out / b.usd) - 1) * 100 : NaN);
    log(`${m.symbol.padEnd(10)} buy ${buy.filter((b) => b.usd >= 10_000).map((b) => `${b.usd / 1000}k:${imp(b).toFixed(2)}%`).join(" ")}  errors ${errors.length}`);
    await flushLedger();
    if (opts.between) await opts.between();
  }
  await syncLedger();
  log("ladders done");
}

if (require.main === module) {
  const onlyIdx = process.argv.indexOf("--only");
  runLadders({ only: onlyIdx > 0 ? new Set(process.argv[onlyIdx + 1].split(",")) : null }).catch(async (e) => {
    console.error(e);
    await flushLedger();
    process.exit(1);
  });
}
