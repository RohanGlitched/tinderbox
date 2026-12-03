// The data pipeline, split into the jobs the hosted worker schedules (worker/daemon.ts) and that
// `npm run scan` runs end to end:
//   refreshUnderlyings  every 5 min   1 Coingecko call   aggregate OI, OI change, funding, price per coin
//   refreshVenues       every 15 min  10 calls + HL      per-venue OI, Hyperliquid context
//   refreshDepth        every 2 h     ~60 calls          universe, oracle-venue depth, Solana pools, entry prices, HL book
//   (ladders.ts)        every 2 h     0 Coingecko calls  Jupiter quote ladders
// Each job patches data/store (or the GCS bucket) in place; worker/rate.ts turns the stored inputs
// into the board and makes no network calls.
import { OI_OWN_MAX_AGE_MS, DRIFT_IN_RATING, DRIFT_MIN_OI } from "../src/lib/model/params";
import { driftOiUsd, type DriftSnapshot } from "../src/lib/sources/drift";
import { log } from "./env";
import folds from "../data/symbol-folds.json";
import oracle from "../data/oracle-venues.json";
import { cgApi, cg, HOUR, type DxTicker, type SpotTicker, type Underlying } from "../src/lib/sources/cg";
import { hlApi, type HlLevel } from "../src/lib/sources/hl";
import { solanaApi } from "../src/lib/sources/solana";
import { getStore } from "../src/lib/store";
import { poolType } from "../src/lib/model/poolmath";
import type { StoredInputs } from "../src/lib/build";
import { dexFamily, matchPools, PLATFORM_NETWORK, type DexLeg } from "../src/lib/dexlegs";

export const MIN_OI = 1_000_000;
export const MIN_POOL = 50_000;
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
  // v1.4: three more venues that hold open interest on the rated markets (KuCoin Futures is Coingecko's "kumex")
  { id: "kumex", name: "KuCoin Futures", solana: false },
  { id: "aster", name: "Aster", solana: false },
  { id: "bitunix_futures", name: "Bitunix", solana: false },
];
// case-file tokens are always checked, even when they fall outside the top 250 by OI
/** v1.7: reference anchors rated outside the ranking ("what Low looks like"): no Solana pool and no Jupiter ladder, so only the exchange books and the perp books set them */
export const ANCHORS = ["bitcoin", "ethereum"];
const ALWAYS = ["popcat", "jelly-my-jelly", "fartcoin", "dogwifcoin", "bonk", "1000bonk"];

const UFOLD = folds.underlyings as Record<string, { parent: string; multiplier: number }>;
const VFOLD = folds.venueSymbols as Record<string, { parent: string; multiplier: number }>;

export type Part = { id: string; oi: number; multiplier: number };
export type Universe = {
  at: number; startedAt: number;
  markets: { id: string; symbol: string; name: string; mint: string; image: string; oi: number; /** v1.7: a reference anchor (BTC, ETH): rated by the same function, outside the ranking, the counts, the hero and the Merkle root */ anchor?: boolean }[];
  excluded: { id: string; symbol: string; oi: number; reason: string }[];
  folds: string[];
  hlConvention: { n: number; median: number; p10: number; p90: number; at: number };
  rules: Record<string, string | number>;
};
type UniPool = StoredInputs["pools"];
type VenueRow = StoredInputs["venues"][number];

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

type Agg = { id: string; name: string; symbol: string; oi: number; oiCh1h: number | null; oiCh24h: number | null; funding: number | null; volume: number | null; price: number; parts: Part[] };

