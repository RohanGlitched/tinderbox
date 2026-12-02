// Scanner: universe mapping + every Coingecko, Hyperliquid and Solana RPC input the model needs.
// derivatives underlyings → coin (folds) → Solana mint → native check → pools → venue OI, oracle
// depth, entry prices, HL context + book. Writes data/store/universe/latest.json and inputs/{coin}.json.
// Usage: npx tsx worker/scan.ts [--limit N]
import { log } from "./env";
import folds from "../data/symbol-folds.json";
import oracle from "../data/oracle-venues.json";
import { cgApi, type DxTicker, type Underlying } from "../src/lib/sources/cg";
import { hlApi, type HlLevel } from "../src/lib/sources/hl";
import { solanaApi } from "../src/lib/sources/solana";
import { flushLedger } from "../src/lib/sources/http";
import { getStore } from "../src/lib/store";
import { poolType } from "../src/lib/model/poolmath";

const MIN_OI = 1_000_000;
const MIN_POOL = 50_000;
const WSOL = "So11111111111111111111111111111111111111112";
export const VENUES: { id: string; name: string; solana: boolean }[] = [
  { id: "binance_futures", name: "Binance", solana: false },
  { id: "bybit", name: "Bybit", solana: false },
  { id: "okex_swap", name: "OKX", solana: false },
  { id: "hyperliquid", name: "Hyperliquid", solana: false },
  { id: "bitget_futures", name: "Bitget", solana: false },
  { id: "gate_futures", name: "Gate", solana: false },
  { id: "mxc_futures", name: "MEXC", solana: false },
  { id: "pacifica", name: "Pacifica", solana: true },
  { id: "phoenix", name: "Phoenix", solana: true },
  { id: "backpack-futures", name: "Backpack", solana: true },
];

const UFOLD = folds.underlyings as Record<string, { parent: string; multiplier: number }>;
const VFOLD = folds.venueSymbols as Record<string, { parent: string; multiplier: number }>;

function foldUnderlyingId(id: string, known: Set<string>): { parent: string; multiplier: number } | null {
  if (UFOLD[id]) return UFOLD[id];
  const m = id.match(/^(1000|1m)-?(.+)$/);
  if (m && known.has(m[2])) return { parent: m[2], multiplier: m[1] === "1m" ? 1e6 : 1000 };
  return null;
}

function venueCoin(t: DxTicker): { coin: string | null; fold?: string } {
  const b = t.base.toUpperCase();
  if (VFOLD[b]) return { coin: VFOLD[b].parent, fold: `${t.base} → ${VFOLD[b].parent} ×${VFOLD[b].multiplier}` };
  if (t.coin_id && UFOLD[t.coin_id]) return { coin: UFOLD[t.coin_id].parent, fold: `${t.coin_id} → ${UFOLD[t.coin_id].parent} ×${UFOLD[t.coin_id].multiplier}` };
  return { coin: t.coin_id };
}

function bookCurve(levels: HlLevel[], mid: number, side: "up" | "down"): [number, number][] {
  let c = 0;
  const out: [number, number][] = [];
  for (const l of levels) {
    const px = Number(l.px);
    c += px * Number(l.sz);
    const mv = side === "up" ? px / mid - 1 : 1 - px / mid;
    out.push([mv, c]);
  }
  return out;
}

function mergeBooks(fine: [number, number][], coarse: [number, number][]) {
  const end = fine.length ? fine[fine.length - 1] : ([0, 0] as [number, number]);
  return [...fine, ...coarse.filter(([m, s]) => m > end[0] && s > end[1])];
}

