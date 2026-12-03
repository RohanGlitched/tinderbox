// The 15-minute fast refresh (R5, model v1.7): the books and open interest behind the few markets that headline the board
// (the hero first, then the highest classes by Q, FAST_TOP_N in all). The 2-hour micro job keeps every market; this one keeps the
// markets people read within the freshness the risk review asked for (a Binance OI 6% behind price, a Coinbase down-side book 1.5x stale).
//   VM (this file):        Gate and Bitget perp books, the own spot books of the exchanges the VM can read, Gate's measured long/short
//   India (index.mjs, MODE=fast, Cloud Scheduler every 15 min): Binance and Bybit perp books, their spot books, and their own open
//                          interest in dollars. The VM writes micro/targets-fast.json (what to read) and merges micro/india-fast.json.
// Cost: no Coingecko calls at all. Every figure is read from the exchange's public API; a failed read keeps the previous value.
import { log } from "./env";
import { exch, spotOwn, type PerpBook } from "../src/lib/sources/exch";
import { getStore } from "../src/lib/store";
import { CLASS_INDEX, FAST_TOP_N, OI_OWN_SANITY } from "../src/lib/model/params";
import { OWN_MAX_AGE_MS } from "../src/lib/depth";
import type { StoredInputs, PerpBookStored } from "../src/lib/build";
import type { Board } from "../src/lib/types";

const linear = (syms: string[]) => syms.find((x) => /USDT(_UMCBL)?$/.test(x)) ?? null;
const bitgetSym = (x: string) => x.replace(/_UMCBL$/, "");
const FRESH_INDIA_MS = 30 * 60_000;
const tryOr = async <T>(label: string, f: () => Promise<T>): Promise<T | null> => {
  try { return await f(); } catch (e) { log(`fast ${label}: ${(e as Error).message.slice(0, 80)}`); return null; }
};
const store = (b: PerpBook): PerpBookStored => ({ venue: b.venue, symbol: b.symbol, mid: b.mid, up: b.up, down: b.down, reachUp: b.reachUp, reachDown: b.reachDown, at: b.at });

type FastIndia = { at: number; coins: Record<string, { books: PerpBookStored[]; spot?: Record<string, { up: number; down: number; reachedUp: boolean; reachedDown: boolean; at: number }>; oi?: Record<string, { usd: number; at: number }> }> };

/** the markets the fast refresh covers: the hero first, then by class and Q (rated markets only), at most FAST_TOP_N */
export function topMarkets(board: Pick<Board, "danger" | "slats">, n = FAST_TOP_N): string[] {
  const rank = [...board.slats].filter((s) => s.worst && s.worst.q > 0).sort((a, b) => CLASS_INDEX[b.worst.cls] - CLASS_INDEX[a.worst.cls] || b.worst.q - a.worst.q).map((s) => s.coin);
  const out: string[] = [];
  if (board.danger) out.push(board.danger.coin);
  for (const c of rank) if (!out.includes(c)) out.push(c);
  return out.slice(0, n);
}

export async function refreshFast() {
  const st = getStore();
  const board = await st.getJSON<Board>("board/latest.json");
  if (!board) throw new Error("no board yet");
  const ids = topMarkets(board);
  // tell the India job what to read this round
  const tg: { id: string; binance: string | null; bybit: string | null; spot: { id: string; pair: string }[] }[] = [];
  for (const id of ids) {
    const s0 = await st.getJSON<StoredInputs>(`inputs/${id}.json`);
    if (!s0) continue;
    const sy = (v: string) => linear(s0.venues.find((x) => x.id === v)?.symbols ?? []);
    const spot: { id: string; pair: string }[] = [];
    for (const v of s0.depth?.venues ?? []) if ((v.id === "binance" || v.id === "bybit_spot") && v.pair.includes("/")) spot.push({ id: v.id, pair: v.pair });
    tg.push({ id, binance: sy("binance_futures"), bybit: sy("bybit"), spot });
  }
  await st.putJSON("micro/targets-fast.json", { at: Date.now(), coins: tg });
  const india = await st.getJSON<FastIndia>("micro/india-fast.json");
  const indiaFresh = Boolean(india && Date.now() - india.at < FRESH_INDIA_MS);
  let n = 0, oiOwn = 0;
  for (const id of ids) {
    const s = await st.getJSON<StoredInputs>(`inputs/${id}.json`);
    if (!s) continue;
    const sym = (v: string) => linear(s.venues.find((x) => x.id === v)?.symbols ?? []);
    const ind = indiaFresh ? india!.coins[id] : undefined;
    const books = new Map((s.perp?.books ?? []).map((b) => [b.venue, b]));
    const gs = sym("gate_futures"), bg = sym("bitget_futures");
    const got: [string, Promise<PerpBook | null>][] = [];
    if (gs) got.push(["gate_futures", tryOr(`gate ${gs}`, () => exch.gateBook(gs))]);
    if (bg) got.push(["bitget_futures", tryOr(`bitget ${bg}`, () => exch.bitgetBook(bitgetSym(bg)))]);
    for (const [vid, p] of got) { const b = await p; if (b) books.set(vid, store(b)); }
    if (ind) for (const b of ind.books) books.set(b.venue, b);
    // spot books: the VM's exchanges here, Binance and Bybit from the India job
    for (const v of s.depth.venues ?? []) {
      if (v.id === "binance" || v.id === "bybit_spot") {
        const o = ind?.spot?.[`${v.id}:${v.pair}`];
        if (o) v.own = o;
        else if (v.own && Date.now() - v.own.at > OWN_MAX_AGE_MS) v.own = null;
        continue;
      }
      const f = spotOwn[v.id];
      if (!f) continue;
      const [base, target] = v.pair.split("/");
      const o = await tryOr(`own book ${v.id} ${v.pair}`, () => f(base, target));
      if (o) v.own = o;
      else if (v.own && Date.now() - v.own.at > OWN_MAX_AGE_MS) v.own = null;
    }
    // the exchange's own open interest replaces the aggregator's figure when it is sane against it (a different contract convention is never adopted)
    if (ind?.oi) {
      for (const [vid, o] of Object.entries(ind.oi)) {
        const row = s.venues.find((x) => x.id === vid);
        if (!row) continue;
        const cg = row.oiCg ?? row.oi;
        if (!(cg > 0) || !(o.usd > 0)) continue;
        const r = o.usd / cg;
        if (r < OI_OWN_SANITY[0] || r > OI_OWN_SANITY[1]) { log(`fast ${id} ${vid}: own OI ${Math.round(o.usd)} vs aggregator ${Math.round(cg)} (x${r.toFixed(2)}) outside the sanity band, not used`); continue; }
        row.oiCg = cg; row.oiOwn = o; row.oi = o.usd; oiOwn++;
      }
    }
    // Gate's measured positioning
    if (gs) {
      const r = await tryOr(`gate ls ${gs}`, () => exch.gateLs(gs));
      if (r && Number.isFinite(r.topPositionsLong)) {
        const ls = s.ls ?? { at: Date.now(), topPositionsLong: {}, accountsLong: {} };
        ls.topPositionsLong.gate = r.topPositionsLong; ls.accountsLong.gate = r.accountsLong; ls.at = Date.now();
        s.ls = ls;
      }
    }
    s.perp = { books: [...books.values()], at: Date.now() };
    await st.putJSON(`inputs/${id}.json`, s);
    n++;
  }
  log(`fast: ${n} markets (${ids.join(",")}), India ${indiaFresh ? "fresh" : "stale"}, ${oiOwn} own OI figures`);
}
if (require.main === module) refreshFast().catch((e) => (console.error(e), process.exit(1)));