/** Roll underlyings up to their parent coin (1000bonk → bonk) with OI-weighted change figures. */
function rollUp(rows: Underlying[], known: Set<string>) {
  const byId = new Map(rows.map((u) => [u.id, u]));
  const groups = new Map<string, { parts: Part[] }>();
  const foldLog: string[] = [];
  for (const u of rows) {
    const f = foldUnderlyingId(u.id, known);
    const id = f ? f.parent : u.id;
    if (f) foldLog.push(`underlying ${u.id} ($${((u.open_interest ?? 0) / 1e6).toFixed(1)}M) → ${f.parent} ×${f.multiplier}`);
    const g = groups.get(id) ?? { parts: [] };
    g.parts.push({ id: u.id, oi: u.open_interest ?? 0, multiplier: f?.multiplier ?? 1 });
    groups.set(id, g);
  }
  return { groups, byId, foldLog };
}
function aggOf(id: string, parts: Part[], byId: Map<string, Underlying>): Agg | null {
  const parent = byId.get(id) ?? byId.get(parts[0].id);
  if (!parent) return null;
  const oi = parts.reduce((s, p) => s + p.oi, 0);
  const ch = (k: "open_interest_change_percentage_1h" | "open_interest_change_percentage_24h") => {
    const rs = parts.map((p) => ({ p, u: byId.get(p.id) })).filter((r) => r.u && r.u[k] != null);
    const z = rs.reduce((s, r) => s + r.p.oi, 0);
    return z ? rs.reduce((s, r) => s + (r.u![k] as number) * r.p.oi, 0) / z : null;
  };
  return { id, name: parent.name, symbol: parent.symbol.toUpperCase(), oi, oiCh1h: ch("open_interest_change_percentage_1h"), oiCh24h: ch("open_interest_change_percentage_24h"), funding: parent.funding_rate, volume: parent.total_volume, price: parent.current_price, parts };
}

// ------------------------------------------------------------------------------------------
// 5 min: aggregate fuel and the sample series the forward test is scored on
// ------------------------------------------------------------------------------------------
export async function refreshUnderlyings() {
  const store = getStore();
  const uni = await store.getJSON<Universe>("universe/latest.json");
  if (!uni) throw new Error("no universe yet: run the 2-hour job first");
  const inputs = await Promise.all(uni.markets.map((m) => store.getJSON<StoredInputs>(`inputs/${m.id}.json`)));
  const ids = new Set<string>();
  for (const s of inputs) if (s) for (const p of s.underlying.parts) ids.add(p.id), ids.add(s.coin);
  const r = await cgApi.underlyingsFresh([...ids]);
  const byId = new Map(r.data.map((u) => [u.id, u]));
  const rows: [string, number, number, number | null, number | null, number | null][] = [];
  for (const s of inputs) {
    if (!s) continue;
    const parts = s.underlying.parts.map((p) => ({ ...p, oi: byId.get(p.id)?.open_interest ?? 0 }));
    if (!parts.some((p) => byId.has(p.id))) continue;
    const a = aggOf(s.coin, parts, byId);
    if (!a) continue;
    s.underlying = { oi: a.oi, oiCh1h: a.oiCh1h, oiCh24h: a.oiCh24h, funding: a.funding, volume: a.volume, price: a.price, parts: a.parts, at: r.fetchedAt };
    await store.putJSON(`inputs/${s.coin}.json`, s);
    rows.push([s.coin, a.price, Math.round(a.oi), a.oiCh1h, a.oiCh24h, a.funding]);
  }
  const day = new Date(r.fetchedAt).toISOString().slice(0, 10);
  // one line per 5-minute sample: what the pre-registered flare-up detector reads
  await store.appendLine(`samples/${day}.jsonl`, { t: r.fetchedAt, rows });
  log(`underlyings: ${rows.length} markets updated${r.cached ? " (cached)" : ""}`);
  return rows.length;
}

// ------------------------------------------------------------------------------------------
// 15 min: per-venue OI and the Hyperliquid context
// ------------------------------------------------------------------------------------------
async function fetchVenues(ids: Set<string>, foldLog: string[]) {
  const venueRows = new Map<string, VenueRow[]>();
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
        // v1.5: the venue's last and index price (for the reference-price median); a folded underlying (1000BONK) is quoted per 1000 tokens, so it is left out
        if (!fold) {
          const px = Number(t.price);
          if (row.px == null && px > 0) row.px = px;
          if (row.idx == null && t.index != null && Number(t.index) > 0) row.idx = Number(t.index);
        }
        if (row.funding == null && t.funding_rate != null) row.funding = t.funding_rate;
        venueRows.set(coin, rows);
      }
    } catch (e) {
      log(`venue ${v.id} failed: ${(e as Error).message}`);
    }
  }
  return { venueRows, venueAt, hlCgOi };
}

