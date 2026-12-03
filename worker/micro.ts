// Venue microstructure, every 2 hours with the depth job (no Coingecko calls): perp order books (Gate, Bitget,
// Binance), each venue's index constituents (Binance, Bybit) and measured long/short positioning (Binance, Gate, Bybit).
// Binance and Bybit refuse US cloud addresses, so on the VM those calls fail. They are read instead by a Cloud Run Job in asia-south1
// (deploy/india-micro, every 2 h), which writes micro/india.json; this job tells it what to read (micro/targets.json) and merges
// the result into the stored inputs. A fresh india.json (under 3 h) replaces the direct calls. A failed read keeps the previous stored value
// and is never replaced by a guess.
import { log } from "./env";
import { exch, spotOwn, type PerpBook } from "../src/lib/sources/exch";
import { OWN_MAX_AGE_MS } from "../src/lib/depth";
import { getStore } from "../src/lib/store";
import type { StoredInputs, PerpBookStored } from "../src/lib/build";
import type { StoredLs } from "../src/lib/types";
import type { Universe } from "./pipeline";

const linear = (syms: string[]) => syms.find((x) => /USDT(_UMCBL)?$/.test(x)) ?? null;
const bitgetSym = (x: string) => x.replace(/_UMCBL$/, "");

const tryOr = async <T>(label: string, f: () => Promise<T>): Promise<T | null> => {
  try {
    return await f();
  } catch (e) {
    log(`micro ${label}: ${(e as Error).message.slice(0, 80)}`);
    return null;
  }
};
const store = (b: PerpBook): PerpBookStored => ({ venue: b.venue, symbol: b.symbol, mid: b.mid, up: b.up, down: b.down, reachUp: b.reachUp, reachDown: b.reachDown, at: b.at });

type India = { at: number; coins: Record<string, { books: PerpBookStored[]; spot?: Record<string, { up: number; down: number; reachedUp: boolean; reachedDown: boolean; at: number }>; ls: { topPositionsLong: Record<string, number>; accountsLong: Record<string, number> }; index: { venue: string; constituents: { exchange: string; weight: number }[]; at: number }[]; specs?: Record<string, number> }> };

