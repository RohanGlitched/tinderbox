import Link from "next/link";
import { notFound } from "next/navigation";
import { getBoard, getMarket } from "@/lib/data";
import { CopyButton } from "@/components/CopyButton";
import { Chip } from "@/components/bits";
import { CLASSES, SCENARIOS } from "@/lib/model/params";
import { cascade, rateSide, spend } from "@/lib/model/model";
import { kfmt, move, pct, usd, utc } from "@/lib/format";

const TABS = [
  { slug: "", label: "Reading a rating", tint: "#d5ddd2" },
  { slug: "model", label: "The model", tint: "#d0d9d3" },
  { slug: "data", label: "Data sources", tint: "#d3d8cf" },
  { slug: "api", label: "API", tint: "#cfd7d6" },
  { slug: "limits", label: "Limits and changelog", tint: "#d8dbd0" },
];

export function generateStaticParams() {
  return TABS.map((t) => ({ tab: t.slug ? [t.slug] : [] }));
}
export const dynamicParams = false;
export const revalidate = 60;

export async function generateMetadata({ params }: { params: Promise<{ tab?: string[] }> }) {
  const slug = (await params).tab?.[0] ?? "";
  const t = TABS.find((x) => x.slug === slug);
  return { title: t && t.slug ? `${t.label}, field guide` : "Field guide" };
}

export default async function Docs({ params }: { params: Promise<{ tab?: string[] }> }) {
  const slug = (await params).tab?.[0] ?? "";
  const tab = TABS.find((t) => t.slug === slug);
  if (!tab) notFound();
  const board = await getBoard();
  const ex = (await getMarket("dogwifcoin")) ?? (board ? await getMarket(board.slats[0].coin) : null);
  return (
    <div className="wrap">
      <section className="section-tight">
        <h1 className="page-title">Field guide</h1>
        <p className="lede">A pocket guide to the board: what a rating says, how it is computed, where every number comes from, and what it cannot see.</p>
      </section>
      <div className="guide">
        <nav className="rail" aria-label="Field guide sections">
          {TABS.map((t) => (
            <Link key={t.slug} href={`/docs${t.slug ? "/" + t.slug : ""}`} aria-current={t.slug === slug ? "page" : undefined} style={{ ["--tab" as string]: `color-mix(in srgb, ${t.tint} 55%, var(--ash-raised))` }}>{t.label}</Link>
          ))}
        </nav>
        <article className="prose">
          {slug === "" && <Reading />}
          {slug === "model" && <Model ex={ex} />}
          {slug === "data" && <Data board={board} />}
          {slug === "api" && <Api m={ex} />}
          {slug === "limits" && <Limits board={board} />}
        </article>
      </div>
    </div>
  );
}

function Reading() {
  return (
    <>
      <h2 style={{ marginTop: 0 }}>Reading a rating</h2>
      <p>A rating answers one question for one perp market: how many dollars of liquidations does one dollar of spot buying (or selling) set off? That number is the ignition, k. The class is a band of k on the worse of the two sides.</p>
      <table className="tbl" style={{ margin: "12px 0 20px" }}>
        <thead><tr><th>Class</th><th className="r">k</th><th>Meaning</th></tr></thead>
        <tbody>{CLASSES.map((c, i) => <tr key={c.id}><td><Chip c={c.id} /></td><td className="r num nw">{i === 4 ? "≥ 10" : `${c.min}–${CLASSES[i + 1].min}`}</td><td>{c.meaning}</td></tr>)}</tbody>
      </table>
      <h3>Glossary</h3>
      <dl className="kv">
        <dt>Fuel load</dt><dd>Leveraged open interest a move can force-close, per side.</dd>
        <dt>Firebreak</dt><dd>Spot that must be bought or sold to move the reference price by x: oracle venues plus Solana pools.</dd>
        <dt>Spark</dt><dd>Spark@Q, the firebreak at the move that liquidates Q, which is 10% of leveraged OI.</dd>
        <dt>Ignition</dt><dd>k = Q ÷ Spark@Q.</dd>
        <dt>Spread</dt><dd>The cascade: forced flow from each burnt ring pushes price into the next ring.</dd>
        <dt>Wind</dt><dd>Funding and the 1-hour OI change. Shown, never rated.</dd>
        <dt>Range bar</dt><dd>The classes between the Cautious and Hot scenarios, with Central outlined.</dd>
        <dt>▲ / ▼</dt><dd>Short squeeze (spot buying) or long cascade (spot selling).</dd>
      </dl>
      <h3>Greyed ratings</h3>
      <p>If any input is older than two hours, or the Jupiter ladder is missing, the slat greys out and says which input. Danger today ignores greyed markets.</p>
      <h3>Danger today</h3>
      <p>The worst class among markets with at least $5M of leveraged OI on the worse side, the way a fire district posts its worst zone.</p>
    </>
  );
}