type HlRow = { name: string; maxLev: number; oiApiUsd: number; markPx: number; oraclePx: number; funding: number; impactPxs: string[] | null; dayNtlVlm: number };
async function fetchHl(hlCgOi: Map<string, number>) {
  const [meta, ctxs] = (await hlApi.metaAndCtxs()).data;
  const at = Date.now();
  const byName = new Map<string, HlRow>();
  meta.universe.forEach((a, i) => {
    const c = ctxs[i];
    if (!c || a.isDelisted) return;
    byName.set(a.name.toUpperCase(), { name: a.name, maxLev: a.maxLeverage, oiApiUsd: Number(c.openInterest) * Number(c.markPx), markPx: Number(c.markPx), oraclePx: Number(c.oraclePx), funding: Number(c.funding), impactPxs: c.impactPxs, dayNtlVlm: Number(c.dayNtlVlm) });
  });
  const ratios: number[] = [];
  for (const [name, h] of byName) {
    const cgv = hlCgOi.get(name);
    if (cgv && cgv > 50_000 && h.oiApiUsd > 50_000) ratios.push(h.oiApiUsd / cgv);
  }
  ratios.sort((a, b) => a - b);
  const q = (p: number) => ratios[Math.min(ratios.length - 1, Math.floor(p * ratios.length))];
  return { byName, at, convention: { n: ratios.length, median: q(0.5), p10: q(0.1), p90: q(0.9), at } };
}

function hlSymbolFor(venues: VenueRow[], symbol: string) {
  const hlRow = venues.find((v) => v.id === "hyperliquid");
  return { hlRow, sym: hlRow ? hlRow.symbols[0].replace(/-USD.*$/, "").toUpperCase() : symbol };
}

/**
 * v1.5: price the off-Solana DEX constituents of a market's venue indexes (PancakeSwap v3 on BSC is 31% of Binance's SOON index) from Coingecko's onchain
 * pools: for each network the coin has a contract on, the pools of that token, filtered to the constituent's DEX family and summed. One call per network.
 * A leg already priced less than 3 hours ago is kept, so the 2-hour job does not spend calls twice.
 */
export async function dexLegsFor(coin: string, index: StoredInputs["index"], platforms: Record<string, string> | undefined, prev: DexLeg[] | null): Promise<DexLeg[] | null> {
  const names = new Map<string, NonNullable<ReturnType<typeof dexFamily>>>();
  for (const x of index ?? []) for (const c of x.constituents) { const f = dexFamily(c.exchange); if (f) names.set(c.exchange, f); }
  if (!names.size) return prev && prev.length ? prev : null;
  const out: DexLeg[] = [];
  for (const [exchange, fam] of names) {
    const old = prev?.find((d) => d.exchange === exchange);
    if (old && Date.now() - old.at < 3 * HOUR) { out.push(old); continue; }
    let best: DexLeg | null = null;
    for (const [plat, addr] of Object.entries(platforms ?? {})) {
      const net = PLATFORM_NETWORK[plat];
      if (!net || !addr) continue;
      try {
        const r = await cgApi.tokenPools(net, addr);
        const pools = (r.data.data ?? []).map((p) => ({ address: p.attributes.address, dex: p.relationships.dex.data.id, name: p.attributes.name, reserveUsd: Number(p.attributes.reserve_in_usd) || 0, volume24h: Number(p.attributes.volume_usd?.h24) || 0 }));
        const hit = matchPools(pools, fam);
        const reserve = hit.reduce((a, p) => a + p.reserveUsd, 0);
        if (reserve > 0 && (!best || reserve > best.reserveUsd)) best = { exchange, label: fam.label, network: net, token: addr, reserveUsd: reserve, volume24h: hit.reduce((a, p) => a + p.volume24h, 0), pools: hit.sort((a, b) => b.reserveUsd - a.reserveUsd).slice(0, 5), at: Date.now() };
      } catch (e) {
        log(`dex leg ${coin} ${exchange} ${net}: ${(e as Error).message}`);
      }
    }
    if (best) out.push(best);
    else if (old) out.push(old);
  }
  return out.length ? out : null;
}