async function main() {
  const limit = Number(process.argv[process.argv.indexOf("--limit") + 1]) || 999;
  const store = getStore();
  const t0 = Date.now();

  // 1. aggregate fuel per coin
  const und = await cgApi.underlyingsTop();
  // case-file tokens are always checked, even when they fall outside the top 250 by OI
  const ALWAYS = ["popcat", "jelly-my-jelly", "fartcoin", "dogwifcoin", "bonk", "1000bonk"];
  const missing = ALWAYS.filter((id) => !und.data.some((u) => u.id === id));
  if (missing.length) und.data.push(...(await cgApi.underlyings(missing)).data);
  const list = await cgApi.coinsList();
  const mintOf = new Map<string, string>();
  for (const c of list.data) if (c.platforms?.solana) mintOf.set(c.id, c.platforms.solana);
  mintOf.set("solana", WSOL);
  const known = new Set(list.data.map((c) => c.id));

  const agg = new Map<string, { u: Underlying; parts: { id: string; oi: number; multiplier: number }[] }>();
  const foldLog: string[] = [];
  for (const u of und.data) {
    const f = foldUnderlyingId(u.id, known);
    const id = f ? f.parent : u.id;
    if (f) foldLog.push(`underlying ${u.id} ($${((u.open_interest ?? 0) / 1e6).toFixed(1)}M) → ${f.parent} ×${f.multiplier}`);
    const cur = agg.get(id);
    const part = { id: u.id, oi: u.open_interest ?? 0, multiplier: f?.multiplier ?? 1 };
    if (!cur) agg.set(id, { u: { ...u, id }, parts: [part] });
    else cur.parts.push(part);
  }
  // folded coins whose parent is outside the top 250 still need the parent's own row
  const missingParents = [...agg.entries()].filter(([id, a]) => a.parts.every((p) => p.id !== id)).map(([id]) => id);
  if (missingParents.length) {
    const extra = await cgApi.underlyings(missingParents);
    for (const u of extra.data) agg.get(u.id)?.parts.push({ id: u.id, oi: u.open_interest ?? 0, multiplier: 1 });
  }

  type Cand = { id: string; oi: number; oiCh1h: number | null; oiCh24h: number | null; funding: number | null; volume: number | null; price: number; parts: { id: string; oi: number; multiplier: number }[]; name: string; symbol: string };
  const cands: Cand[] = [];
  for (const [id, a] of agg) {
    const oi = a.parts.reduce((s, p) => s + p.oi, 0);
    if (!mintOf.has(id) || oi < MIN_OI) continue;
    // OI-weighted 1 h change across folded parts
    const parts = a.parts;
    const ch = (k: "open_interest_change_percentage_1h" | "open_interest_change_percentage_24h") => {
      const rows = parts.map((p) => ({ p, u: und.data.find((x) => x.id === p.id) })).filter((r) => r.u && r.u[k] != null);
      const z = rows.reduce((s, r) => s + r.p.oi, 0);
      return z ? rows.reduce((s, r) => s + (r.u![k] as number) * r.p.oi, 0) / z : null;
    };
    const parent = und.data.find((x) => x.id === id) ?? a.u;
    cands.push({ id, oi, oiCh1h: ch("open_interest_change_percentage_1h"), oiCh24h: ch("open_interest_change_percentage_24h"), funding: parent.funding_rate, volume: parent.total_volume, price: parent.current_price, parts, name: parent.name, symbol: parent.symbol.toUpperCase() });
  }
  cands.sort((a, b) => b.oi - a.oi);
  log(`underlyings ${und.data.length}, with a Solana mint and OI ≥ $1M: ${cands.length}`);

  // 2. native vs bridged, and pools
  const excluded: { id: string; symbol: string; oi: number; reason: string }[] = [];
  const markets: (Cand & { mint: string; image: string; pools: { address: string; name: string; dex: string; type: string; reserveUsd: number; vol24: number }[] })[] = [];
  for (const c of cands.slice(0, limit)) {
    const coin = await cgApi.coin(c.id);
    const native = c.id === "solana" || coin.data.asset_platform_id === "solana";
    if (!native) {
      excluded.push({ id: c.id, symbol: c.symbol, oi: c.oi, reason: `bridged: home chain ${coin.data.asset_platform_id ?? "own L1"}, spot is not on Solana` });
      continue;
    }
    const mint = mintOf.get(c.id)!;
    const pr = await cgApi.solanaPools(mint);
    const pools = pr.data.data
      .map((p) => ({ address: p.attributes.address, name: p.attributes.name, dex: p.relationships.dex.data.id, type: poolType(p.relationships.dex.data.id), reserveUsd: Number(p.attributes.reserve_in_usd) || 0, vol24: Number(p.attributes.volume_usd?.h24) || 0 }))
      .sort((a, b) => b.reserveUsd - a.reserveUsd)
      .slice(0, 10);
    if (!pools.length || pools[0].reserveUsd < MIN_POOL) {
      excluded.push({ id: c.id, symbol: c.symbol, oi: c.oi, reason: `no Solana pool with ≥ $50k reserve (largest $${Math.round(pools[0]?.reserveUsd ?? 0).toLocaleString()})` });
      continue;
    }
    markets.push({ ...c, mint, image: coin.data.image?.small ?? "", pools });
  }
  log(`native Solana markets: ${markets.length}; excluded ${excluded.length}`);
  const ids = new Set(markets.map((m) => m.id));

  // 3. per-venue fuel
  const venueRows = new Map<string, { id: string; name: string; oi: number; maxLev: number | null; solana: boolean; funding: number | null; symbols: string[] }[]>();
  const venueAt: Record<string, number> = {};
  const hlCgOi = new Map<string, number>();
  for (const v of VENUES) {
    try {
      const r = await cgApi.exchangeTickers(v.id);
      venueAt[v.id] = r.fetchedAt;
      for (const t of r.data.tickers) {
        if (t.contract_type !== "perpetual" || t.expired_at) continue;
        const { coin, fold } = venueCoin(t);
        if (fold && coin && ids.has(coin) && !foldLog.includes(`${v.name} ${fold}`)) foldLog.push(`${v.name} ${fold}`);
        if (v.id === "hyperliquid" && t.base) hlCgOi.set(t.base.toUpperCase(), (hlCgOi.get(t.base.toUpperCase()) ?? 0) + (t.open_interest_usd ?? 0));
        if (!coin || !ids.has(coin)) continue;
        const rows = venueRows.get(coin) ?? [];
        let row = rows.find((x) => x.id === v.id);
        if (!row) rows.push((row = { id: v.id, name: v.name, oi: 0, maxLev: null, solana: v.solana, funding: null, symbols: [] }));
        row.oi += t.open_interest_usd ?? 0;
        row.symbols.push(t.symbol);
        if (row.funding == null && t.funding_rate != null) row.funding = t.funding_rate;
        venueRows.set(coin, rows);
      }
    } catch (e) {
      log(`venue ${v.id} failed: ${(e as Error).message}`);
    }
  }

  // 4. Hyperliquid context: OI, leverage cap, mark, and the OI convention check
  const [meta, ctxs] = (await hlApi.metaAndCtxs()).data;
  const hlAt = Date.now();
  const hlByName = new Map<string, { name: string; maxLev: number; oiApiUsd: number; markPx: number; oraclePx: number; funding: number; impactPxs: string[] | null; dayNtlVlm: number }>();
  meta.universe.forEach((a, i) => {
    const c = ctxs[i];
    if (!c || a.isDelisted) return;
    hlByName.set(a.name.toUpperCase(), { name: a.name, maxLev: a.maxLeverage, oiApiUsd: Number(c.openInterest) * Number(c.markPx), markPx: Number(c.markPx), oraclePx: Number(c.oraclePx), funding: Number(c.funding), impactPxs: c.impactPxs, dayNtlVlm: Number(c.dayNtlVlm) });
  });
  const ratios: number[] = [];
  for (const [name, h] of hlByName) {
    const cgv = hlCgOi.get(name);
    if (cgv && cgv > 50_000 && h.oiApiUsd > 50_000) ratios.push(h.oiApiUsd / cgv);
  }
  ratios.sort((a, b) => a - b);
  const q = (p: number) => ratios[Math.min(ratios.length - 1, Math.floor(p * ratios.length))];
  const hlConvention = { n: ratios.length, median: q(0.5), p10: q(0.1), p90: q(0.9), at: hlAt };
  log(`HL API OI ÷ Coingecko HL OI: median ${hlConvention.median?.toFixed(3)} (p10 ${hlConvention.p10?.toFixed(3)}, p90 ${hlConvention.p90?.toFixed(3)}, n=${ratios.length})`);

  // 5. per market inputs
  const venueNames = oracle.venues.map((v) => v.id);
  for (const m of markets) {
    const venues = venueRows.get(m.id) ?? [];
    const hlRow = venues.find((v) => v.id === "hyperliquid");
    const hlSym = hlRow ? hlRow.symbols[0].replace(/-USD.*$/, "").toUpperCase() : m.symbol;
    const h = hlByName.get(hlSym);
    if (hlRow && h) hlRow.maxLev = h.maxLev;

    const depth = await cgApi.depthTickers(m.id, venueNames);
    const dv = depth.data.tickers
      .filter((t) => !t.is_anomaly && !t.is_stale && venueNames.includes(t.market.identifier))
      .map((t) => ({ id: t.market.identifier, name: t.market.name, pair: `${t.base}/${t.target}`, up: t.cost_to_move_up_usd ?? 0, down: t.cost_to_move_down_usd ?? 0, volumeUsd: t.converted_volume?.usd ?? 0, spreadPct: t.bid_ask_spread_percentage, lastFetch: t.last_fetch_at }));
    // days=14 returns hourly points: 7 d (Central), 3 d (Hot) and 14 d (Cautious) entry windows
    const chart14 = await cgApiChart14(m.id);

    let book = null as null | { mid: number; up: [number, number][]; down: [number, number][]; at: number };
    if (h) {
      try {
        const fine = (await hlApi.l2Book(h.name)).data;
        const coarse = (await hlApi.l2Book(h.name, 3)).data;
        const bid = Number(fine.levels[0][0]?.px);
        const ask = Number(fine.levels[1][0]?.px);
        const mid = (bid + ask) / 2;
        book = { mid, up: mergeBooks(bookCurve(fine.levels[1], mid, "up"), bookCurve(coarse.levels[1], mid, "up")), down: mergeBooks(bookCurve(fine.levels[0], mid, "down"), bookCurve(coarse.levels[0], mid, "down")), at: fine.time };
      } catch (e) {
        log(`l2Book ${h.name} failed: ${(e as Error).message}`);
      }
    }
    let mintInfo = null;
    try {
      mintInfo = m.id === "solana" ? { decimals: 9, mintAuthority: null, freezeAuthority: null, supply: "0", program: "native" } : await solanaApi.mintInfo(m.mint);
    } catch (e) {
      log(`mint ${m.symbol} rpc failed: ${(e as Error).message}`);
    }
    const src = chart14;
    await store.putJSON(`inputs/${m.id}.json`, {
      coin: m.id, symbol: m.symbol, name: m.name, image: m.image, mint: m.mint, mintInfo,
      underlying: { oi: m.oi, oiCh1h: m.oiCh1h, oiCh24h: m.oiCh24h, funding: m.funding, volume: m.volume, price: m.price, parts: m.parts, at: und.fetchedAt },
      venues: venues.sort((a, b) => b.oi - a.oi), venuesAt: Math.min(...Object.values(venueAt)),
      depth: { venues: dv, up: dv.reduce((s, v) => s + v.up, 0), down: dv.reduce((s, v) => s + v.down, 0), at: depth.fetchedAt },
      pools: m.pools, poolsAt: Date.now(),
      chart: src ? { prices: src.prices, vols: src.total_volumes } : null, chartAt: Date.now(),
      hl: h ? { coin: h.name, maxLev: h.maxLev, oiApiUsd: h.oiApiUsd, oiCgUsd: hlRow?.oi ?? null, markPx: h.markPx, oraclePx: h.oraclePx, funding: h.funding, impactPxs: h.impactPxs, dayNtlVlm: h.dayNtlVlm, at: hlAt } : null,
      book,
    });
    log(`${m.symbol.padEnd(9)} OI $${(m.oi / 1e6).toFixed(1)}M  venues ${venues.length}  oracle ±2% $${Math.round(dv.reduce((s, v) => s + v.up, 0) / 1e3)}k/$${Math.round(dv.reduce((s, v) => s + v.down, 0) / 1e3)}k  pool $${Math.round(m.pools[0].reserveUsd / 1e3)}k ${m.pools[0].dex}  HL ${h ? h.name + " " + h.maxLev + "x" : "-"}`);
  }

  await store.putJSON("universe/latest.json", {
    at: Date.now(), startedAt: t0,
    markets: markets.map((m) => ({ id: m.id, symbol: m.symbol, name: m.name, mint: m.mint, image: m.image, oi: m.oi })),
    excluded, folds: foldLog, hlConvention,
    rules: { minOi: MIN_OI, minPoolReserve: MIN_POOL, native: "asset_platform_id == solana (or SOL itself)" },
  });
  await flushLedger();
  log(`scan done in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

async function cgApiChart14(id: string) {
  try {
    const { cg, HOUR } = await import("../src/lib/sources/cg");
    const r = await cg<{ prices: [number, number][]; total_volumes: [number, number][] }>(`/coins/${id}/market_chart?vs_currency=usd&days=14`, 5 * HOUR);
    return r.data;
  } catch {
    return null;
  }
}

main().catch(async (e) => {
  console.error(e);
  await flushLedger();
  process.exit(1);
});
