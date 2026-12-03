// Open-interest convention per venue (model v1.5, docs/NUMBERS-AUDIT.md "Round 3"). Two tests, both public and keyless:
//  1. raw vs Coingecko: each venue's own endpoint (contracts x contract size x mark) against Coingecko's `open_interest_usd` for the same contract;
//  2. OI / 24 h volume: for every liquid perpetual, the median of OI over volume per venue (Coingecko's figures), with the one-sided baseline
//     venues (Binance, Bybit, OKX, Gate, Hyperliquid at its API figure halved) against Bitget, KuCoin and MEXC as reported and doubled.
// Needs a Coingecko key (about 8 calls, cached). Usage: npx tsx scripts/oi-convention.ts [BTC,ETH,SOL,FIGHT,SOON,PIPPIN]
import "../worker/env";
import { cgApi, type DxTicker } from "../src/lib/sources/cg";

const J = async (u: string, init?: RequestInit) => { const r = await fetch(u, { ...init, signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error(`${r.status} ${u}`); return r.json() as Promise<any>; };
const num = (x: unknown) => Number(x);
const med = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN; };

const CG_VENUES = { binance: "binance_futures", bybit: "bybit", okx: "okex_swap", hyperliquid: "hyperliquid", bitget: "bitget_futures", gate: "gate_futures", mexc: "mxc_futures", kucoin: "kumex" } as const;
type V = keyof typeof CG_VENUES;

const raw: Record<string, (b: string) => Promise<number>> = {
  binance: async (b) => { const [o, p] = await Promise.all([J(`https://fapi.binance.com/fapi/v1/openInterest?symbol=${b}USDT`), J(`https://fapi.binance.com/fapi/v1/premiumIndex?symbol=${b}USDT`)]); return num(o.openInterest) * num(p.markPrice); },
  bybit: async (b) => num((await J(`https://api.bybit.com/v5/market/tickers?category=linear&symbol=${b}USDT`)).result.list[0].openInterestValue),
  okx: async (b) => num((await J(`https://www.okx.com/api/v5/public/open-interest?instType=SWAP&instId=${b}-USDT-SWAP`)).data[0].oiUsd),
  bitget: async (b) => { const [o, t] = await Promise.all([J(`https://api.bitget.com/api/v2/mix/market/open-interest?symbol=${b}USDT&productType=USDT-FUTURES`), J(`https://api.bitget.com/api/v2/mix/market/ticker?symbol=${b}USDT&productType=USDT-FUTURES`)]); return num(o.data.openInterestList[0].size) * num(t.data[0].markPrice); },
  kucoin: async (b) => { const d = (await J(`https://api-futures.kucoin.com/api/v1/contracts/${b === "BTC" ? "XBT" : b}USDTM`)).data; return num(d.openInterest) * num(d.multiplier) * num(d.markPrice); },
  mexc: async (b) => { const [d, t] = await Promise.all([J(`https://contract.mexc.com/api/v1/contract/detail?symbol=${b}_USDT`), J(`https://contract.mexc.com/api/v1/contract/ticker?symbol=${b}_USDT`)]); const c = Array.isArray(d.data) ? d.data[0] : d.data; return num(t.data.holdVol) * num(c.contractSize) * num(t.data.fairPrice); },
  gate: async (b) => { const d = await J(`https://api.gateio.ws/api/v4/futures/usdt/contracts/${b}_USDT`); return num(d.position_size) * num(d.quanto_multiplier) * num(d.mark_price); },
  hyperliquid: async (b) => { const [m, c] = await J("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "metaAndAssetCtxs" }) }); const i = m.universe.findIndex((u: any) => u.name === b); return num(c[i].openInterest) * num(c[i].markPx); },
};

async function main() {
  const coins = (process.argv[2] ?? "BTC,ETH,SOL,FIGHT,SOON,PIPPIN").split(",");
  const tick: Record<string, DxTicker[]> = {};
  for (const v of Object.keys(CG_VENUES) as V[]) tick[v] = (await cgApi.exchangeTickers(CG_VENUES[v])).data.tickers.filter((t) => t.contract_type === "perpetual" && !t.expired_at);

  console.log("TEST 1: raw exchange figure vs Coingecko, same contract (USD)");
  console.log("coin | venue | raw (venue API) | Coingecko | raw/CG");
  const ratios: Record<string, number[]> = {};
  for (const b of coins) for (const v of Object.keys(raw) as V[]) {
    try {
      const r = await raw[v](b);
      const t = tick[v].filter((x) => x.base.toUpperCase() === b && /USDT|USD/.test(x.target ?? "USDT"));
      const cg = t.reduce((a, x) => a + (x.open_interest_usd ?? 0), 0);
      if (!(cg > 0)) { console.log(`${b} | ${v} | ${Math.round(r)} | not listed by Coingecko`); continue; }
      (ratios[v] ??= []).push(r / cg);
      console.log(`${b} | ${v} | ${Math.round(r).toLocaleString("en-US")} | ${Math.round(cg).toLocaleString("en-US")} | ${(r / cg).toFixed(2)}`);
    } catch (e) { console.log(`${b} | ${v} | unreachable (${(e as Error).message.slice(0, 40)})`); }
  }
  console.log("\nmedian raw/CG per venue:", Object.fromEntries(Object.entries(ratios).map(([k, a]) => [k, Number(med(a).toFixed(2))])));

  console.log("\nTEST 2: median OI / 24 h volume over perpetuals with OI >= $20M (Coingecko figures)");
  const base: Record<string, number> = {};
  for (const v of Object.keys(CG_VENUES) as V[]) {
    const r = tick[v].filter((t) => (t.open_interest_usd ?? 0) >= 20e6 && (t.h24_volume ?? 0) > 0).map((t) => (t.open_interest_usd as number) / (t.h24_volume as number));
    base[v] = med(r);
    console.log(`${v.padEnd(12)} n=${String(r.length).padStart(3)}  as reported ${med(r).toFixed(3)}   doubled ${(2 * med(r)).toFixed(3)}`);
  }
  const ref = med(["binance", "bybit", "okx", "gate"].map((v) => base[v]));
  console.log(`\nbaseline (Binance, Bybit, OKX, Gate median of medians) ${ref.toFixed(3)}`);
  for (const v of ["bitget", "kucoin", "mexc"] as V[]) console.log(`${v}: as reported ${base[v].toFixed(3)} (${(base[v] / ref).toFixed(2)}x baseline), doubled ${(2 * base[v]).toFixed(3)} (${((2 * base[v]) / ref).toFixed(2)}x baseline)`);
}
main();