function Model({ ex }: { ex: Awaited<ReturnType<typeof getMarket>> }) {
  const C = SCENARIOS;
  const w = ex?.slat.worst;
  return (
    <>
      <h2 style={{ marginTop: 0 }}>The model, v1</h2>
      <p>Pure functions in <code>src/lib/model/model.ts</code>, the same code in the scanner, the API and your browser. <code>npm run reproduce</code> recomputes the board from stored inputs.</p>
      <h3>Fuel, L(x)</h3>
      <div className="formula">liquidation move for a short opened at pₕ with leverage L: pₕ(1 + 1/(2L)) ÷ p₀ − 1</div>
      <p>Positions open in proportion to Coingecko&apos;s 24 h volume at each hourly point over the entry window, split by the leverage mix truncated at each venue&apos;s cap (Hyperliquid&apos;s maxLeverage from its meta; 20x assumed elsewhere). Maintenance margin is half the initial margin at max leverage, Hyperliquid&apos;s rule. Positions already crossed are dropped and the rest renormalised to today&apos;s leveraged OI = OI × (1 − h). Positions within 1% are assumed topped up. Longs mirror.</p>
      <h3>Firebreak, F(x)</h3>
      <div className="formula">F(x) = Σ D2ᵥ · (x / 2%)ᵉ + J(x)</div>
      <p>D2ᵥ is Coingecko&apos;s cost to move ±2% on each Hyperliquid oracle venue. J(x) is the Solana leg: between Jupiter rungs Sᵢ₋₁ → Sᵢ the marginal price is (Qᵢ − Qᵢ₋₁) ÷ (Sᵢ − Sᵢ₋₁) tokens per dollar, and the move is the $100 reference ÷ that − 1. If a larger rung finds no route, Solana adds nothing beyond the last routed size.</p>
      <h3>Spark, ignition, spread</h3>
      <div className="formula">x_Q = min x with L(x) ≥ Q · Spark@Q = F(x_Q) · k = Q ÷ Spark@Q</div>
      <div className="formula">spread: xₙ₊₁ = F⁻¹(S + α · L(xₙ) ÷ R)</div>
      <p>Because Q and the fuel map scale together, Spark@Q does not depend on how much OI there is, and k rises in proportion to OI. That gives the suggested cap: OI × 1.5 ÷ k.</p>
      {ex && w && (
        <div className="worked">
          <h4>Worked example: {ex.symbol}, {w.side === "up" ? "▲ squeeze" : "▼ cascade"} side, Central, rated {utc(ex.at)}</h4>
          <dl className="kv">
            <dt>Aggregate OI</dt><dd className="num">{usd(ex.underlying.oi)} (underlyings, {utc(ex.underlying.at)})</dd>
            <dt>Leveraged OI</dt><dd className="num">{usd(ex.underlying.oi)} × (1 − {C.central.hedged}) = {usd(w.levOi)}</dd>
            <dt>Q</dt><dd className="num">10% = {usd(w.q)}, reached at {move(w.moveQ, w.side)}</dd>
            <dt>CEX leg</dt><dd className="num">{usd(w.side === "up" ? ex.depth.up : ex.depth.down)} at ±2% → {usd(w.sparkCex)} at {move(w.moveQ, w.side)}</dd>
            <dt>Solana leg</dt><dd className="num">{usd(w.sparkSolana)} from the Jupiter ladder ({utc(ex.ladder?.at)})</dd>
            <dt>Spark@Q</dt><dd className="num">{usd(w.spark)}</dd>
            <dt>k</dt><dd className="num">{usd(w.q)} ÷ {usd(w.spark)} = {kfmt(w.k)}</dd>
          </dl>
          <p className="note" style={{ marginTop: 8 }}>The calls behind each line are on the Data sources tab.</p>
        </div>
      )}
      <h3>Scenarios</h3>
      <div className="tbl-wrap">
      <table className="tbl">
        <thead><tr><th>Assumption</th><th className="r">Cautious</th><th className="r">Central</th><th className="r">Hot</th></tr></thead>
        <tbody>
          <tr><td>Hedged share h</td><td className="r">{C.cautious.hedged}</td><td className="r">{C.central.hedged}</td><td className="r">{C.hot.hedged}</td></tr>
          <tr><td>Leverage mix 2/3/5/10/20x</td>{(["cautious", "central", "hot"] as const).map((s) => <td key={s} className="r num">{Object.values(C[s].levMix).map((v) => Math.round(v * 100)).join("/")}</td>)}</tr>
          <tr><td>Entry window</td><td className="r">{C.cautious.entryDays} d</td><td className="r">{C.central.entryDays} d</td><td className="r">{C.hot.entryDays} d</td></tr>
          <tr><td>Depth exponent e</td><td className="r">{C.cautious.depthExp}</td><td className="r">{C.central.depthExp}</td><td className="r">{C.hot.depthExp}</td></tr>
          <tr><td>Pass-through α</td><td className="r">{C.cautious.alpha}</td><td className="r">{C.central.alpha}</td><td className="r">{C.hot.alpha}</td></tr>
        </tbody>
      </table>
      </div>
      <h3>What the first prototype got wrong</h3>
      <p>Version 0.1 ran the full cascade with no hedged share and no brink floor. 20x positions opened near today&apos;s price liquidate at a move of almost zero, so nearly every market rated Extreme and “burned” all of its OI from sparks of a few thousand dollars. That was not credible. It set the brink floor and made Spark@Q, not the cascade, the headline. The cascade stays as a secondary range.</p>
    </>
  );
}

