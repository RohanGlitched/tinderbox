import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getBoard, getMarket } from "@/lib/data";
import { SparkCalc } from "@/components/SparkCalc";
import { FuelMap } from "@/components/FuelMap";
import { CopyButton } from "@/components/CopyButton";
import { CgCredit, Chip, RangeBar, TokenImg, rangeWords } from "@/components/bits";
import { age, kfmt, label, move, pct, short, usd, utc } from "@/lib/format";
import { CASES } from "@/lib/cases";
import type { SideSummary } from "@/lib/types";

export const revalidate = 60;

export async function generateMetadata({ params }: { params: Promise<{ coin: string }> }): Promise<Metadata> {
  const { coin } = await params;
  const m = await getMarket(coin);
  if (!m) return { title: "Market not found" };
  return { title: `${m.symbol} fire danger: ${label(m.slat.worst.cls)}`, description: m.slat.sentence };
}

export default async function MarketPage({ params }: { params: Promise<{ coin: string }> }) {
  const { coin } = await params;
  const m = await getMarket(coin);
  if (!m) notFound();
  const board = await getBoard();
  const s = m.slat;
  const now = m.at;
  const caseFile = CASES.find((c) => c.coin === m.coin);
  const hlVenue = m.venues.find((v) => v.id === "hyperliquid");

  return (
    <div className="wrap">
      <nav className="note" style={{ marginTop: 20 }} aria-label="Breadcrumb"><Link href="/board">All markets</Link> / {m.symbol}</nav>
      <header style={{ marginTop: 14, display: "flex", flexWrap: "wrap", gap: 16, alignItems: "center" }}>
        <TokenImg src={m.image} alt="" />
        <h1 className="page-title">{m.symbol} perps</h1>
        {m.name.toLowerCase() !== m.symbol.toLowerCase() && <span className="muted">{m.name}</span>}
      </header>
      <p className="note" style={{ marginTop: 8, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        Solana mint <span className="num" title={m.mint}>{short(m.mint, 6)}</span> <CopyButton text={m.mint} label="Copy mint" />
        {m.mintInfo && <span>Decimals {m.mintInfo.decimals}. Mint authority {m.mintInfo.mintAuthority ? short(m.mintInfo.mintAuthority) : "none"}. Freeze authority {m.mintInfo.freezeAuthority ? short(m.mintInfo.freezeAuthority) : "none"}.</span>}
      </p>

      <section className="cols" style={{ marginTop: 24 }} aria-label="Ratings by side">
        <SideCard s={s.up.central} range={{ cautious: s.up.cautious.cls, central: s.up.central.cls, hot: s.up.hot.cls }} worst={s.worst.side === "up"} />
        <SideCard s={s.down.central} range={{ cautious: s.down.cautious.cls, central: s.down.central.cls, hot: s.down.hot.cls }} worst={s.worst.side === "down"} />
      </section>
      {s.stale.length > 0 && <p className="status" data-k="error" style={{ marginTop: 16 }}>This rating is greyed: {s.stale.join("; ")}.</p>}

      <p className="readout" style={{ marginTop: 24, maxWidth: "52ch" }}>{s.sentence}</p>
      <p style={{ marginTop: 14 }}><Link className="btn btn-primary" href={`/watch?coin=${m.coin}`}>Watch {m.symbol} for 30 days</Link></p>

      <section className="section" aria-labelledby="ign">
        <h2 id="ign">Ignition chart</h2>
        <p className="lede">Drag the spend or type one. The readout uses the same model as the rating, on the same stored inputs.</p>
        <SparkCalc inputs={m.inputs} symbol={m.symbol} coin={m.coin} ladderAt={m.ladder?.at ?? null} initial={{ side: s.worst.side, spend: 100_000 }} />
        <CgCredit onchain jup />
      </section>

      <section className="section" aria-labelledby="fuel">
        <h2 id="fuel">Fuel by venue</h2>
        <p className="lede">Open interest per venue from Coingecko&apos;s derivatives exchange tickers. The rating uses the aggregate across all venues ({usd(m.underlying.oi)}).</p>
        <div className="tbl-wrap" style={{ marginTop: 16 }}>
          <table className="tbl cards">
            <thead><tr><th>Venue</th><th className="r">Open interest</th><th className="r">Funding</th><th className="r">Max leverage</th><th>Tickers</th></tr></thead>
            <tbody>
              {m.venues.map((v) => (
                <tr key={v.id}>
                  <td data-l="">{v.name}{v.solana ? " (Solana)" : ""}</td>
                  <td data-l="Open interest" className="r num">{usd(v.oi)}</td>
                  <td data-l="Funding" className="r num">{v.funding != null ? `${v.funding.toFixed(4)}%` : "—"}</td>
                  <td data-l="Max leverage" className="r num">{v.maxLev ? `${v.maxLev}x` : "20x assumed"}</td>
                  <td data-l="Tickers" className="muted" style={{ fontSize: 14 }}>{v.symbols.join(", ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="kv" style={{ marginTop: 16 }}>
          <dt>Aggregate OI</dt><dd className="num">{usd(m.underlying.oi)} {m.underlying.parts.length > 1 && <span className="muted">({m.underlying.parts.map((p) => `${p.id} ${usd(p.oi)}`).join(" plus ")})</span>}</dd>
          <dt>OI change</dt><dd className="num">{pct((m.underlying.oiCh1h ?? NaN) / 100, 2, true)} in 1 h, {pct((m.underlying.oiCh24h ?? NaN) / 100, 1, true)} in 24 h</dd>
          <dt>Funding (aggregate)</dt><dd className="num">{m.underlying.funding != null ? `${m.underlying.funding.toFixed(4)}%` : "—"}</dd>
          {m.hl && <><dt>Hyperliquid API</dt><dd className="num">{usd(m.hl.oiApiUsd)} as reported, {usd(m.hl.oiApiUsd / 2)} one-sided. Coingecko lists {usd(hlVenue?.oi)}.</dd></>}
          {m.folds.length > 0 && <><dt>Symbol folds</dt><dd>{m.folds.join("; ")}</dd></>}
        </dl>
        <p className="note" style={{ marginTop: 10 }}>Funding and OI change are wind: shown for context, never part of the v1 rating.</p>
      </section>

      <section className="section" aria-labelledby="fb">
        <h2 id="fb">Firebreak by venue</h2>
        <p className="lede">Spot that arbitrage connects to the perp price: the venues behind Hyperliquid&apos;s oracle, and Solana DEX pools.</p>
        <div className="cols" style={{ marginTop: 16 }}>
          <div className="span-6">
            <h3 style={{ fontSize: 21 }}>Oracle venues, ±2% depth</h3>
            <table className="tbl cards" style={{ marginTop: 10 }}>
              <thead><tr><th>Venue and pair</th><th className="r">Buy +2%</th><th className="r">Sell −2%</th></tr></thead>
              <tbody>
                {m.depth.venues.length ? m.depth.venues.map((v, i) => (
                  <tr key={i}><td data-l="">{v.name} {v.pair}</td><td data-l="Buy +2%" className="r num">{usd(v.up)}</td><td data-l="Sell −2%" className="r num">{usd(v.down)}</td></tr>
                )) : <tr><td data-l="">No oracle venue lists {m.symbol} spot: Solana is the whole firebreak.</td><td /><td /></tr>}
                <tr><td data-l=""><b>Total</b></td><td data-l="Buy +2%" className="r num"><b>{usd(m.depth.up)}</b></td><td data-l="Sell −2%" className="r num"><b>{usd(m.depth.down)}</b></td></tr>
              </tbody>
            </table>
            <CgCredit />
          </div>
          <div className="span-6">
            <h3 style={{ fontSize: 21 }}>Solana pools</h3>
            <table className="tbl cards" style={{ marginTop: 10 }}>
              <thead><tr><th>Pool</th><th>Type</th><th className="r">Reserve</th><th className="r">24 h volume</th></tr></thead>
              <tbody>
                {m.pools.slice(0, 6).map((p) => (
                  <tr key={p.address}>
                    <td data-l=""><a href={`https://www.geckoterminal.com/solana/pools/${p.address}`} rel="noopener">{p.name}</a> <span className="muted" style={{ fontSize: 13 }}>{p.dex}</span></td>
                    <td data-l="Type">{p.type === "cpmm" ? "Constant product" : p.type === "clmm" ? "Concentrated" : p.type === "dlmm" ? "Bins (DLMM)" : "Other"}</td>
                    <td data-l="Reserve" className="r num">{usd(p.reserveUsd)}</td>
                    <td data-l="24 h volume" className="r num">{usd(p.vol24)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <CgCredit onchain />
          </div>
        </div>

        <h3 style={{ fontSize: 21, marginTop: 32 }}>Jupiter ladder: what each size costs on Solana now</h3>
        {m.ladder ? (
          <>
            <table className="tbl cards" style={{ marginTop: 10 }}>
              <thead><tr><th>Size</th><th className="r">Buy, average cost</th><th className="r">Sell, average cost</th><th>Buy route</th></tr></thead>
              <tbody>
                {m.ladder.buy.map((b) => {
                  const sl = m.ladder!.sell.find((x) => x.usd === b.usd);
                  return (
                    <tr key={b.usd}>
                      <td data-l="">{usd(b.usd, { exact: true })}</td>
                      <td data-l="Buy" className="r num">{pct(b.impact, 2)}</td>
                      <td data-l="Sell" className="r num">{sl ? pct(sl.impact, 2) : "no route"}</td>
                      <td data-l="Route" className="muted" style={{ fontSize: 14 }}>{[...new Set(b.route)].join(", ")}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="note" style={{ marginTop: 8 }}>Average execution against a $100 quote, from {m.ladder.source} at {utc(m.ladder.at)}. {m.ladder.errors.length ? `${m.ladder.errors.length} sizes returned no route.` : "Every size routed."}</p>
          </>
        ) : <p className="status">No Jupiter ladder yet for {m.symbol}. The next sweep fills it.</p>}

        {m.inputs.book && m.hl && (
          <>
            <h3 style={{ fontSize: 21, marginTop: 32 }}>Hyperliquid book spark</h3>
            <p className="measure" style={{ marginTop: 8 }}>
              The perp&apos;s own book against Hyperliquid&apos;s own fuel ({usd(hlVenue?.oi)} one-sided, {m.hl.maxLev}x cap). This is the path POPCAT and FARTCOIN went through.
            </p>
            <table className="tbl cards" style={{ marginTop: 10 }}>
              <thead><tr><th>Side</th><th className="r">Q</th><th className="r">Move</th><th className="r">Book spark</th><th className="r">k</th><th>Class</th></tr></thead>
              <tbody>
                {(["up", "down"] as const).map((sd) => {
                  const b = s.book[sd];
                  return b ? (
                    <tr key={sd}>
                      <td data-l="">{sd === "up" ? "▲ Squeeze" : "▼ Cascade"}</td>
                      <td data-l="Q" className="r num">{usd(b.q)}</td>
                      <td data-l="Move" className="r num">{move(b.moveQ, sd)}</td>
                      <td data-l="Book spark" className="r num">{usd(b.spark)}</td>
                      <td data-l="k" className="r num">{kfmt(b.k)}</td>
                      <td data-l="Class"><Chip c={b.cls} /></td>
                    </tr>
                  ) : null;
                })}
              </tbody>
            </table>
            <p className="note" style={{ marginTop: 8 }}>Book from Hyperliquid l2Book at {utc(m.hl.at)}, extended with a √ curve beyond the last level shown.</p>
          </>
        )}
      </section>

      <section className="section" aria-labelledby="fm">
        <h2 id="fm">Fuel map</h2>
        <p className="lede">Where the liquidation prices sit, modelled from 14 days of Coingecko hourly prices weighted by volume and the Central leverage mix.</p>
        <div style={{ marginTop: 16 }}><FuelMap up={m.fuelBands.up} down={m.fuelBands.down} symbol={m.symbol} /></div>
      </section>

      <section className="section" aria-labelledby="ab">
        <h2 id="ab">Without this source</h2>
        <p className="lede">The class with each source removed (Central). If a source never changed anything, it would not belong in the rating.</p>
        <table className="tbl cards" style={{ marginTop: 16 }}>
          <thead><tr><th>Inputs</th><th>▲ Squeeze</th><th>▼ Cascade</th></tr></thead>
          <tbody>
            {m.ablations.map((a) => (
              <tr key={a.label}>
                <td data-l="">{a.label}</td>
                <td data-l="▲ Squeeze"><Chip c={a.up.cls} /> <span className="num muted">k {kfmt(a.up.k)}</span></td>
                <td data-l="▼ Cascade"><Chip c={a.down.cls} /> <span className="num muted">k {kfmt(a.down.k)}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="section cols" aria-labelledby="cap">
        <div className="span-6">
          <h2 id="cap">Suggested OI cap</h2>
          <p className="lede">The open interest at which the worse side would rate k = 1.5 (the top of Moderate), with today&apos;s firebreak and entry prices.</p>
        </div>
        <dl className="kv span-6" style={{ fontSize: 17, alignContent: "start" }}>
          <dt>Now</dt><dd className="num">{usd(m.oiCap.current)}, k = {kfmt(s.worst.k)}</dd>
          <dt>Cap</dt><dd className="num"><b>{usd(m.oiCap.cap)}</b> {m.oiCap.cap != null && m.oiCap.cap < m.oiCap.current ? `(${pct(1 - m.oiCap.cap / m.oiCap.current, 0)} below today)` : "(above today)"}</dd>
          <dt>Why it scales</dt><dd>Spark@Q depends on the firebreak and on where positions were opened, not on how many there are. Double the OI and k doubles.</dd>
        </dl>
      </section>

      <section className="section" aria-labelledby="cal">
        <h2 id="cal">Calibration on this token</h2>
        <p className="lede">Reserve math (all pools treated as constant-product) against the measured Jupiter quote. Positive error means the reserves predicted a higher cost than Jupiter found.</p>
        {m.calibration ? (
          <>
            <table className="tbl cards" style={{ marginTop: 16 }}>
              <thead><tr><th>Size</th><th className="r">Buy model</th><th className="r">Buy Jupiter</th><th className="r">Error</th><th className="r">Sell model</th><th className="r">Sell Jupiter</th><th className="r">Error</th></tr></thead>
              <tbody>
                {m.calibration.rows.filter((r) => r.side === "up").map((r) => {
                  const d = m.calibration!.rows.find((x) => x.side === "down" && x.usd === r.usd);
                  return (
                    <tr key={r.usd}>
                      <td data-l="">{usd(r.usd, { exact: true })}</td>
                      <td data-l="Buy model" className="r num">{pct(r.model, 2)}</td>
                      <td data-l="Buy Jupiter" className="r num">{pct(r.jup, 2)}</td>
                      <td data-l="Error" className="r num">{pct(r.err, 2, true)}</td>
                      <td data-l="Sell model" className="r num">{d ? pct(d.model, 2) : "—"}</td>
                      <td data-l="Sell Jupiter" className="r num">{d ? pct(d.jup, 2) : "—"}</td>
                      <td data-l="Error" className="r num">{d ? pct(d.err, 2, true) : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="note" style={{ marginTop: 8 }}>Pools: {usd(m.calibration.perSide * 2)} total reserve, {pct(m.calibration.cpmmShare, 0)} of it in constant-product pools (dominant type: {m.calibration.dominant}). Jupiter is the measurement; reserves are the fallback.</p>
          </>
        ) : <p className="status">No sweep yet.</p>}
      </section>

      {caseFile && (
        <section className="section" aria-labelledby="cf">
          <h2 id="cf">Case file</h2>
          <p className="lede">{m.symbol} has a case file: {caseFile.kindLabel.toLowerCase()} on {caseFile.venue}, {caseFile.date}. <Link href={`/cases/${caseFile.slug}`}>Read the {caseFile.token} case file</Link>.</p>
        </section>
      )}

      <section className="section" aria-labelledby="inp">
        <h2 id="inp">Inputs and timestamps</h2>
        <table className="tbl cards" style={{ marginTop: 16 }}>
          <thead><tr><th>Input</th><th>Fetched</th><th className="r">Age at rating</th></tr></thead>
          <tbody>
            {Object.entries(m.timestamps).map(([k, t]) => (
              <tr key={k}><td data-l="">{k}</td><td data-l="Fetched">{utc(t)}</td><td data-l="Age" className="r">{age(t, now)}</td></tr>
            ))}
          </tbody>
        </table>
        <p className="note" style={{ marginTop: 10 }}>Rated {utc(m.at)} with model {m.version}. Any input older than 2 h greys the rating. Board root {board?.merkle.root.slice(0, 16)}…</p>
        <p style={{ marginTop: 16, display: "flex", gap: 12, flexWrap: "wrap" }}>
          <a className="btn" href={`/api/v1/market/${m.coin}`}>This market as JSON</a>
          <Link className="btn" href={`/spark?coin=${m.coin}`}>Open in the calculator</Link>
        </p>
      </section>
    </div>
  );
}

function SideCard({ s, range, worst }: { s: SideSummary; range: { cautious: SideSummary["cls"]; central: SideSummary["cls"]; hot: SideSummary["cls"] }; worst: boolean }) {
  const up = s.side === "up";
  return (
    <div className="span-6" style={{ borderTop: `4px solid var(--c-${s.cls})`, paddingTop: 14 }}>
      <p style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ fontWeight: 600 }}>{up ? "▲ Short squeeze" : "▼ Long cascade"}</span>
        <Chip c={s.cls} />
        <RangeBar {...range} />
        {worst && <span className="note">worse side</span>}
      </p>
      <p className="note" style={{ marginTop: 4 }}>{rangeWords(range)}.</p>
      <dl className="kv" style={{ marginTop: 10 }}>
        <dt>Leveraged OI</dt><dd className="num">{usd(s.levOi)}</dd>
        <dt>Q (10%)</dt><dd className="num">{usd(s.q)} at {move(s.moveQ, s.side)}</dd>
        <dt>Spark@Q</dt><dd className="num">{usd(s.spark)}: {usd(s.sparkCex)} oracle venues, {usd(s.sparkSolana)} Solana</dd>
        <dt>Ignition k</dt><dd className="num">{kfmt(s.k)}</dd>
        <dt>Spread</dt><dd className="num">{s.spread.capped ? "runs off the scale" : `${move(s.spread.finalMove, s.side)}, ${usd(s.spread.burn)} burned`} in {s.spread.steps} steps</dd>
        <dt>Fuel ratio</dt><dd className="num">Open interest is {s.fuelRatio5 >= 100 ? Math.round(s.fuelRatio5).toLocaleString("en-US") : s.fuelRatio5.toFixed(1)}× the spot that a 5% move takes</dd>
      </dl>
      {s.solanaOnlyOverride && <p className="note" style={{ marginTop: 6 }}>Extreme by the Solana-only rule: no oracle-venue depth and a spark under $100k.</p>}
    </div>
  );
}
