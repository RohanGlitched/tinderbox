// Jupiter ladder sweep: the measured Solana firebreak. For each market, buy (USDC → token) and
// sell (token → USDC, sized at the $100 reference price) quotes at fixed rungs. Paced by the
// Jupiter gate (keyless 0.45 req/s, keyed 0.9 req/s). Writes data/store/curves/{coin}.json.
// Usage: npx tsx worker/ladders.ts [--only coin1,coin2]
import { log } from "./env";
import { jupQuote, jupMode, USDC_MINT } from "../src/lib/sources/jup";
import { flushLedger } from "../src/lib/sources/http";
import { getStore } from "../src/lib/store";

export const RUNGS = [100, 1_000, 10_000, 25_000, 50_000, 100_000, 250_000, 1_000_000];

type Uni = { markets: { id: string; symbol: string; mint: string }[] };

async function main() {
  const store = getStore();
  const uni = await store.getJSON<Uni>("universe/latest.json");
  if (!uni) throw new Error("run worker/scan.ts first");
  const onlyIdx = process.argv.indexOf("--only");
  const only = onlyIdx > 0 ? new Set(process.argv[onlyIdx + 1].split(",")) : null;
  const mode = jupMode();
  log(`Jupiter ${mode.keyed ? "keyed" : "keyless lite-api"} at ${mode.rps} req/s; ${uni.markets.length} markets × ${RUNGS.length * 2} quotes`);
  for (const m of uni.markets) {
    if (only && !only.has(m.id)) continue;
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
    const rec = { coin: m.id, symbol: m.symbol, mint: m.mint, startedAt, at: Date.now(), source: mode.keyed ? "api.jup.ag" : "lite-api.jup.ag", rungs: RUNGS, buy, sell, errors };
    await store.putJSON(`curves/${m.id}.json`, rec);
    await store.putJSON(`curves/history/${m.id}/${new Date(startedAt).toISOString().slice(0, 16).replace(/[-:]/g, "")}.json`, rec);
    const imp = (b: (typeof buy)[number]) => (ref ? ((ref.out / 100) / (b.out / b.usd) - 1) * 100 : NaN);
    log(`${m.symbol.padEnd(10)} buy ${buy.filter((b) => b.usd >= 10_000).map((b) => `${b.usd / 1000}k:${imp(b).toFixed(2)}%`).join(" ")}  errors ${errors.length}`);
    await flushLedger();
  }
  log("ladders done");
}

main().catch(async (e) => {
  console.error(e);
  await flushLedger();
  process.exit(1);
});