function Call({ path, field, note }: { path: string; field: string; note: string }) {
  return (
    <div style={{ margin: "10px 0 18px" }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <code style={{ wordBreak: "break-all", minWidth: 0, flex: "1 1 240px" }}>GET {path}</code>
        <CopyButton text={`curl -H "x-cg-pro-api-key: $COINGECKO_API_KEY" "https://pro-api.coingecko.com/api/v3${path}"`} label="Copy curl" />
      </div>
      <p className="note" style={{ marginTop: 4 }}>Field: <code>{field}</code>. {note}</p>
    </div>
  );
}

function Data({ board }: { board: Awaited<ReturnType<typeof getBoard>> }) {
  const ledger = board?.callsToday ?? {};
  return (
    <>
      <h2 style={{ marginTop: 0 }}>Data sources</h2>
      <p>Every number on the board comes from one of these calls, stored with its fetch time. <a href="https://www.coingecko.com/en/api" rel="noopener">Data provided by Coingecko</a>; <a href="https://www.geckoterminal.com" rel="noopener">on-chain data provided by GeckoTerminal</a>.</p>
      <h3>Coingecko (Analyst plan)</h3>
      <Call path="/derivatives/underlyings?underlying_type=coin&per_page=250" field="open_interest, open_interest_change_percentage_1h, funding_rate" note="Fuel: aggregate one-sided OI per coin, every 5 minutes. One call covers the universe." />
      <Call path="/derivatives/exchanges/{id}?include_tickers=all" field="tickers[].open_interest_usd, funding_rate, coin_id" note="Fuel by venue for ten venues, every 15 minutes: Binance, Bybit, OKX, Hyperliquid, Bitget, Gate, MEXC, Pacifica, Phoenix, Backpack." />
      <Call path="/coins/{id}/tickers?depth=true&exchange_ids=binance,okex,bybit_spot,kraken,kucoin,gate,mxc,hyperliquid-spot" field="cost_to_move_up_usd, cost_to_move_down_usd" note="Firebreak on the oracle venues, every 2 hours. trust_score is null on every ticker, so venues are filtered by name." />
      <Call path="/onchain/networks/solana/tokens/{mint}/pools?include=dex" field="reserve_in_usd, relationships.dex" note="Solana pools: the universe filter (≥ $50k) and the reserve-math cross-check." />
      <Call path="/coins/{id}/market_chart?vs_currency=usd&days=14" field="prices, total_volumes" note="Entry prices and volume weights for the fuel map." />
      <Call path="/coins/list?include_platform=true" field="platforms.solana" note="Coin id to Solana mint, daily." />
      <Call path="/coins/{id}" field="asset_platform_id" note="Native or bridged: bridged tokens are not rated, weekly." />
      <Call path="/onchain/networks/solana/pools/{pool}/ohlcv/minute" field="ohlcv_list" note="Case files: Kyle's λ before each event." />
      <Call path="/coins/{id}/market_chart/range" field="prices, total_volumes" note="Case files: hourly aggregate spot around each event." />
      <h3>Jupiter</h3>
      <p>Quote ladders, USDC ↔ token at $100, $1k, $10k, $25k, $50k, $100k, $250k and $1M, both sides: <code>GET /swap/v1/quote?inputMint&amp;outputMint&amp;amount&amp;slippageBps=5000&amp;restrictIntermediateTokens=true</code>. Keyless lite-api at 0.45 requests a second until the key arrives, then 0.9.</p>
      <h3>Hyperliquid</h3>
      <p><code>POST /info</code> with <code>metaAndAssetCtxs</code> (maxLeverage, openInterest, markPx), <code>l2Book</code> (with and without nSigFigs 3) and <code>candleSnapshot</code> for the case files.</p>
      <h3>Solana RPC</h3>
      <p>Mainnet reads: <code>getAccountInfo</code> on each mint (decimals, mint and freeze authority). Devnet writes: the daily memo and Fire Watch payments.</p>
      <h3>Mapping</h3>
      <p>Underlyings → coin id, with contract-multiplier tickers folded into their parent (1000BONK and kBONK into BONK). Coin → Solana mint via the platforms list. Native if the coin&apos;s home platform is Solana. Every fold is listed on <Link href="/board">the board page</Link>.</p>
      <h3>Today&apos;s calls</h3>
      <p className="num">{Object.entries(ledger).map(([k, v]) => `${k}: ${v}`).join(", ") || "none yet"}</p>
    </>
  );
}

function Api({ m }: { m: Awaited<ReturnType<typeof getMarket>> }) {
  const ex = m?.coin ?? "dogwifcoin";
  let sample = "Run a scan to see a sample.";
  if (m) {
    const p = SCENARIOS.central;
    const r = rateSide(m.inputs, "up", p);
    const s = spend(m.inputs, "up", p, 100000, "spot");
    const c = cascade(s.F, s.f, 100000, p, "up");
    const round = (x: number) => (Math.abs(x) >= 100 ? Math.round(x) : Number(x.toPrecision(4)));
    sample = JSON.stringify({
      coin: m.coin, symbol: m.symbol, side: "up", scenario: "central", ratedAt: m.at, model: m.version,
      q: round(r.q), moveQ: round(r.moveQ), spark: round(r.spark), k: round(r.k), class: r.cls,
      sparkSolana: round(r.sparkSolana), sparkCex: round(r.sparkCex),
      spend: { usd: 100000, move: round(s.x), liquidated: round(s.burn), ignition: round(s.k), solanaLeg: round(s.solanaLeg), cascade: { finalMove: round(c.finalMove), burn: round(c.burn), steps: c.steps } },
      attribution: "Data provided by Coingecko (https://www.coingecko.com/en/api)",
    }, null, 2);
  }
  const base = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3104";
  const rows = [
    { p: "/api/v1/board", d: "Today's board: danger today, counts, every slat with both sides and three scenarios, the Merkle root." },
    { p: `/api/v1/market/${ex}`, d: "One market: inputs, venue tables, ladder, ablations, OI cap, calibration, timestamps." },
    { p: `/api/v1/spark?coin=${ex}&side=up&usd=100000&scenario=central`, d: "Pure model on stored inputs: Spark@Q, k, class, and what a given spend does, with cascade steps." },
    { p: `/api/jupcheck?coin=${ex}&side=up&usd=25000`, d: "Live Jupiter check of the Solana leg against the stored ladder. Rate-limited; cached 60 s." },
    { p: "/api/v1/record", d: "Committed roots with transaction signatures. With ?archive=…, the archived leaves to recompute a root." },
    { p: `/api/actions/watch?token=${ex}`, d: "Solana Action (Blink) for Fire Watch. GET returns the card; POST with {account} returns a transaction." },
  ];
  return (
    <>
      <h2 style={{ marginTop: 0 }}>API</h2>
      <p>JSON over HTTPS, no key, CORS open. Free tier: 100 calls a day per IP (enforcement ships with the hosted version). Every response carries the Coingecko attribution.</p>
      {rows.map((r) => (
        <div key={r.p} style={{ margin: "14px 0 20px" }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}><code style={{ wordBreak: "break-all", minWidth: 0, flex: "1 1 240px" }}>GET {r.p}</code><CopyButton text={`curl "${base}${r.p}"`} label="Copy curl" /></div>
          <p className="note" style={{ marginTop: 4 }}>{r.d}</p>
        </div>
      ))}
      <h3>Sample: <code>/api/v1/spark?coin={ex}&amp;side=up&amp;usd=100000</code></h3>
      <pre className="code" style={{ overflowX: "auto" }}>{sample}</pre>
      <p className="note">Computed from the stored inputs when this page was rendered, the same code the endpoint runs.</p>
    </>
  );
}

function Limits({ board }: { board: Awaited<ReturnType<typeof getBoard>> }) {
  const hl = board?.hlConvention;
  return (
    <>
      <h2 style={{ marginTop: 0 }}>Limits</h2>
      <ul>
        <li><b>Fuel is modelled, not read.</b> Leverage mix, hedged share and entry window are assumptions. k moves about ×2 between Cautious and Hot; every rating shows that range.</li>
        <li><b>Hedged share is the same for every token.</b> Majors such as SOL carry far more basis and market-making OI than the long tail, so their rating is likely overstated.</li>
        <li><b>CEX depth beyond ±2% is extrapolated</b> with (x / 2%)ᵉ. Coingecko reports only ±2%.</li>
        <li><b>The oracle set is Hyperliquid&apos;s.</b> Markets that don&apos;t trade on Hyperliquid use other indices with other constituents, which we don&apos;t model.</li>
        <li><b>Arbitrage lag.</b> We sum depth across linked venues; in fast squeezes arbitrage lags. POPCAT&apos;s perp ran about 20% over spot. The book spark is a second line for Hyperliquid markets only.</li>
        <li><b>Hyperliquid&apos;s open interest convention.</b> Its API reports {hl ? hl.median.toFixed(3) : "about 2"}× what Coingecko reports for the same markets (median of {hl?.n ?? "—"}, 10th–90th percentile {hl ? `${hl.p10.toFixed(3)}–${hl.p90.toFixed(3)}` : "—"}). We use Coingecko&apos;s one-sided figures everywhere and show the two-sided case on each market page.</li>
        <li><b>Long-tail venues.</b> Coingecko&apos;s aggregate OI includes venues beyond the ten we scan, often about twice their sum. Each market page shows the class with only the ten.</li>
        <li><b>trust_score is null</b> on every spot ticker today, so the venue filter is a fixed list.</li>
        <li><b>Reserve math fails on concentrated and bin pools.</b> That is why Jupiter quotes are the measurement.</li>
        <li><b>No history of OI or depth</b> exists in Coingecko, so the case files mix measured, cited and estimated inputs, each labelled.</li>
        <li><b>Book-only manipulation on venues other than Hyperliquid</b> is invisible to the spot model.</li>
      </ul>
      <h2>Changelog</h2>
      <ul>
        <li><b>Dec 2 2026.</b> Model v1 live on the first full scan ({board ? utc(board.at) : "—"}): {board?.slats.length ?? 0} markets, calibration log opened. Extreme override narrowed to Solana-only firebreaks (no oracle-venue depth), because the literal rule would rate every CEX-listed token Extreme. Jupiter “no route” rungs now cap the Solana leg instead of extrapolating.</li>
        <li><b>Dec 2 2026, prototype.</b> v0.1 (full cascade) rejected; v0.2 introduced the hedged share, brink floor and Spark@Q.</li>
      </ul>
      <p className="note">Thresholds freeze on Dec 5 with the pre-registration; any later change ships as v2 beside v1.</p>
    </>
  );
}
