import Link from "next/link";
import { Differs } from "@/components/Differs";
import { notFound } from "next/navigation";
import { getBoard, getMarket } from "@/lib/data";
import { CopyButton } from "@/components/CopyButton";
import { CannotChip, Chip } from "@/components/bits";
import { Markdown, readDoc } from "@/app/_lib/md";
import { GATE } from "@/lib/gate";
import { ApiExplorer, type Endpoint } from "@/components/ApiExplorer";
import { DocsSearch } from "@/components/DocsSearch";
import { CLASSES, SCENARIOS } from "@/lib/model/params";
import { cascade, rateSide, spend } from "@/lib/model/model";
import { kfmt, move, usd, utc } from "@/lib/format";
import { DOC_INDEX, DOC_TABS, docHref } from "../_index";

export function generateStaticParams() {
  return DOC_TABS.map((t) => ({ tab: t.slug ? [t.slug] : [] }));
}
export const dynamicParams = false;
export const revalidate = 60;

export async function generateMetadata({ params }: { params: Promise<{ tab?: string[] }> }) {
  const slug = (await params).tab?.[0] ?? "";
  const t = DOC_TABS.find((x) => x.slug === slug);
  return { title: t && t.slug ? `${t.label}, docs` : "Docs", description: t?.blurb };
}

type Market = Awaited<ReturnType<typeof getMarket>>;
type BoardT = Awaited<ReturnType<typeof getBoard>>;