export async function refreshMicro() {
  const st = getStore();
  const uni = await st.getJSON<Universe>("universe/latest.json");
  if (!uni) throw new Error("no universe yet");
  // what the India job should read: the Binance and Bybit USDT perps of every rated market
  const tg = [];
  for (const m of uni.markets) {
    const s0 = await st.getJSON<StoredInputs>(`inputs/${m.id}.json`);
    if (!s0) continue;
    const sy = (id: string) => linear(s0.venues.find((v) => v.id === id)?.symbols ?? []);
    const spot: { id: string; pair: string }[] = [];
    for (const v of s0.depth?.venues ?? []) if ((v.id === "binance" || v.id === "bybit_spot") && v.pair.includes("/")) spot.push({ id: v.id, pair: v.pair });
    tg.push({ id: m.id, binance: sy("binance_futures"), bybit: sy("bybit"), spot });
  }
  await st.putJSON("micro/targets.json", { at: Date.now(), coins: tg });
  const india = await st.getJSON<India>("micro/india.json");
  const indiaFresh = Boolean(india && Date.now() - india.at < 3 * 3600_000);
  let n = 0, fresh = 0;
  for (const m of uni.markets) {
    const s = await st.getJSON<StoredInputs>(`inputs/${m.id}.json`);
    if (!s) continue;
    const sym = (id: string) => linear(s.venues.find((v) => v.id === id)?.symbols ?? []);
    const ind = indiaFresh ? india!.coins[m.id] : undefined;
    const books = new Map((s.perp?.books ?? []).map((b) => [b.venue, b]));
    const got: [string, Promise<PerpBook | null>][] = [];
    const gs = sym("gate_futures"), bg = sym("bitget_futures"), bn = sym("binance_futures"), bb = sym("bybit");
    if (gs) got.push(["gate_futures", tryOr(`gate ${gs}`, () => exch.gateBook(gs))]);
    if (bg) got.push(["bitget_futures", tryOr(`bitget ${bg}`, () => exch.bitgetBook(bitgetSym(bg)))]);
    if (bn && !indiaFresh) got.push(["binance_futures", tryOr(`binance ${bn}`, () => exch.binanceBook(bn))]);
    if (bb && !indiaFresh) got.push(["bybit", tryOr(`bybit ${bb}`, () => exch.bybitBook(bb))]);
    for (const [id, p] of got) {
      const b = await p;
      if (b) (books.set(id, store(b)), fresh++);
    }
    // measured positioning
    const ls: StoredLs = { at: Date.now(), topPositionsLong: { ...(s.ls?.topPositionsLong ?? {}) }, accountsLong: { ...(s.ls?.accountsLong ?? {}) } };
    let any = false;
    if (bn && !indiaFresh) {
      const r = await tryOr(`binance ls ${bn}`, () => exch.binanceLs(bn));
      if (r && Number.isFinite(r.topPositionsLong)) (ls.topPositionsLong.binance = r.topPositionsLong, ls.accountsLong.binance = r.accountsLong, any = true);
    }
    if (gs) {
      const r = await tryOr(`gate ls ${gs}`, () => exch.gateLs(gs));
      if (r && Number.isFinite(r.topPositionsLong)) (ls.topPositionsLong.gate = r.topPositionsLong, ls.accountsLong.gate = r.accountsLong, any = true);
    }
    if (bb && !indiaFresh) {
      const r = await tryOr(`bybit ls ${bb}`, () => exch.bybitLs(bb));
      if (r && Number.isFinite(r.accountsLong)) (ls.accountsLong.bybit = r.accountsLong, any = true);
    }
    // index constituents
    const idx = new Map((s.index ?? []).map((x) => [x.venue, x]));
    if (bn && !indiaFresh) {
      const c = await tryOr(`binance index ${bn}`, () => exch.binanceIndex(bn));
      if (c?.length) idx.set("Binance", { venue: "Binance", constituents: c, at: Date.now() });
    }
    if (bb && !indiaFresh) {
      const c = await tryOr(`bybit index ${bb}`, () => exch.bybitIndex(bb));
      if (c?.length) idx.set("Bybit", { venue: "Bybit", constituents: c, at: Date.now() });
    }
    if (ind) {
      for (const b of ind.books) (books.set(b.venue, b), fresh++);
      Object.assign(ls.topPositionsLong, ind.ls.topPositionsLong);
      Object.assign(ls.accountsLong, ind.ls.accountsLong);
      for (const x of ind.index) idx.set(x.venue, x);
      if (Object.keys(ind.ls.topPositionsLong).length || Object.keys(ind.ls.accountsLong).length) any = true;
    }
    // v1.4: published maximum leverage per venue (public contract specs), which truncates the leverage mix on that venue
    const spec = async (id: string, f: () => Promise<number | null>) => {
      const row = s.venues.find((v) => v.id === id);
      if (!row) return;
      const v = await tryOr(`${id} spec`, f);
      if (v && v > 0) row.maxLev = v;
    };
    const symOf = (id: string) => s.venues.find((v) => v.id === id)?.symbols[0];
    if (symOf("gate_futures")) await spec("gate_futures", () => exch.gateSpec(symOf("gate_futures")!));
    if (symOf("kumex")) await spec("kumex", () => exch.kucoinSpec(symOf("kumex")!));
    if (symOf("mxc_futures")) await spec("mxc_futures", () => exch.mexcSpec(symOf("mxc_futures")!));
    if (bg) await spec("bitget_futures", () => exch.bitgetSpec(bitgetSym(bg)));
    if (ind?.specs) for (const [id, lev] of Object.entries(ind.specs)) { const row = s.venues.find((v) => v.id === id); if (row && lev > 0) row.maxLev = lev; }
    // Gate's measured liquidations by hour (long_liq_usd, short_liq_usd): the ground truth the forward test compares Q with
    if (gs) {
      const rows = await tryOr(`gate liq ${gs}`, () => exch.gateLiq(gs, 48));
      if (rows?.length) {
        const key = `liq/gate/${m.id}.json`;
        const have = (await st.getJSON<{ t: number; longLiqUsd: number; shortLiqUsd: number; mark: number; oiUsd: number }[]>(key)) ?? [];
        const byT = new Map(have.map((x) => [x.t, x]));
        for (const x of rows) byT.set(x.t, x);
        await st.putJSON(key, [...byT.values()].sort((a, b) => a.t - b.t).slice(-24 * 21));
      }
    }
    // v1.6: each exchange's own public spot book replaces Coingecko's +-2% figure where the exchange answers (Binance and Bybit refuse the VM)
    let ownN = 0;
    for (const v of s.depth.venues ?? []) {
      // Binance and Bybit refuse the VM: their spot books come from the India job (ind.spot), others are read here
      if (v.id === "binance" || v.id === "bybit_spot") {
        const o = ind?.spot?.[`${v.id}:${v.pair}`];
        if (o) (v.own = o, ownN++);
        else v.own = null; // no fresh read for this pair: Coingecko's figure stands (never another pair's book)
        continue;
      }
      const f = spotOwn[v.id];
      if (!f) continue;
      const [base, target] = v.pair.split("/");
      const o = await tryOr(`own book ${v.id} ${v.pair}`, () => f(base, target));
      if (o) (v.own = o, ownN++);
      else if (v.own && Date.now() - v.own.at > OWN_MAX_AGE_MS) v.own = null;
    }
    s.perp = { books: [...books.values()], at: Date.now() };
    s.ls = any || s.ls ? ls : null;
    s.index = [...idx.values()];
    await st.putJSON(`inputs/${m.id}.json`, s);
    n++;
  }
  log(`micro: ${n} markets, ${fresh} fresh perp books`);
}
if (require.main === module) refreshMicro().catch((e) => (console.error(e), process.exit(1)));
