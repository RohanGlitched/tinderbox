// Venue microstructure, every 2 hours with the depth job (no Coingecko calls): perp order books (Gate, Bitget,
// Binance), each venue's index constituents (Binance, Bybit) and measured long/short positioning (Binance, Gate, Bybit).
// Binance and Bybit refuse US cloud addresses, so on the VM those calls fail; a failed call keeps the previous stored value
// (written from a machine that can reach them) and is never replaced by a guess.
import { log } from "./env";
import { exch, type PerpBook } from "../src/lib/sources/exch";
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

export async function refreshMicro() {
  const st = getStore();
  const uni = await st.getJSON<Universe>("universe/latest.json");
  if (!uni) throw new Error("no universe yet");
  let n = 0, fresh = 0;
  for (const m of uni.markets) {
    const s = await st.getJSON<StoredInputs>(`inputs/${m.id}.json`);
    if (!s) continue;
    const sym = (id: string) => linear(s.venues.find((v) => v.id === id)?.symbols ?? []);
    const books = new Map((s.perp?.books ?? []).map((b) => [b.venue, b]));
    const got: [string, Promise<PerpBook | null>][] = [];
    const gs = sym("gate_futures"), bg = sym("bitget_futures"), bn = sym("binance_futures"), bb = sym("bybit");
    if (gs) got.push(["gate_futures", tryOr(`gate ${gs}`, () => exch.gateBook(gs))]);
    if (bg) got.push(["bitget_futures", tryOr(`bitget ${bg}`, () => exch.bitgetBook(bitgetSym(bg)))]);
    if (bn) got.push(["binance_futures", tryOr(`binance ${bn}`, () => exch.binanceBook(bn))]);
    if (bb) got.push(["bybit", tryOr(`bybit ${bb}`, () => exch.bybitBook(bb))]);
    for (const [id, p] of got) {
      const b = await p;
      if (b) (books.set(id, store(b)), fresh++);
    }
    // measured positioning
    const ls: StoredLs = { at: Date.now(), topPositionsLong: { ...(s.ls?.topPositionsLong ?? {}) }, accountsLong: { ...(s.ls?.accountsLong ?? {}) } };
    let any = false;
    if (bn) {
      const r = await tryOr(`binance ls ${bn}`, () => exch.binanceLs(bn));
      if (r && Number.isFinite(r.topPositionsLong)) (ls.topPositionsLong.binance = r.topPositionsLong, ls.accountsLong.binance = r.accountsLong, any = true);
    }
    if (gs) {
      const r = await tryOr(`gate ls ${gs}`, () => exch.gateLs(gs));
      if (r && Number.isFinite(r.topPositionsLong)) (ls.topPositionsLong.gate = r.topPositionsLong, ls.accountsLong.gate = r.accountsLong, any = true);
    }
    if (bb) {
      const r = await tryOr(`bybit ls ${bb}`, () => exch.bybitLs(bb));
      if (r && Number.isFinite(r.accountsLong)) (ls.accountsLong.bybit = r.accountsLong, any = true);
    }
    // index constituents
    const idx = new Map((s.index ?? []).map((x) => [x.venue, x]));
    if (bn) {
      const c = await tryOr(`binance index ${bn}`, () => exch.binanceIndex(bn));
      if (c?.length) idx.set("Binance", { venue: "Binance", constituents: c, at: Date.now() });
    }
    if (bb) {
      const c = await tryOr(`bybit index ${bb}`, () => exch.bybitIndex(bb));
      if (c?.length) idx.set("Bybit", { venue: "Bybit", constituents: c, at: Date.now() });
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