export async function refreshVenues() {
  const store = getStore();
  const uni = await store.getJSON<Universe>("universe/latest.json");
  if (!uni) throw new Error("no universe yet: run the 2-hour job first");
  const ids = new Set(uni.markets.map((m) => m.id));
  const foldLog = [...uni.folds];
  const { venueRows, venueAt, hlCgOi } = await fetchVenues(ids, foldLog);
  const hl = await fetchHl(hlCgOi);
  const failed = VENUES.filter((v) => !(v.id in venueAt)).map((v) => v.id);
  let n = 0;
  for (const m of uni.markets) {
    const s = await store.getJSON<StoredInputs>(`inputs/${m.id}.json`);
    if (!s) continue;
    const venues = (venueRows.get(m.id) ?? []).sort((a, b) => b.oi - a.oi);
    // a venue that failed this round keeps its previous row (and the older timestamp says so)
    for (const prev of s.venues) if (failed.includes(prev.id) && !venues.some((v) => v.id === prev.id)) venues.push(prev);
    // a published leverage cap read by the micro job survives the 15-minute rebuild of the rows
    for (const v of venues) if (v.maxLev == null) v.maxLev = s.venues.find((p) => p.id === v.id)?.maxLev ?? null;
    // v1.7: an exchange's own open interest read by the fast job (under 20 minutes old) survives the rebuild and still replaces the aggregator's figure
    for (const v of venues) {
      const o = s.venues.find((p) => p.id === v.id)?.oiOwn;
      if (o && Date.now() - o.at < OI_OWN_MAX_AGE_MS) (v.oiCg = v.oi, v.oiOwn = o, v.oi = o.usd);
    }
    const { hlRow, sym } = hlSymbolFor(venues, s.symbol);
    const h = hl.byName.get(sym);
    if (hlRow && h) hlRow.maxLev = h.maxLev;
    // v1.4: Jupiter Perps (Solana-native) open interest for the markets the pool lists (SOL); one-sided OI = the mean of the long and short sides
    const jp = (await store.getJSON<{ at: number; markets: { symbol: string; long: { oiUsd: number }; short: { oiUsd: number } }[] }>("solana/jupperps.json"));
    const jm = jp?.markets.find((x) => x.symbol.toUpperCase() === s.symbol.toUpperCase());
    if (jp && jm && Date.now() - jp.at < 6 * 3600_000) {
      venues.push({ id: "jupiter_perps", name: "Jupiter Perps", oi: (jm.long.oiUsd + jm.short.oiUsd) / 2, maxLev: 500, solana: true, funding: null, symbols: [jm.symbol + "-PERP"] });
      s.jupiterPerps = { longOi: jm.long.oiUsd, shortOi: jm.short.oiUsd, at: jp.at };
    } else s.jupiterPerps = null;
    // v1.8: Drift (Solana-native, read on-chain): one row when the market is on Drift, its decode verified and the open interest is not dust
    const dr = await store.getJSON<DriftSnapshot>("solana/drift.json");
    const dm = dr && Date.now() - dr.at < 6 * 3600_000 ? dr.markets.find((x) => x.symbol === s.symbol.toUpperCase() && x.status === 1) : undefined;
    s.drift = dm ? { name: dm.name, long: dm.long, short: dm.short, mult: dm.mult, maxLev: dm.maxLev, verified: dm.verified, at: dr!.at, slot: dr!.slot } : null;
    if (dm && dm.verified && DRIFT_IN_RATING) {
      const oi = driftOiUsd(dm, s.underlying.price);
      if (oi >= DRIFT_MIN_OI) venues.push({ id: "drift", name: "Drift", oi, maxLev: dm.maxLev || 20, solana: true, funding: null, symbols: [dm.name] });
    }
    s.venues = venues;
    s.venuesAt = failed.length ? Math.min(s.venuesAt, ...Object.values(venueAt)) : Math.min(...Object.values(venueAt));
    s.hl = h ? { coin: h.name, maxLev: h.maxLev, oiApiUsd: h.oiApiUsd, oiCgUsd: hlRow?.oi ?? null, markPx: h.markPx, oraclePx: h.oraclePx, funding: h.funding, impactPxs: h.impactPxs, dayNtlVlm: h.dayNtlVlm, at: hl.at } : null;
    await store.putJSON(`inputs/${m.id}.json`, s);
    n++;
  }
  await store.putJSON("universe/latest.json", { ...uni, hlConvention: hl.convention, folds: foldLog });
  log(`venues: ${n} markets; HL API ÷ Coingecko median ${hl.convention.median?.toFixed(3)} (n=${hl.convention.n})${failed.length ? "; failed: " + failed.join(",") : ""}`);
}

