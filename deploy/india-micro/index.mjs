// Tinderbox India micro job (Cloud Run Job in asia-south1, Mumbai). Binance and Bybit refuse the US worker VM (HTTP 451 / 403),
// so this one fetch runs in the operator's own region: perp order books, long/short positioning and index constituents for the
// Binance and Bybit perps of every rated market. It reads micro/targets.json (written by the VM worker: which symbols to read),
// and writes micro/india.json to the same bucket, which the VM merges into the stored inputs. No keys: the Cloud Run service
// account's metadata token is used for Cloud Storage. No dependencies. Same curve maths as src/lib/sources/exch.ts.
const BUCKET = process.env.BUCKET || "tinderbox-board-1948";
// MODE=fast (R5): a light run for the few markets that matter most (micro/targets-fast.json, written by the VM every 15 minutes): Binance and
// Bybit perp books, spot books and the exchanges' own open interest in dollars. Writes micro/india-fast.json; the slow run is unchanged.
const FAST = process.env.MODE === "fast";
const STEPS = [0.0025, 0.005, 0.01, 0.02, 0.03, 0.05, 0.1];

async function token() {
  const r = await fetch("http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token", { headers: { "Metadata-Flavor": "Google" } });
  return (await r.json()).access_token;
}
let tok;
async function gcs(method, name, body) {
  tok ??= await token();
  const base = "https://storage.googleapis.com";
  const url = method === "GET" ? `${base}/storage/v1/b/${BUCKET}/o/${encodeURIComponent(name)}?alt=media` : `${base}/upload/storage/v1/b/${BUCKET}/o?uploadType=media&name=${encodeURIComponent(name)}`;
  const r = await fetch(url, { method, headers: { authorization: `Bearer ${tok}`, ...(body ? { "content-type": "application/json" } : {}) }, body });
  if (!r.ok) throw new Error(`gcs ${method} ${name} ${r.status}`);
  return method === "GET" ? r.json() : null;
}
const j = async (url) => {
  const r = await fetch(url, { headers: { "user-agent": "tinderbox-india/1" }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`${r.status} ${new URL(url).pathname}`);
  return r.json();
};

function curve(levels, mid, side) {
  const lv = levels.filter(([p, q]) => p > 0 && q > 0).sort((a, b) => (side === "up" ? a[0] - b[0] : b[0] - a[0]));
  const mv = (p) => (side === "up" ? p / mid - 1 : 1 - p / mid);
  const reach = lv.length ? mv(lv[lv.length - 1][0]) : 0;
  const pts = [];
  for (const step of STEPS) {
    if (step > reach + 1e-9 && pts.length) break;
    let c = 0;
    for (const [p, q] of lv) if (mv(p) <= step) c += p * q;
    pts.push([step, c]);
  }
  return { pts, reach };
}
function book(venue, symbol, asks, bids) {
  if (!asks.length || !bids.length) return null;
  const mid = (Math.min(...asks.map((a) => a[0])) + Math.max(...bids.map((b) => b[0]))) / 2;
  const u = curve(asks, mid, "up"), d = curve(bids, mid, "down");
  return { venue, symbol, mid, up: u.pts.filter(([, s]) => s > 0), down: d.pts.filter(([, s]) => s > 0), reachUp: u.reach, reachDown: d.reach, at: Date.now() };
}
const num = (r) => r.map((x) => [Number(x[0]), Number(x[1])]);
// v1.6: notional within +-2% of mid on each side of a spot book, and whether the read book reached +-2% (same maths as src/lib/sources/exch.ts ownFromLevels)
function own(asks, bids) {
  const a = asks.filter(([p, q]) => p > 0 && q > 0).sort((x, y) => x[0] - y[0]);
  const b = bids.filter(([p, q]) => p > 0 && q > 0).sort((x, y) => y[0] - x[0]);
  if (!a.length || !b.length) return null;
  const mid = (a[0][0] + b[0][0]) / 2;
  let up = 0, down = 0;
  for (const [p, q] of a) if (p <= mid * 1.02) up += p * q;
  for (const [p, q] of b) if (p >= mid * 0.98) down += p * q;
  return { up, down, reachedUp: a[a.length - 1][0] > mid * 1.02, reachedDown: b[b.length - 1][0] < mid * 0.98, at: Date.now() };
}

async function one(t, errors) {
  const out = { books: [], ls: { topPositionsLong: {}, accountsLong: {} }, index: [], specs: {}, spot: {}, oi: {} };
  const attempt = async (label, f) => { try { await f(); } catch (e) { errors.push(`${t.id} ${label}: ${e.message}`); } };
  if (FAST) {
    // the exchange's own open interest in dollars (tokens x mark price), fresher than the aggregator's 15-minute figure
    if (t.binance) await attempt("binance oi", async () => { const [o, p] = await Promise.all([j(`https://fapi.binance.com/fapi/v1/openInterest?symbol=${t.binance}`), j(`https://fapi.binance.com/fapi/v1/premiumIndex?symbol=${t.binance}`)]); const usd = Number(o.openInterest) * Number(p.markPrice); if (usd > 0) out.oi.binance_futures = { usd, at: Date.now() }; });
    if (t.bybit) await attempt("bybit oi", async () => { const r = await j(`https://api.bybit.com/v5/market/tickers?category=linear&symbol=${t.bybit}`); const row = r.result.list[0]; /* v1.8: singleOpenInterestValue is the one-sided figure (the aggregator convention); openInterestValue is the two-sided sum */ const usd = Number(row?.singleOpenInterestValue) || Number(row?.openInterestValue) / 2; if (usd > 0) out.oi.bybit = { usd, at: Date.now() }; });
  }
  if (t.binance) {
    const s = t.binance;
    const req = binanceMargin.get(s);
    if (!FAST && req > 0) out.specs.binance_futures = Math.round(100 / req);
    await attempt("binance book", async () => { const b = await j(`https://fapi.binance.com/fapi/v1/depth?symbol=${s}&limit=1000`); const k = book("binance_futures", s, num(b.asks), num(b.bids)); if (k) out.books.push(k); });
    if (!FAST) await attempt("binance ls", async () => {
      const [p, a] = await Promise.all([j(`https://fapi.binance.com/futures/data/topLongShortPositionRatio?symbol=${s}&period=1h&limit=1`), j(`https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=${s}&period=1h&limit=1`)]);
      const tp = Number(p[0]?.longAccount), ac = Number(a[0]?.longAccount);
      if (Number.isFinite(tp)) out.ls.topPositionsLong.binance = tp;
      if (Number.isFinite(ac)) out.ls.accountsLong.binance = ac;
    });
    if (!FAST) await attempt("binance index", async () => { const r = await j(`https://fapi.binance.com/fapi/v1/constituents?symbol=${s}`); out.index.push({ venue: "Binance", constituents: r.constituents.map((c) => ({ exchange: c.exchange, weight: Number(c.weight) })), at: Date.now() }); });
  }
  if (t.bybit) {
    const s = t.bybit;
    if (!FAST) await attempt("bybit spec", async () => { const r = await j(`https://api.bybit.com/v5/market/instruments-info?category=linear&symbol=${s}`); const m = Number(r.result.list[0]?.leverageFilter?.maxLeverage); if (m > 0) out.specs.bybit = m; });
    await attempt("bybit book", async () => { const b = await j(`https://api.bybit.com/v5/market/orderbook?category=linear&symbol=${s}&limit=500`); const k = book("bybit", s, num(b.result.a), num(b.result.b)); if (k) out.books.push(k); });
    if (!FAST) await attempt("bybit ls", async () => { const r = await j(`https://api.bybit.com/v5/market/account-ratio?category=linear&symbol=${s}&period=1h&limit=1`); const v = Number(r.result.list[0]?.buyRatio); if (Number.isFinite(v)) out.ls.accountsLong.bybit = v; });
    if (!FAST) await attempt("bybit index", async () => { const r = await j(`https://api.bybit.com/v5/market/index-price-components?indexName=${s}`); out.index.push({ venue: "Bybit", constituents: r.result.components.map((c) => ({ exchange: c.exchange, weight: Number(c.weight) })), at: Date.now() }); });
  }
  // v1.6: the Binance and Bybit spot books behind the depth rows (the VM cannot read them). t.spot = [{ id: "binance" | "bybit_spot", pair: "SOL/USDT" }, ...];
  // the result is keyed "<id>:<pair>" because an exchange lists the token against several quote currencies and each is its own book
  for (const { id, pair } of t.spot ?? []) {
    await attempt(`${id} ${pair} spot book`, async () => {
      const [b, q] = pair.split("/");
      let asks, bids;
      if (id === "binance") { const d = await j(`https://api.binance.com/api/v3/depth?symbol=${b}${q}&limit=1000`); asks = num(d.asks); bids = num(d.bids); }
      else { const d = (await j(`https://api.bybit.com/v5/market/orderbook?category=spot&symbol=${b}${q}&limit=200`)).result; asks = num(d.a); bids = num(d.b); }
      const o = own(asks, bids);
      if (o) out.spot[`${id}:${pair}`] = o;
    });
  }
  return out;
}

const t0 = Date.now();
// Binance publishes the required (initial) margin per contract: max leverage = 100 / requiredMarginPercent
const binanceMargin = new Map();
if (!FAST) try { const x = await j("https://fapi.binance.com/fapi/v1/exchangeInfo"); for (const s of x.symbols) binanceMargin.set(s.symbol, Number(s.requiredMarginPercent)); } catch (e) { console.log("exchangeInfo: " + e.message); }
const targets = await gcs("GET", FAST ? "micro/targets-fast.json" : "micro/targets.json");
const coins = {};
const errors = [];
const queue = [...targets.coins];
await Promise.all(Array.from({ length: 4 }, async () => { for (let t; (t = queue.shift()); ) { coins[t.id] = await one(t, errors); await new Promise((r) => setTimeout(r, 150)); } }));
const books = Object.values(coins).reduce((a, c) => a + c.books.length, 0);
await gcs("POST", FAST ? "micro/india-fast.json" : "micro/india.json", JSON.stringify({ at: Date.now(), region: process.env.CLOUD_RUN_REGION || "asia-south1", seconds: (Date.now() - t0) / 1000, books, errors: errors.slice(0, 40), coins }));
console.log(`india micro${FAST ? " (fast)" : ""}: ${targets.coins.length} markets, ${books} books, ${errors.length} errors, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
if (!books) process.exit(1);
