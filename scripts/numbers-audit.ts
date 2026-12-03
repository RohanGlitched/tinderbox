// Independent check of the headline numbers for chosen markets, against sources the model does not use
// to rate: every spot ticker Coingecko lists (not just the oracle set), the exchanges' own open-interest
// APIs, and fresh Jupiter quotes. Prints a report and writes data/evidence/numbers-audit-<date>.json.
// Usage: npx tsx scripts/numbers-audit.ts soon-2 fight-2 ...   (reads inputs from the store)
import "../worker/env";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { cg } from "../src/lib/sources/cg";
import { jupQuote, USDC_MINT } from "../src/lib/sources/jup";
import { getStore } from "../src/lib/store";
import type { StoredInputs } from "../src/lib/build";
import oracle from "../data/oracle-venues.json";

type T = { base: string; target: string; market: { identifier: string; name: string }; converted_volume: { usd: number }; cost_to_move_up_usd: number | null; cost_to_move_down_usd: number | null; is_anomaly: boolean; is_stale: boolean; last_fetch_at: string };
const get = async (u: string) => {
  try {
    const r = await fetch(u, { headers: { "user-agent": "tinderbox-audit" }, signal: AbortSignal.timeout(15_000) });
    return r.ok ? await r.json() : { error: r.status };
  } catch (e) {
    return { error: (e as Error).message };
  }
};

async function directOi(sym: string) {
  const out: Record<string, number | string> = {};
  const bn = await get(`https://fapi.binance.com/fapi/v1/openInterest?symbol=${sym}USDT`);
  const bm = await get(`https://fapi.binance.com/fapi/v1/premiumIndex?symbol=${sym}USDT`);
  out.binance = bn.openInterest && bm.markPrice ? Math.round(Number(bn.openInterest) * Number(bm.markPrice)) : `n/a (${bn.error ?? bn.msg ?? "?"})`;
  const by = await get(`https://api.bybit.com/v5/market/tickers?category=linear&symbol=${sym}USDT`);
  const b0 = by.result?.list?.[0];
  out.bybit = b0?.singleOpenInterestValue ? Math.round(Number(b0.singleOpenInterestValue)) : `n/a (${by.error ?? by.retMsg ?? "?"})`;
  out.bybitBothSides = b0?.openInterestValue ? Math.round(Number(b0.openInterestValue)) : "n/a";
  const ok = await get(`https://www.okx.com/api/v5/public/open-interest?instType=SWAP&instId=${sym}-USDT-SWAP`);
  out.okx = ok.data?.[0]?.oiUsd ? Math.round(Number(ok.data[0].oiUsd)) : `n/a (${ok.error ?? ok.msg ?? "?"})`;
  const bg = await get(`https://api.bitget.com/api/v2/mix/market/open-interest?symbol=${sym}USDT&productType=USDT-FUTURES`);
  const bgl = bg.data?.openInterestList?.[0]?.size;
  const bgp = await get(`https://api.bitget.com/api/v2/mix/market/symbol-price?symbol=${sym}USDT&productType=USDT-FUTURES`);
  out.bitget = bgl && bgp.data?.[0]?.markPrice ? Math.round(Number(bgl) * Number(bgp.data[0].markPrice)) : `n/a (${bg.error ?? bg.msg ?? "?"})`;
  return out;
}

async function main() {
  const coins = process.argv.slice(2);
  const store = getStore();
  const orc = new Set(oracle.venues.map((v) => v.id));
  const report: unknown[] = [];
  for (const coin of coins) {
    const s = await store.getJSON<StoredInputs>(`inputs/${coin}.json`);
    if (!s) { console.log(`${coin}: no stored inputs`); continue; }
    const at = new Date().toISOString();
    const tk = (await cg<{ tickers: T[] }>(`/coins/${coin}/tickers?depth=true&order=volume_desc`, 0)).data.tickers;
    const spot = tk.filter((t) => t.base.toUpperCase() === s.symbol.toUpperCase() && /^(USDT|USDC|USD|FDUSD)$/.test(t.target));
    const row = (t: T) => ({ venue: t.market.identifier, pair: `${t.base}/${t.target}`, up: Math.round(t.cost_to_move_up_usd ?? 0), down: Math.round(t.cost_to_move_down_usd ?? 0), volumeUsd: Math.round(t.converted_volume.usd), anomaly: t.is_anomaly, stale: t.is_stale, oracleSet: orc.has(t.market.identifier) });
    const rows = spot.map(row);
    const good = rows.filter((r) => !r.anomaly && !r.stale && r.volumeUsd >= 5000 && (r.up > 0 || r.down > 0));
    const sum = (rs: typeof rows, k: "up" | "down") => rs.reduce((a, r) => a + r[k], 0);
    const oracleRows = good.filter((r) => r.oracleSet);
    const binanceSpot = rows.some((r) => r.venue === "binance");
    const perpSym = s.venues.find((v) => v.id === "binance_futures")?.symbols[0]?.replace(/USDT.*$/, "") ?? s.symbol;
    const oi = await directOi(perpSym);
    // Jupiter, fresh
    const jup: Record<string, unknown> = {};
    for (const usd of [1_000, 10_000, 100_000]) {
      try {
        const q = (await jupQuote(USDC_MINT, s.mint, usd * 1e6, 0)).data;
        jup[`buy$${usd}`] = { out: q.outAmount, route: q.routePlan.map((r) => r.swapInfo.label).join("+"), impactPct: q.priceImpactPct };
      } catch (e) {
        jup[`buy$${usd}`] = `no route (${(e as Error).message.slice(0, 40)})`;
      }
    }
    const dec = s.mintInfo?.decimals ?? 6;
    const q100 = (await jupQuote(USDC_MINT, s.mint, 100e6, 0)).data;
    const jupPrice = 100 / (Number(q100.outAmount) / 10 ** dec);
    const rec = {
      coin, symbol: s.symbol, checkedAt: at,
      spotVenuesListed: rows.length, spotVenuesUsable: good.length, binanceSpotListed: binanceSpot,
      oracleSetVenuesUsable: oracleRows.map((r) => r.venue),
      depthOracleSet: { up: sum(oracleRows, "up"), down: sum(oracleRows, "down") },
      depthAllUsableCex: { up: sum(good, "up"), down: sum(good, "down") },
      storedDepth: { up: Math.round(s.depth.up), down: Math.round(s.depth.down), at: new Date(s.depth.at).toISOString(), venues: s.depth.venues.map((v) => v.id) },
      venues: good, anomalous: rows.filter((r) => r.anomaly || r.stale || r.volumeUsd < 5000).map((r) => `${r.venue} ${r.pair}${r.anomaly ? " anomaly" : ""}${r.stale ? " stale" : ""}`),
      oiStoredCoingecko: Object.fromEntries(s.venues.map((v) => [v.id, Math.round(v.oi)])), oiDirectFromExchange: oi,
      coingeckoPrice: s.underlying.price, jupiterPrice100: jupPrice, priceGapPct: ((jupPrice / s.underlying.price - 1) * 100),
      jupiterFresh: jup, pools: s.pools.slice(0, 3).map((p) => `${p.name} ${p.dex} $${Math.round(p.reserveUsd)} vol $${Math.round(p.vol24)}`),
    };
    report.push(rec);
    console.log(JSON.stringify(rec, null, 1));
  }
  const day = new Date().toISOString().slice(0, 10);
  writeFileSync(path.join(process.env.TINDERBOX_ROOT!, "data", "evidence", `numbers-audit-${day}.json`), JSON.stringify(report, null, 1));
}
main().catch((e) => { console.error(e); process.exit(1); });