export default async function Docs({ params }: { params: Promise<{ tab?: string[] }> }) {
  const slug = (await params).tab?.[0] ?? "";
  const tab = DOC_TABS.find((t) => t.slug === slug);
  if (!tab) notFound();
  const board = await getBoard();
  const ex = (await getMarket("dogwifcoin")) ?? (board ? await getMarket(board.slats[0].coin) : null);
  const toc = DOC_INDEX.filter((d) => d.tab === slug);
  const isApi = slug === "api";
  const i = DOC_TABS.findIndex((t) => t.slug === slug);
  const prev = DOC_TABS[i - 1], next = DOC_TABS[i + 1];
  return (
    <div className={`docs${isApi ? " api" : ""}`}>
      <aside className="d-l" aria-label="Docs navigation">
        <DocsSearch />
        <nav aria-label="Docs sections">
          <div className="grp">Guide</div>
          {board?.version && <p className="note" style={{ margin: "0 12px 8px" }}>Current model <b>{board.version}</b>, frozen</p>}
          {DOC_TABS.map((t) => (
            <Link key={t.slug} href={`/docs${t.slug ? "/" + t.slug : ""}`} aria-current={t.slug === slug ? "page" : undefined}>{t.label}</Link>
          ))}
          <div className="grp">Elsewhere</div>
          <Link href="/spark">Spark calculator</Link>
          <Link href="/record">The record</Link>
          <Link href="/cases">Case files</Link>
        </nav>
      </aside>
      <article className="d-c">
        <p className="eyebrow">Docs · {tab.label}</p>
        <h1>{tab.label}</h1>
        <p className="sub">{tab.blurb}.{board?.version ? ` Current model: ${board.version}.` : ""}</p>
        <div className="prose" style={isApi ? { maxWidth: "none" } : undefined}>
          {slug === "" && <Reading board={board} />}
          {slug === "model" && <Model ex={ex} />}
          {slug === "data" && <Data board={board} />}
          {slug === "api" && <Api m={ex} markets={(board?.slats ?? []).map((s) => ({ coin: s.coin, symbol: s.symbol }))} />}
          {slug === "audit" && <Audit />}
          {slug === "v1-8" && <MdDoc file="MODEL-V1.8.md" when="3 Dec 2026" />}
          {slug === "v1-7" && <MdDoc file="MODEL-V1.7.md" when="3 Dec 2026" />}
          {slug === "v1-6" && <MdDoc file="MODEL-V1.6.md" when="3 Dec 2026" />}
          {slug === "liq-check" && <MdDoc file="LIQ-CHECK.md" when="3 Dec 2026" />}
          {slug === "v1-5" && <MdDoc file="MODEL-V1.5.md" when="3 Dec 2026" />}
          {slug === "v1-4" && <MdDoc file="MODEL-V1.4.md" when="3 Dec 2026" />}
          {slug === "v1-3" && <MdDoc file="MODEL-V1.3.md" when="3 Dec 2026" />}
          {slug === "retrospective" && <MdDoc file="RETROSPECTIVE.md" when="3 Dec 2026" />}
          {slug === "limits" && <Limits board={board} />}
        </div>
        <nav aria-label="Next page" style={{ marginTop: 40, display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          {prev ? <Link className="btn" href={`/docs${prev.slug ? "/" + prev.slug : ""}`}>← {prev.label}</Link> : <span />}
          {next ? <Link className="btn" href={`/docs/${next.slug}`}>{next.label} →</Link> : <span />}
        </nav>
      </article>
      {!isApi && (
        <aside className="d-r" aria-label="On this page">
          <div className="lab">On this page</div>
          <div className="toc">{toc.map((d) => <a key={d.anchor} href={docHref(d)}>{d.title}</a>)}</div>
        </aside>
      )}
    </div>
  );
}

function Reading({ board }: { board: BoardT }) {
  return (
    <>
      <p>A rating answers one question for one perp market: how many dollars of leveraged positions does one dollar of spot buying (or selling) put inside the liquidation range? That number is the ignition, k. The class is a band of k on the worse of the two sides.</p>
      <h2 id="classes">The five classes</h2>
      <div className="tbl-wrap">
        <table className="tbl stack">
          <thead><tr><th>Class</th><th className="r">k</th><th>Meaning</th>{board && <th className="r">Today</th>}</tr></thead>
          <tbody>{CLASSES.map((c, i) => <tr key={c.id}><td data-label="Class"><Chip c={c.id} /></td><td className="r num nw" data-label="k">{i === 4 ? "≥ 10" : `${c.min}–${CLASSES[i + 1].min}`}</td><td data-label="Meaning">{c.meaning}</td>{board && <td className="r num" data-label="Today">{board.counts[c.id]}</td>}</tr>)}</tbody>
        </table>
      </div>
      <p>Class is never shown by colour alone: every rating also carries its name and a row of five rising bars, one more lit for each step up. Extreme tiles on the map are also hatched.</p>
      <h2 id="differs">How Tinderbox differs from a liquidation map</h2>
      <Differs />
      <h2 id="glossary">Glossary</h2>
      <dl className="kv">
        <dt>Fuel load</dt><dd>Leveraged open interest a move can force-close, per side.</dd>
        <dt>Firebreak</dt><dd>Spot that must be bought or sold to move the reference price by x: de-duplicated, trust-weighted exchange spot books plus Solana pools.</dd>
        <dt>Spark</dt><dd>Spark@Q, the firebreak at the move that liquidates Q, which is 10% of leveraged OI.</dd>
        <dt>Ignition</dt><dd>k = Q ÷ Spark@Q: dollars of leveraged positions put inside the liquidation range per $1 of spot.</dd>
        <dt>Spread</dt><dd>The cascade: forced flow from each burnt ring pushes price into the next ring.</dd>
        <dt>Wind</dt><dd>Funding and the 1-hour OI change. Shown, never rated.</dd>
        <dt>Range bar</dt><dd>The classes between the Cautious and Hot scenarios, with Central outlined.</dd>
        <dt>▲ / ▼</dt><dd>Short squeeze (spot buying) or long cascade (spot selling).</dd>
      </dl>
      <h2 id="cannot-rate">Cannot rate, and warnings</h2>
      <p>Before a rating is published, a sanity gate checks the inputs and the output. Every rating carries its flags, each with a reason and a level. Nothing is rated silently.</p>
      <dl className="kv">
        <dt>Cannot rate</dt><dd><CannotChip /> The market stays on the board in neutral graphite with no class. It is left out of the counts, the Danger-today line and the daily seal, and it is never scored. The reason is shown with it.</dd>
        <dt>Warning</dt><dd>The market is rated, and a <b>!</b> marker shows on its tile with the reason beside the rating.</dd>
        <dt>Note</dt><dd>Context for a reader, for example that a token has a Binance perp but no Binance spot market.</dd>
      </dl>
      <p>A rating is refused when there is no open interest; when there is no spot depth and no Jupiter ladder; when depth for a 2% move is under {(GATE.thinBlock * 100).toFixed(3)}% of open interest; when Jupiter&apos;s price is {GATE.priceBlockPct}% or more away from Coingecko&apos;s; or when an input is {GATE.staleBlockFactor} times older than its limit. Warnings start at {(GATE.thinWarn * 100).toFixed(2)}% depth, {GATE.priceWarnPct}% price gap, {Math.round(GATE.unscannedWarn * 100)}% of the aggregate open interest untraced (the rating uses the traced part and says so), or fewer than {GATE.minSpotVenues} usable spot books. See the <Link href="/docs/audit">numbers audit</Link> for how this came about.</p>
      <h2 id="greyed">Greyed ratings</h2>
      <p>If any input is older than its limit, or the Jupiter ladder is missing, the rating greys out and says which input. Danger today ignores greyed markets.</p>
      <h2 id="danger-today">Danger today</h2>
      <p>The worst class among markets with at least $5M of leveraged OI on the worse side, the way a fire district posts its worst zone.</p>
    </>
  );
}

function MdDoc({ file, when }: { file: string; when: string }) {
  const md = readDoc(file);
  if (!md) return <p className="status">This text is not available in this build.</p>;
  return (
    <>
      <p className="note">Written {when} from the repository file <code>docs/{file}</code>.</p>
      <Markdown src={md} />
    </>
  );
}

function Audit() {
  const md = readDoc("NUMBERS-AUDIT.md");
  if (!md) return <p className="status">The audit text is not available in this build.</p>;
  return (
    <>
      <p className="note">Written 3 Dec 2026 from the repository file <code>docs/NUMBERS-AUDIT.md</code>. The evidence files and scripts named below are in the repository.</p>
      <Markdown src={md} />
    </>
  );
}

function Model({ ex }: { ex: Market }) {
  const C = SCENARIOS;
  const w = ex?.slat.worst;
  return (
    <>
      <p>Pure functions in <code>src/lib/model/model.ts</code>, the same code in the scanner, the API and your browser. <code>npm run reproduce</code> recomputes the board from stored inputs.</p>
      <h2 id="fuel">Fuel, L(x)</h2>
      <div className="formula">liquidation move for a short opened at pₕ with leverage L: pₕ(1 + 1/(2L)) ÷ p₀ − 1</div>
      <p>Positions open in proportion to Coingecko&apos;s 24 h volume at each hourly point over the entry window, split by the leverage mix truncated at each venue&apos;s cap (Hyperliquid&apos;s maxLeverage from its meta; 20x assumed elsewhere). Maintenance margin is half the initial margin at max leverage, Hyperliquid&apos;s rule. Positions already crossed are dropped and the rest renormalised to today&apos;s leveraged OI = OI × (1 − h). Positions within 1% are assumed topped up. Longs mirror.</p>
      <h2 id="firebreak">Firebreak, F(x)</h2>
      <div className="formula">F(x) = Σ D2ᵥ · (x / 2%)ᵉ + J(x)</div>
      <p>D2ᵥ is Coingecko&apos;s cost to move ±2% on each usable exchange spot book, de-duplicated and weighted by exchange trust (v1.3). J(x) is the Solana leg: between Jupiter rungs Sᵢ₋₁ → Sᵢ the marginal price is (Qᵢ − Qᵢ₋₁) ÷ (Sᵢ − Sᵢ₋₁) tokens per dollar, and the move is the $100 reference ÷ that − 1. If a larger rung finds no route, Solana adds nothing beyond the last routed size.</p>
      <h2 id="spark">Spark, ignition, spread</h2>
      <div className="formula">x_Q = min x with L(x) ≥ Q · Spark@Q = F(x_Q) · k = Q ÷ Spark@Q</div>
      <div className="formula">spread: xₙ₊₁ = F⁻¹(S + α · L(xₙ) ÷ R)</div>
      <p>Because Q and the fuel map scale together, Spark@Q does not depend on how much OI there is, and k rises in proportion to OI. That gives the suggested cap: traced OI × 1.5 ÷ k, found by re-running the model on scaled open interest (the perp-book path does not scale this way, which is why the model is re-run rather than the formula applied).</p>
      <h2 id="example">Worked example</h2>
      {ex && w ? (
        <div className="worked">
          <h4>{ex.symbol}, {w.side === "up" ? "▲ squeeze" : "▼ cascade"} side, Central, rated {utc(ex.at)}</h4>
          <dl className="kv">
            <dt>Aggregate OI</dt><dd className="num">{usd(ex.underlying.oi)} (underlyings, {utc(ex.underlying.at)})</dd>
            <dt>Leveraged OI</dt><dd className="num">{usd(ex.underlying.oi)} × (1 − {(ex.params?.central ?? C.central).hedged}) = {usd(w.levOi)}</dd>
            <dt>Q</dt><dd className="num">10% = {usd(w.q)}, reached at {move(w.moveQ, w.side)}</dd>
            <dt>CEX leg</dt><dd className="num">{usd(w.side === "up" ? ex.depth.up : ex.depth.down)} at ±2% → {usd(w.sparkCex)} at {move(w.moveQ, w.side)}</dd>
            <dt>Solana leg</dt><dd className="num">{usd(w.sparkSolana)} from the Jupiter ladder ({utc(ex.ladder?.at)})</dd>
            <dt>Spark@Q</dt><dd className="num">{usd(w.spark)}</dd>
            <dt>k</dt><dd className="num">{usd(w.q)} ÷ {usd(w.spark)} = {kfmt(w.k)}</dd>
          </dl>
          <p className="note" style={{ marginTop: 8 }}>The calls behind each line are on the <Link href="/docs/data">data sources</Link> page.</p>
        </div>
      ) : <p className="status">The worked example appears once the first board exists.</p>}
      <h2 id="scenarios">Scenarios</h2>
      <div className="tbl-wrap">
        <table className="tbl">
          <thead><tr><th>Assumption</th><th className="r">Cautious</th><th className="r">Central</th><th className="r">Hot</th></tr></thead>
          <tbody>
            <tr><td>Hedged share h</td><td className="r num">{C.cautious.hedged}</td><td className="r num">{C.central.hedged}</td><td className="r num">{C.hot.hedged}</td></tr>
            <tr><td>Leverage mix 2/3/5/10/20x</td>{(["cautious", "central", "hot"] as const).map((s) => <td key={s} className="r num">{Object.values(C[s].levMix).map((v) => Math.round(v * 100)).join("/")}</td>)}</tr>
            <tr><td>Entry window</td><td className="r num">{C.cautious.entryDays} d</td><td className="r num">{C.central.entryDays} d</td><td className="r num">{C.hot.entryDays} d</td></tr>
            <tr><td>Depth exponent e</td><td className="r num">{C.cautious.depthExp}</td><td className="r num">{C.central.depthExp}</td><td className="r num">{C.hot.depthExp}</td></tr>
            <tr><td>Pass-through α</td><td className="r num">{C.cautious.alpha}</td><td className="r num">{C.central.alpha}</td><td className="r num">{C.hot.alpha}</td></tr>
          </tbody>
        </table>
      </div>
      <p className="note">Majors such as SOL use a higher hedged share per token; the market page and the calculator show the set each market actually used.</p>
      <h2 id="why-worst-of-three">Why the worst of three paths, and why a 300% cap</h2>
      <div className="panel" style={{ padding: "16px 18px", margin: "12px 0" }}>
        <p><b>Worst of three.</b> A cascade does not need the market you can see most easily. It follows the cheapest route to the price. We price three routes to a 2% move: the spot books (exchanges plus Solana pools), the perp books themselves, and the venues&apos; index. The rating uses the cheapest, which is the route a real move would take. On a market like FIGHT the routes differ by about 7 times, so showing only one would hide most of the risk or most of the safety.</p>
        <p><b>Why +300%.</b> With enough leverage in the model the feedback loop never settles, and a number that grows without end says nothing. We stop the cascade at a price move of +300% and report that it was stopped. The cap is an assumption, not an observation, and it is marked wherever it applies.</p>
        <p><b>Frozen.</b> The model is frozen: the same inputs give the same rating. Changes ship as numbered versions, each with an addendum hashed to a devnet memo, and the record page shows which version rated what.</p>
      </div>
      <h2 id="prototype">What the first prototype got wrong</h2>
      <p>Version 0.1 ran the full cascade with no hedged share and no brink floor. 20x positions opened near today&apos;s price liquidate at a move of almost zero, so nearly every market rated Extreme and “burned” all of its OI from sparks of a few thousand dollars. That was not credible. It set the brink floor and made Spark@Q, not the cascade, the headline. The cascade stays as a secondary range.</p>
    </>
  );
}

function Call({ path, field, note }: { path: string; field: string; note: string }) {
  return (
    <div style={{ margin: "12px 0 20px" }}>
      <div className="code-h"><span style={{ wordBreak: "break-all", minWidth: 0 }}>GET {path}</span><CopyButton text={`curl -H "x-cg-pro-api-key: $COINGECKO_API_KEY" "https://pro-api.coingecko.com/api/v3${path}"`} label="Copy curl" /></div>
      <div className="code" style={{ fontFamily: "var(--sans)", fontSize: 13.5, color: "var(--tx2)" }}>Field: <code>{field}</code>. {note}</div>
    </div>
  );
}

function Data({ board }: { board: BoardT }) {
  const ledger = board?.callsToday ?? {};
  return (
    <>
      <p>Every number on the board comes from one of these calls, stored with its fetch time. <a href="https://www.coingecko.com/en/api" rel="noopener">Data provided by Coingecko</a>; <a href="https://www.geckoterminal.com" rel="noopener">on-chain data provided by GeckoTerminal</a>.</p>
      <h2 id="coingecko">Coingecko (Analyst plan)</h2>
      <Call path="/derivatives/underlyings?underlying_type=coin&per_page=250" field="open_interest, open_interest_change_percentage_1h, funding_rate" note="Fuel: aggregate one-sided OI per coin, every 5 minutes. One call covers the universe." />
      <Call path="/derivatives/exchanges/{id}?include_tickers=all" field="tickers[].open_interest_usd, funding_rate, coin_id" note="Fuel by venue for the 13 venues we read, every 15 minutes: Binance, Bybit, OKX, Hyperliquid, Bitget, Gate, MEXC, KuCoin Futures, Aster, Bitunix, and the Solana venues Pacifica, Phoenix and Backpack. Jupiter Perps is read from the Solana program for SOL." />
      <Call path="/coins/{id}/tickers?depth=true&exchange_ids=binance,okex,bybit_spot,kraken,kucoin,gate,mxc,hyperliquid-spot" field="cost_to_move_up_usd, cost_to_move_down_usd" note="Firebreak on the oracle venues, every 2 hours. trust_score is null on every ticker, so venues are filtered by name." />
      <Call path="/onchain/networks/solana/tokens/{mint}/pools?include=dex" field="reserve_in_usd, relationships.dex" note="Solana pools: the universe filter (≥ $50k) and the reserve-math cross-check." />
      <Call path="/coins/{id}/market_chart?vs_currency=usd&days=14" field="prices, total_volumes" note="Entry prices and volume weights for the fuel map." />
      <Call path="/coins/list?include_platform=true" field="platforms.solana" note="Coin id to Solana mint, daily." />
      <Call path="/coins/{id}" field="asset_platform_id" note="Native or bridged: bridged tokens are not rated, weekly." />
      <Call path="/onchain/networks/solana/pools/{pool}/ohlcv/minute" field="ohlcv_list" note="Case files: Kyle's λ before each event." />
      <Call path="/coins/{id}/market_chart/range" field="prices, total_volumes" note="Case files: hourly aggregate spot around each event." />
      <h2 id="jupiter">Jupiter</h2>
      <p>Quote ladders, USDC ↔ token at $100, $1k, $10k, $25k, $50k, $100k, $250k and $1M, both sides: <code>GET /swap/v1/quote?inputMint&amp;outputMint&amp;amount&amp;slippageBps=5000&amp;restrictIntermediateTokens=true</code>. Keyless lite-api at 0.45 requests a second until the key arrives, then 0.9.</p>
      <h2 id="hyperliquid">Hyperliquid</h2>
      <p><code>POST /info</code> with <code>metaAndAssetCtxs</code> (maxLeverage, openInterest, markPx), <code>l2Book</code> (with and without nSigFigs 3) and <code>candleSnapshot</code> for the case files.</p>
      <h2 id="solana">Solana RPC</h2>
      <p>Mainnet reads: <code>getAccountInfo</code> on each mint (decimals, mint and freeze authority). Devnet writes: the daily memo and Fire Watch payments.</p>
      <h2 id="mapping">Mapping tokens to mints</h2>
      <p>Underlyings → coin id, with contract-multiplier tickers folded into their parent (1000BONK and kBONK into BONK). Coin → Solana mint via the platforms list. Native if the coin&apos;s home platform is Solana. Every fold is listed on <Link href="/board#excluded">the board page</Link>.</p>
      <h2 id="calls">Today&apos;s calls</h2>
      <p className="num">{Object.entries(ledger).map(([k, v]) => `${k}: ${v}`).join(", ") || "none yet"}</p>
    </>
  );
}

function endpoints(ex: string): Endpoint[] {
  const side = { name: "side", in: "query" as const, label: "side", kind: "select" as const, options: ["up", "down"], def: "up", help: "up is spot buying (short squeeze), down is spot selling (long cascade)." };
  return [
    { id: "board", path: "/api/v1/board", title: "Board", desc: "Today's board: danger today, counts per class, every slat with both sides and three scenarios, the excluded list, the calibration summary and the Merkle root.", params: [], notes: ["Cached at the edge for a minute. The same document the site renders from."] },
    { id: "market", path: "/api/v1/market/{coin}", title: "Market", desc: "One market: inputs, venue tables, the Jupiter ladder, ablations, suggested OI cap, calibration and the timestamp of every input.", params: [{ name: "coin", in: "path", label: "coin", kind: "market", def: ex, required: true, help: "Coingecko coin id, or the symbol." }] },
    { id: "spark", path: "/api/v1/spark", title: "Spark", desc: "The pure model on stored inputs: Spark@Q, k and class for a side, and, with usd, what a given spend does with the cascade steps.", params: [
      { name: "coin", in: "query", label: "coin", kind: "market", def: ex, required: true, help: "Coingecko coin id." }, side,
      { name: "usd", in: "query", label: "usd", kind: "number", def: "100000", help: "Spend in dollars, optional." },
      { name: "scenario", in: "query", label: "scenario", kind: "select", options: ["central", "cautious", "hot"], def: "central", help: "Assumption set." },
      { name: "solana_only", in: "query", label: "solana_only", kind: "select", options: ["", "true"], def: "", help: "true ignores the oracle-venue depth." },
    ] },
    { id: "jupcheck", path: "/api/jupcheck", title: "Live Jupiter check", live: true, desc: "Asks Jupiter for a fresh quote and compares it with what the stored ladder predicts for the same size. Rate-limited, cached for 60 seconds.", params: [{ name: "coin", in: "query", label: "coin", kind: "market", def: ex, required: true, help: "Coingecko coin id." }, side, { name: "usd", in: "query", label: "usd", kind: "number", def: "25000", help: "Size of the Solana leg to test." }] },
    { id: "record", path: "/api/v1/record", title: "Record", desc: "Committed roots with their transaction signatures. With archive set, the archived leaves, so a root can be recomputed in the browser.", params: [{ name: "archive", in: "query", label: "archive", kind: "text", def: "", help: "A path such as record/boards/2026-12-02.json, from the commits list." }] },
    { id: "watch", path: "/api/v1/watch", title: "Fire Watch status", desc: "Public status of the Fire Watch service. With a wallet, that wallet's own subscriptions (finalized payments only). Subscriber lists are never published.", params: [{ name: "wallet", in: "query", label: "wallet", kind: "text", def: "", help: "A Solana address, optional." }] },
    { id: "actions", path: "/api/actions/watch", title: "Solana Action", desc: "Solana Action (Blink) for Fire Watch. GET returns the card a wallet or an X unfurl renders. POST with {account} returns a devnet transaction (1 USDC, compute budget, ATA-idempotent, memo).", params: [{ name: "token", in: "query", label: "token", kind: "market", def: ex, help: "The market to watch." }], notes: ["The try-it panel sends the GET. Signing needs a Blink client."] },
  ];
}

function Api({ m, markets }: { m: Market; markets: { coin: string; symbol: string }[] }) {
  const ex = m?.coin ?? "dogwifcoin";
  let sample = "Run a scan to see a sample.";
  if (m) {
    const p = m.params?.central ?? SCENARIOS.central;
    const r = rateSide(m.inputs, "up", p);
    const s = spend(m.inputs, "up", p, 100000, "spot");
    const c = cascade(s.F, s.f, 100000, p, "up");
    const round = (x: number) => (Math.abs(x) >= 100 ? Math.round(x) : Number(x.toPrecision(4)));
    sample = JSON.stringify({
      coin: m.coin, symbol: m.symbol, side: "up", scenario: "central", ratedAt: m.at, model: m.version,
      q: round(r.q), moveQ: round(r.moveQ), spark: round(r.spark), k: round(r.k), class: r.cls,
      sparkSolana: round(r.sparkSolana), sparkCex: round(r.sparkCex),
      spend: { usd: 100000, move: round(s.x), liquidated: round(s.burn), ignition: round(s.k), solanaLeg: round(s.solanaLeg), cascade: { finalMove: round(c.finalMove), burn: round(c.burn), steps: c.steps.length } },
      attribution: "Data provided by Coingecko (https://www.coingecko.com/en/api)",
    }, null, 2);
  }
  return (
    <>
      <p>JSON over HTTPS, no key, CORS open. Free: no key, responses are cached at the edge, please be kind. Every response carries the Coingecko attribution. Pick an endpoint and press <b>Try it</b>: the request goes to the live endpoint on this site.</p>
      <ApiExplorer endpoints={endpoints(ex)} markets={markets} defaultCoin={ex} />
      <h2 id="sample" style={{ marginTop: 40 }}>Sample: <code>/api/v1/spark?coin={ex}&amp;side=up&amp;usd=100000</code></h2>
      <pre className="code" style={{ marginTop: 12 }}>{sample}</pre>
      <p className="note">Computed from the stored inputs when this page was rendered, the same code the endpoint runs.</p>
    </>
  );
}

function Limits({ board }: { board: BoardT }) {
  const hl = board?.hlConvention;
  return (
    <>
      <h2 id="limits">Limits</h2>
      <ul>
        <li><b>Fuel is modelled, not read.</b> Leverage mix, hedged share and entry window are assumptions. k moves about ×2 between Cautious and Hot; every rating shows that range.</li>
        <li><b>Hedged share is a per-token assumption.</b> Majors such as SOL carry far more basis and market-making OI than the long tail, so they use a higher hedged share. It is an assumption, not a measurement.</li>
        <li><b>CEX depth beyond ±2% is extrapolated</b> with (x / 2%)ᵉ. Coingecko reports only ±2%.</li>
        <li><b>Index constituents are public for few venues.</b> v1.3 reads every usable spot book instead of Hyperliquid&apos;s oracle set, and shows each venue&apos;s index constituents on the market page where they are published; where they are not, depth on the venues behind a perp&apos;s index is an approximation.</li>
        <li><b>Arbitrage lag.</b> We sum depth across linked venues; in fast squeezes arbitrage lags. POPCAT&apos;s perp ran about 20% over spot. The book spark is a second line for Hyperliquid markets only.</li>
        <li><b>Hyperliquid&apos;s open interest convention.</b> Its API reports {hl ? hl.median.toFixed(3) : "about 2"}× what Coingecko reports for the same markets (median of {hl?.n ?? "—"}, 10th–90th percentile {hl ? `${hl.p10.toFixed(3)}–${hl.p90.toFixed(3)}` : "—"}). We use Coingecko&apos;s one-sided figures everywhere and show the two-sided case on each market page.</li>
        <li><b>Long-tail venues.</b> Coingecko&apos;s aggregate OI includes venues beyond the 13 we scan, often about twice their sum. Each market page shows the class with only the ten.</li>
        <li><b>trust_score is null</b> on every spot ticker today, so the venue filter is a fixed list.</li>
        <li><b>Reserve math fails on concentrated and bin pools.</b> That is why Jupiter quotes are the measurement.</li>
        <li><b>No history of OI or depth</b> exists in Coingecko, so the case files mix measured, cited and estimated inputs, each labelled.</li>
        <li><b>Book-only manipulation on venues other than Hyperliquid</b> is invisible to the spot model.</li>
      </ul>
      <h2 id="changelog">Changelog</h2>
      <ul>
        <li><b>Dec 2 2026.</b> Model v1 live on the first full scan ({board ? utc(board.at) : "—"}): {board?.slats.length ?? 0} markets, calibration log opened. Extreme override narrowed to Solana-only firebreaks (no oracle-venue depth), because the literal rule would rate every CEX-listed token Extreme. Jupiter “no route” rungs now cap the Solana leg instead of extrapolating.</li>
        <li><b>Dec 2 2026, prototype.</b> v0.1 (full cascade) rejected; v0.2 introduced the hedged share, brink floor and Spark@Q.</li>
      </ul>
      <p className="note">The class thresholds were fixed before scoring and the model is frozen for scoring from Dec 5 (it was chosen after Dec 3&apos;s flush); any later change ships as v2 beside v1.</p>
    </>
  );
}