// ------------------------------------------------------------------------------------------
// 2 h: universe, oracle-venue depth, Solana pools, entry prices, Hyperliquid book
// ------------------------------------------------------------------------------------------
export async function refreshDepth(opts: { limit?: number } = {}) {
  const store = getStore();
  const t0 = Date.now();
  const limit = opts.limit ?? 999;

  const und = await cgApi.underlyingsTop();
  const missing = [...ALWAYS, ...ANCHORS].filter((id) => !und.data.some((u) => u.id === id));
  const all = [...und.data];
  if (missing.length) all.push(...(await cgApi.underlyings(missing)).data);
  const list = await cgApi.coinsList();
  const mintOf = new Map<string, string>();
  for (const c of list.data) if (c.platforms?.solana) mintOf.set(c.id, c.platforms.solana);
  mintOf.set("solana", WSOL);
  const known = new Set(list.data.map((c) => c.id));
  const platOf = new Map<string, Record<string, string>>();
  for (const c of list.data) if (c.platforms && Object.keys(c.platforms).length) platOf.set(c.id, c.platforms);

  const { groups, byId, foldLog } = rollUp(all, known);
  // folded coins whose parent is outside the top 250 still need the parent's own row
  const missingParents = [...groups.entries()].filter(([id, g]) => g.parts.every((p) => p.id !== id) && !byId.has(id)).map(([id]) => id);
  if (missingParents.length) {
    const extra = await cgApi.underlyings(missingParents);
    for (const u of extra.data) {
      byId.set(u.id, u);
      groups.get(u.id)?.parts.push({ id: u.id, oi: u.open_interest ?? 0, multiplier: 1 });
    }
  }
  const cands: Agg[] = [];
  for (const [id, g] of groups) {
    if (!mintOf.has(id)) continue;
    const a = aggOf(id, g.parts, byId);
    if (a && a.oi >= MIN_OI) cands.push(a);
  }
  cands.sort((a, b) => b.oi - a.oi);
  log(`underlyings ${all.length}, with a Solana mint and OI ≥ $1M: ${cands.length}`);

  const excluded: Universe["excluded"] = [];
  const markets: (Agg & { mint: string; image: string; pools: UniPool; dropped: UniPool; float: StoredInputs["float"] })[] = [];
  for (const c of cands.slice(0, limit)) {
    const coin = await cgApi.coinMarket(c.id);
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
    const sane = saneReserves(pools);
    if (!sane.pools.length || sane.pools[0].reserveUsd < MIN_POOL) {
      excluded.push({ id: c.id, symbol: c.symbol, oi: c.oi, reason: `no Solana pool with ≥ $50k reserve (largest $${Math.round(pools[0]?.reserveUsd ?? 0).toLocaleString()})` });
      continue;
    }
    const md = coin.data.market_data;
    const float = { marketCap: md?.market_cap?.usd ?? null, fdv: md?.fully_diluted_valuation?.usd ?? null, circulating: md?.circulating_supply ?? null, volume24h: md?.total_volume?.usd ?? null, at: coin.fetchedAt };
    markets.push({ ...c, mint, image: coin.data.image?.small ?? "", pools: sane.pools, dropped: sane.dropped, float });
  }
  // v1.7: the reference anchors (no Solana pool needed): one coin-detail call each for the float
  const anchorIds = new Set<string>();
  for (const id of ANCHORS) {
    const g = groups.get(id);
    const a = g ? aggOf(id, g.parts, byId) : null;
    if (!a) { log(`anchor ${id}: no underlying row`); continue; }
    const coin = await cgApi.coinMarket(id);
    const md = coin.data.market_data;
    const float = { marketCap: md?.market_cap?.usd ?? null, fdv: md?.fully_diluted_valuation?.usd ?? null, circulating: md?.circulating_supply ?? null, volume24h: md?.total_volume?.usd ?? null, at: coin.fetchedAt } as StoredInputs["float"];
    markets.push({ ...a, mint: "", image: coin.data.image?.small ?? "", pools: [], dropped: [], float });
    anchorIds.add(id);
  }
  log(`native Solana markets: ${markets.length}; excluded ${excluded.length}`);
  const ids = new Set(markets.map((m) => m.id));

  // venues for this universe (cached by the 15-minute job, so usually no calls), and HL context
  const prevUni = await store.getJSON<Universe>("universe/latest.json");
  const { venueRows, venueAt, hlCgOi } = await fetchVenues(ids, foldLog);
  const hl = await fetchHl(hlCgOi);
  log(`HL API OI ÷ Coingecko HL OI: median ${hl.convention.median?.toFixed(3)} (n=${hl.convention.n})`);

  const venueNames = oracle.venues.map((v) => v.id);
  const trust = new Map<string, number>();
  for (const pg of [1, 2]) for (const e of (await cgApi.exchanges(pg)).data) if (e.trust_score != null) trust.set(e.id, e.trust_score);
  for (const m of markets) {
    const venues = (venueRows.get(m.id) ?? []).sort((a, b) => b.oi - a.oi);
    { const old = await store.getJSON<StoredInputs>(`inputs/${m.id}.json`); for (const v of venues) if (v.maxLev == null) v.maxLev = old?.venues.find((p) => p.id === v.id)?.maxLev ?? null; }
    const { hlRow, sym } = hlSymbolFor(venues, m.symbol);
    const h = hl.byName.get(sym);
    if (hlRow && h) hlRow.maxLev = h.maxLev;

    const depth = await cgApi.depthAll(m.id);
    const dd = depthSet(depth.data.tickers, m.id, m.symbol, venueNames, trust);
    const dv = dd.venues;
    // days=14 returns hourly points: 7 d (Central), 3 d (Hot) and 14 d (Cautious) entry windows
    let chart: { prices: [number, number][]; total_volumes: [number, number][] } | null = null;
    let chartAt = 0;
    try {
      const r = await cgApi.chart14(m.id);
      chart = r.data;
      chartAt = r.fetchedAt;
    } catch (e) {
      log(`chart ${m.symbol} failed: ${(e as Error).message}`);
    }
    const prev = await store.getJSON<StoredInputs>(`inputs/${m.id}.json`);
    // v1.6: keep each exchange's own-book read (worker/micro.ts) across the Coingecko depth refresh
    for (const v of dv) { const o = prev?.depth?.venues?.find((p) => p.id === v.id && p.pair === v.pair)?.own; if (o) v.own = o; }
    const dexLegs = await dexLegsFor(m.id, prev?.index, platOf.get(m.id), prev?.dexLegs ?? null);
    if (!chart && prev?.chart) {
      chart = { prices: prev.chart.prices, total_volumes: prev.chart.vols };
      chartAt = prev.chartAt;
    }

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
    let mintInfo = prev?.mintInfo ?? null;
    try {
      mintInfo = anchorIds.has(m.id) ? null : m.id === "solana" ? { decimals: 9, mintAuthority: null, freezeAuthority: null, supply: "0", program: "native" } : (await solanaApi.mintInfo(m.mint)) ?? mintInfo;
    } catch (e) {
      log(`mint ${m.symbol} rpc failed (kept the previous value): ${(e as Error).message}`);
    }
    const stored: StoredInputs & { poolsDropped: UniPool } = {
      coin: m.id, symbol: m.symbol, name: m.name, image: m.image, mint: m.mint, mintInfo,
      underlying: { oi: m.oi, oiCh1h: m.oiCh1h, oiCh24h: m.oiCh24h, funding: m.funding, volume: m.volume, price: m.price, parts: m.parts, at: und.fetchedAt },
      venues, venuesAt: Math.min(...Object.values(venueAt)),
      depth: { venues: dv, up: dd.up, down: dd.down, at: depth.fetchedAt, oracleUp: dd.oracleUp, oracleDown: dd.oracleDown, rawUp: dd.rawUp, rawDown: dd.rawDown, liquidUp: dd.liquidUp, liquidDown: dd.liquidDown, listed: dd.listed, usable: dd.usable, duplicates: dd.duplicates, binanceSpot: dd.binanceSpot },
      pools: m.pools, poolsDropped: m.dropped, poolsAt: Date.now(),
      chart: chart ? { prices: chart.prices, vols: chart.total_volumes } : null, chartAt,
      hl: h ? { coin: h.name, maxLev: h.maxLev, oiApiUsd: h.oiApiUsd, oiCgUsd: hlRow?.oi ?? null, markPx: h.markPx, oraclePx: h.oraclePx, funding: h.funding, impactPxs: h.impactPxs, dayNtlVlm: h.dayNtlVlm, at: hl.at } : null,
      book,
      perp: prev?.perp ?? null, ls: prev?.ls ?? null, index: prev?.index ?? null, dexLegs, float: m.float ?? prev?.float ?? null,
    };
    await store.putJSON(`inputs/${m.id}.json`, stored);
    log(`${m.symbol.padEnd(9)} OI $${(m.oi / 1e6).toFixed(1)}M  venues ${venues.length}  oracle ±2% $${Math.round(stored.depth.up / 1e3)}k/$${Math.round(stored.depth.down / 1e3)}k  pool $${Math.round((m.pools[0]?.reserveUsd ?? 0) / 1e3)}k ${(m.pools[0]?.dex ?? "-")}  HL ${h ? h.name + " " + h.maxLev + "x" : "-"}`);
  }

  const uni: Universe = {
    at: Date.now(), startedAt: t0,
    markets: markets.map((m) => ({ id: m.id, symbol: m.symbol, name: m.name, mint: m.mint, image: m.image, oi: m.oi, ...(anchorIds.has(m.id) ? { anchor: true } : {}) })),
    excluded, folds: foldLog, hlConvention: hl.convention,
    rules: { minOi: MIN_OI, minPoolReserve: MIN_POOL, native: "asset_platform_id == solana (or SOL itself)", poolSanity: "a pool with a reserve of 20M dollars or more and a 24 h volume under 0.1% of it is dropped as a phantom reserve" },
  };
  await store.putJSON("universe/latest.json", uni);
  if (prevUni) {
    const gone = prevUni.markets.filter((p) => !ids.has(p.id)).map((p) => p.symbol);
    const added = markets.filter((m) => !prevUni.markets.some((p) => p.id === m.id)).map((m) => m.symbol);
    if (gone.length || added.length) log(`universe changed: +[${added.join(",")}] -[${gone.join(",")}]`);
  }
  log(`depth job done in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

/** Venue quality weight from Coingecko's exchange trust score (0 to 10): 9 to 10 count in full, 7 to 8 at 0.6, 5 to 6 at 0.3, lower or unknown at 0.1. */
export function trustWeight(score: number | null | undefined) {
  if (score == null) return 0.1;
  return score >= 9 ? 1 : score >= 7 ? 0.6 : score >= 5 ? 0.3 : 0.1;
}
/** White-label clones of one book (HitBTC, Bitcoin.com, Changelly show the same volume and nearly the same depth). */
const CLONE_GROUP = new Set(["hitbtc", "fmfw", "bitcoin_com", "changelly", "fmfw-io"]);

/**
 * The spot firebreak on centralised venues (v1.3). Every USD-stable spot book Coingecko lists counts, except
 * anomalies, stale books, books under $5k of daily volume and books with no measured cost, and then:
 *  - duplicates are removed: a book whose daily volume equals another listing's (to the nearest $100) with an up-depth
 *    within 10%, and the known white-label group (HitBTC, FMFW, Bitcoin.com, Changelly), counts once (the biggest by volume);
 *  - each remaining book is weighted by its exchange's Coingecko trust score (trustWeight).
 * up/down is the deduplicated, weighted sum (what the rating uses). rawUp/rawDown is the plain sum of every usable book (v1.2),
 * liquidUp/liquidDown the deduplicated books on exchanges with a trust score of 9 or more, oracleUp/oracleDown the
 * Hyperliquid oracle venue set (v1.0). Decentralised pairs are left out: the Solana leg comes from Jupiter.
 */
export function depthSet(tickers: SpotTicker[], coinId: string, symbol: string, oracleIds: string[], trust: Map<string, number> = new Map()) {
  const sym = symbol.toUpperCase();
  const stable = /^(USDT|USDC|USD|FDUSD|TUSD)$/;
  const mine = tickers.filter((t) => (t.coin_id === coinId || t.base.toUpperCase() === sym) && stable.test(t.target.toUpperCase()));
  const seen = new Set<string>();
  const venues: StoredInputs["depth"]["venues"] = [];
  for (const t of mine) {
    const up = t.cost_to_move_up_usd ?? 0, down = t.cost_to_move_down_usd ?? 0;
    const vol = t.converted_volume?.usd ?? 0;
    if (t.is_anomaly || t.is_stale || vol < 5_000 || (up <= 0 && down <= 0)) continue;
    const key = t.market.identifier + "|" + t.target;
    if (seen.has(key)) continue;
    seen.add(key);
    const ts = trust.get(t.market.identifier) ?? null;
    venues.push({ id: t.market.identifier, name: t.market.name, pair: `${t.base}/${t.target}`, up, down, volumeUsd: vol, spreadPct: t.bid_ask_spread_percentage, lastFetch: t.last_fetch_at, oracleSet: oracleIds.includes(t.market.identifier), trust: ts, weight: trustWeight(ts), dupOf: null });
  }
  // duplicates: keep the largest by volume
  const byVol = [...venues].sort((a, b) => b.volumeUsd - a.volumeUsd);
  const kept: typeof venues = [];
  for (const v of byVol) {
    const twin = kept.find((k) => k.id !== v.id && ((Math.abs(k.volumeUsd - v.volumeUsd) <= 100 && Math.abs(k.up - v.up) <= 0.1 * Math.max(k.up, 1)) || (CLONE_GROUP.has(k.id) && CLONE_GROUP.has(v.id))));
    if (twin) {
      v.dupOf = twin.id;
      v.weight = 0;
    } else kept.push(v);
  }
  const sum = (vs: typeof venues, k: "up" | "down", w = false) => vs.reduce((a, v) => a + v[k] * (w ? (v.weight ?? 1) : 1), 0);
  const orc = venues.filter((v) => v.oracleSet);
  const liquid = kept.filter((v) => (v.trust ?? 0) >= 9);
  return {
    venues, up: sum(venues, "up", true), down: sum(venues, "down", true), rawUp: sum(venues, "up"), rawDown: sum(venues, "down"),
    liquidUp: sum(liquid, "up"), liquidDown: sum(liquid, "down"), oracleUp: sum(orc, "up"), oracleDown: sum(orc, "down"),
    listed: mine.length, usable: kept.length, duplicates: venues.length - kept.length, binanceSpot: mine.some((t) => t.market.identifier === "binance"),
  };
}

/**
 * Reserve sanity (the STONK case: two pools on stonkfun reporting 348M and 99M dollars against 8k
 * and 4k of daily volume, next to real pools of under a million). A pool with a reserve of 20M
 * dollars or more that turns over less than 0.1% of it a day is a phantom reserve in the source
 * data: it is dropped before the universe filter and before the model, and the drop is logged and
 * kept on the market.
 */
export function saneReserves(pools: UniPool): { pools: UniPool; dropped: UniPool } {
  const keep: UniPool = [];
  const dropped: UniPool = [];
  for (const p of pools) (p.reserveUsd >= 20e6 && p.reserveUsd > 1000 * Math.max(p.vol24, 1000) ? dropped : keep).push(p);
  keep.sort((a, b) => b.reserveUsd - a.reserveUsd);
  if (dropped.length) log(`reserve sanity: dropped ${dropped.map((p) => `${p.name} on ${p.dex} ($${Math.round(p.reserveUsd / 1e6)}M reserve, $${Math.round(p.vol24 / 1e3)}k volume)`).join("; ")}`);
  return { pools: keep, dropped };
}

export { cg, HOUR };
