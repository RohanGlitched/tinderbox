import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getBoard, getMarket } from "@/lib/data";
import { TableMore } from "@/components/TableMore";
import { Fold } from "@/components/Fold";
import { MFold } from "@/components/MFold";
import { SectionNav } from "@/components/SectionNav";
import { SparkCalc } from "@/components/SparkCalc";
import { FuelMap } from "@/components/FuelMap";
import { CopyButton } from "@/components/CopyButton";
import { ContextSeries } from "@/components/ContextSeries";
import { V17Lines, HeldLine } from "@/components/V17Lines";
import { CannotChip, FlagList, CgCredit, Chip, PageHead, RangeBar, TokenImg, rangeWords } from "@/components/bits";
import { LadderChart } from "@/components/terminal/LadderChart";
import { IndexList, Paths, PerpBooks, Positioning, SensTable, TracedBar } from "@/components/V13";
import { HistoryChart } from "@/components/HistoryChart";
import { age, kfmt, label, move, pct, short, usd, utc } from "@/lib/format";
import { CASES } from "@/lib/cases";
import { LivePrice } from "@/components/LivePrice";
import { solanaOverall } from "@/app/_lib/solana";
import { firebreak } from "@/lib/model/model";
import { SCENARIOS } from "@/lib/model/params";
import { curveFor } from "@/app/_lib/terminal";
import { kBandOf, kBandText } from "@/app/_lib/kband";
import { getRatingHistory } from "@/app/_lib/history";
import type { SideSummary } from "@/lib/types";

export const revalidate = 60;
export async function generateStaticParams() {
  const b = await getBoard();
  return (b?.slats ?? []).map((s) => ({ coin: s.coin }));
}

export async function generateMetadata({ params }: { params: Promise<{ coin: string }> }): Promise<Metadata> {
  const { coin } = await params;
  const m = await getMarket(coin);
  if (!m) return { title: "Market not found" };
  const title = m.slat.cannotRate ? `${m.symbol}: cannot rate` : `${m.symbol} fire danger: ${label(m.slat.worst.cls)}`;
  const description = m.slat.cannotRate ? ((m.slat.flags ?? []).find((f) => f.severity === "block")?.message ?? `${m.symbol} stays on the board but is not rated.`) : m.slat.sentence;
  const img = `/api/og/${m.coin}`;
  return { title, description, alternates: { canonical: `/m/${m.coin}` }, openGraph: { type: "website", siteName: "Tinderbox", title, description, url: `/m/${m.coin}`, images: [{ url: img, width: 1200, height: 630, alt: title }] }, twitter: { card: "summary_large_image", title, description, images: [img] } };
}

export default async function MarketPage({ params }: { params: Promise<{ coin: string }> }) {
  const { coin } = await params;
  const m = await getMarket(coin);
  if (!m) notFound();
  const [board, hist] = await Promise.all([getBoard(), getRatingHistory(m.coin)]);
  const s = m.slat;
  const w = s.worst;
  const now = m.at;
  const up = w.side === "up";
  const caseFile = CASES.find((c) => c.coin === m.coin);
  const hlVenue = m.venues.find((v) => v.id === "hyperliquid");
  const curve = curveFor(m.inputs, w.side, m.params?.central ?? SCENARIOS.central, w.spark, w.path ?? "spot");
  const totalVenueOi = m.venues.reduce((a, v) => a + v.oi, 0) || 1;
  const kv = kfmt(w.k);
  const kb = kBandOf(s);
  const spot2 = firebreak(m.inputs, w.side, m.params?.central ?? SCENARIOS.central, "spot")(0.02);
  const pathName = w.path === "index" ? `the ${w.indexVenue ?? "exchange"} index` : w.path === "perp" ? "the perp books" : "the spot books";
  const solOverall = solanaOverall(board);
  const aggOi = s.aggregateOi ?? totalVenueOi;
  const fl = m.float ?? s.float ?? null;
  const untraced = Math.max(0, aggOi - totalVenueOi);

  return (
    <>
      <PageHead crumbs={[{ href: "/board", label: "Board" }, { label: m.symbol }]} title={<span className="mh-t"><TokenImg src={m.image} size={52} />{m.symbol} perps</span>} sub={m.name.toLowerCase() !== m.symbol.toLowerCase() ? m.name : undefined}>
        <div data-c={s.cannotRate ? "none" : w.cls}>
          <div className="row" style={{ marginTop: 16, alignItems: "center" }}>
            {s.cannotRate ? <CannotChip /> : <Chip c={w.cls} />}
            {s.cannotRate ? <span className="note">No class is given to this market.</span> : <>
              <span className="tag">{up ? "▲ short squeeze side" : "▼ long cascade side"}</span>
              <RangeBar {...s.range} />
              <span className="note">{(() => {
                const st = s.v16?.classStability;
                const mv = st && !st.firm ? (st.higher && (!st.lower || st.higher.rows >= st.lower.rows) ? st.higher : st.lower) : null;
                return mv && st ? `${rangeWords(s.range)}; ${mv.rows} of ${st.rows} sensitivity checks move it to ${label(mv.cls)}` : rangeWords(s.range);
              })()}</span>
            </>}
          </div>
          {s.cannotRate && (
            <div style={{ marginTop: 16, maxWidth: 820 }}>
              <p className="bigsent" style={{ marginBottom: 12 }}>{(s.flags ?? []).some((f) => f.code === "coverage_below_floor") ? <>We cannot rate {m.symbol}: we read only {pct(s.coverage?.tracedShare ?? 0, 0)} of its open interest, and the floor is {pct(s.coverage?.floor ?? 0.25, 0)}.</> : <>We cannot rate {m.symbol}: its inputs fail our sanity checks.</>}</p>
              <FlagList flags={(s.flags ?? []).filter((f) => f.severity === "block")} />
              <p className="note" style={{ marginTop: 10 }}>The market stays on the board but is left out of the counts and the daily seal, and is never scored. The figures below are shown for transparency, not as a rating. <Link href="/docs#cannot-rate">What this means</Link> · <Link href="/docs/audit">Numbers audit</Link></p>
            </div>
          )}
          {!s.cannotRate && <p className="bigsent"><b>{usd(w.spark)}</b> of {up ? "spot buying" : "spot selling"} puts <span className="n">{usd(w.q)}</span> of leveraged {up ? "shorts" : "longs"} inside the liquidation range: <span className="n">{kv}×</span> ignition.</p>}
          {!s.cannotRate && <div style={{ maxWidth: 820 }}><HeldLine cls={w.cls} smooth={w.smoothing ? { n: w.smoothing.n, windowMin: w.smoothing.windowMin, rawK: w.smoothing.rawK, rawCls: w.smoothing.rawCls, held: w.smoothing.held, heldReason: (w.smoothing as { heldReason?: string | null }).heldReason ?? null } : null} /><V17Lines r24={w.range24h ?? null} smooth={w.smoothing ? { n: w.smoothing.n, windowMin: w.smoothing.windowMin, rawK: w.smoothing.rawK, rawCls: w.smoothing.rawCls, held: w.smoothing.held, heldReason: (w.smoothing as { heldReason?: string | null }).heldReason ?? null } : null} spread={s.scenarioSpread ? { text: s.scenarioSpread.text, wide: s.scenarioSpread.wide } : null} /></div>}
          {!s.cannotRate && s.v16 && <div className="note" style={{ maxWidth: 820, marginTop: 6 }}>
            <p style={{ margin: 0 }}>Set by {s.v16.hero.setBy.text}. {s.v16.hero.qBasis.replace(/\s*\(docs\/LIQ-CHECK\.md\)/g, "")} <Link href="/docs/liq-check">Why we say &ldquo;inside the liquidation range&rdquo;</Link>.</p>
            <p style={{ margin: "4px 0 0" }}>{s.freshness ? <>Input ages: {s.freshness.oiOwn.length ? `exchange open interest ${Math.max(...s.freshness.oiOwn.map((x) => x.ageMin))} min, ` : ""}perp books up to {s.freshness.perpBooks.length ? Math.max(...s.freshness.perpBooks.map((x) => x.ageMin)) : "n/a"} min, spot books up to {s.freshness.spotBooks.length ? Math.max(...s.freshness.spotBooks.map((x) => x.ageMin)) : "n/a"} min.</> : <>Inputs are at most {s.v16.hero.oldestMin} min old.</>}</p>
          </div>}
          <div className="metrics" style={s.cannotRate ? { opacity: 0.72 } : undefined}>
            <div className="metric"><div className="lab">Fuel</div><div className="v">{usd(w.levOi)}</div><small>{up ? "Short" : "Long"} positions a move can force-close, of {usd(s.tracedOi ?? m.underlying.oi)} traced open interest{s.aggregateOi && s.aggregateOi > (s.tracedOi ?? 0) * 1.02 ? ` (${usd(s.aggregateOi)} counting venues we do not read)` : ""}.</small></div>
            <div className="metric"><div className="lab">Firebreak</div><div className="v">{usd(w.firebreak2)}</div><small>{w.path === "index" ? <>Moves {pathName} 2%, the path that sets the rating. Moving the spot price 2% on the spot books alone takes {usd(spot2)}.</> : w.path === "perp" ? <>Moves the price 2% through the perp order books we read, the path that sets the rating. The spot books alone would take {usd(spot2)}.</> : <>Moves the spot price 2%, across the exchange spot books we read and Solana.</>}</small></div>
            <div className="metric"><div className="lab">Spark</div><div className="v">{usd(w.spark)}</div><small>Moves {pathName} {(w.moveQ * 100).toFixed(1)}% and puts {usd(w.q)} of leveraged {up ? "shorts" : "longs"} inside the range.</small></div>
            <div className="metric"><div className="lab">Ignition k</div><div className="v">{kv}×</div><small>Each $1 of spot puts ${kv} of leveraged positions inside the range{kb ? <> ({kBandText(kb, kfmt)}{kb.source === "scenarios" ? ", across the three scenarios" : ""})</> : null}. Low is under 0.5, Extreme is 10 or more, with a 10% hold at each edge.</small></div>
            <div className="metric sol"><div className="lab">Solana share</div><div className="v">{pct(w.solanaShare, 0)}</div><small>{w.solanaShare >= 0.005 ? <>of the spark ({usd(w.sparkSolana)}) is Solana liquidity. </> : <>{m.symbol}&apos;s spot and index trade on exchanges, so Solana carries none of this spark. </>}{s.v16 ? <>Solana perp venues hold at least {pct(s.v16.solanaFuel.solanaShare, 1)} of the traced open interest (a floor: Drift cannot be read{s.v16.solanaFuel.jupiter ? `; Jupiter Perps on-chain, ${usd(s.v16.solanaFuel.jupiter.longOi)} long, ${usd(s.v16.solanaFuel.jupiter.shortOi)} short` : ""}). </> : null}Across the whole board Solana carries {solOverall ? pct(solOverall.share, 0) : "…"} of the spark.</small></div>
          </div>
          <div className="row" style={{ marginTop: 22 }}>
            {!s.cannotRate && <Link className="btn primary" href={`/watch?coin=${m.coin}`}>Watch {m.symbol} for 30 days</Link>}
            <Link className="btn" href={`/spark/${m.coin}?side=${w.side}&path=${w.path ?? "spot"}&usd=${Math.round(w.spark)}`}>Open in the calculator</Link>
            <a className="btn" href={`/api/v1/market/${m.coin}`}>This market as JSON</a>
          </div>
          <p className="note" style={{ marginTop: 14, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <LivePrice coin={m.coin} symbol={m.symbol} price={m.underlying.price ?? null} at={m.at} />
            Solana mint <span className="num" title={m.mint}>{short(m.mint, 6)}</span> <CopyButton text={m.mint} label="Copy mint" />
            {m.mintInfo && <span>Decimals {m.mintInfo.decimals}. Mint authority {m.mintInfo.mintAuthority ? short(m.mintInfo.mintAuthority) : "none"}. Freeze authority {m.mintInfo.freezeAuthority ? short(m.mintInfo.freezeAuthority) : "none"}.</span>}
          </p>
          {s.stale.length > 0 && <p className="status" data-k="error" style={{ marginTop: 16 }}>This rating is greyed: {s.stale.join("; ")}.</p>}
        </div>
      </PageHead>
      <SectionNav items={[
        { id: (s.flags ?? []).some((f) => f.severity !== "block") ? "flags" : "how", label: "Verdict", also: ["flags", "how", "sides"] },
        { id: "ladder", label: "Ladder", also: ["hist"] },
        { id: "venues", label: "Venues", also: ["fuel"] },
        { id: "fb", label: "Firebreak", also: ["jl"] },
        { id: "cap", label: "Cap", also: ["sens"] },
        { id: "ab", label: "Method", also: ["cal", "cf", "inp"] },
      ]} />

      {(s.flags ?? []).some((f) => f.severity !== "block") && (
        <section className="body-sec" aria-labelledby="flags">
          <div className="body-in">
            <h2 id="flags">{(s.flags ?? []).some((f) => f.severity === "warn") ? "Read with care" : "Notes on the inputs"}</h2>
            <p className="lede">The sanity gate checks every rating. These are the other points it raised for {m.symbol}{s.cannotRate ? "." : "; the rating above stands, with these caveats."}</p>
            <FlagList flags={(s.flags ?? []).filter((f) => f.severity !== "block")} />
          </div>
        </section>
      )}

      {!s.cannotRate && (
        <section className="body-sec" aria-labelledby="how">
          <div className="body-in">
            <h2 id="how">How the rating was set</h2>
            <p className="lede">Three things decide it: how much open interest we can trace, which of three firebreaks is weakest, and who holds the positions.</p>
            <TracedBar s={s} />
            <Paths w={w} />
            <p className="note" style={{ marginTop: 10 }}><b>Why the worst path:</b> a cascade runs through the cheapest route to the price, so the rating is the highest k of the paths, on the worse side. Showing all three is how you can see which assumption is carrying it.</p>
            <h3 style={{ margin: "30px 0 8px", font: "600 22px var(--cond)" }}>Who holds the positions</h3>
            <MFold label="Show who holds the positions"><Positioning s={s} ls={m.ls} /></MFold>
          </div>
        </section>
      )}

      <section className="body-sec alt" aria-labelledby="sides">
        <div className="body-in">
          <h2 id="sides">Both sides of the market</h2>
          <p className="lede">The rating is the worse of the two sides. Squeezes hurt shorts when spot is bought, cascades hurt longs when spot is sold.</p>
          <MFold label="Show both sides">
          <div className="sides">
            <SideCard s={s.up.central} range={{ cautious: s.up.cautious.cls, central: s.up.central.cls, hot: s.up.hot.cls }} worst={w.side === "up"} />
            <SideCard s={s.down.central} range={{ cautious: s.down.cautious.cls, central: s.down.central.cls, hot: s.down.hot.cls }} worst={w.side === "down"} />
          </div>
          </MFold>
        </div>
      </section>

      <section className="body-sec alt" aria-labelledby="ladder">
        <div className="body-in">
          <h2 id="ladder">Liquidation ladder</h2>
          <p className="lede">How many dollars of leveraged positions each dollar of spot puts inside the liquidation range, for the worse side ({up ? "spot buying" : "spot selling"}). The dashed line is Q, the white line is the spark.</p>
          <div className="cols2 ladder2">
            <div>
          <div className="chartbox" data-c={w.cls}>
            <div className="lc-d"><LadderChart curve={curve} q={w.q} spark={w.spark} side={w.side} cls={w.cls} W={760} H={300} big /></div>
            <div className="lc-m"><LadderChart curve={curve} q={w.q} spark={w.spark} side={w.side} cls={w.cls} W={350} H={290} big /></div>
          </div>
            </div>
            <div>
          <h3 style={{ margin: "0 0 6px", font: "600 22px var(--cond)" }}>Try your own spend</h3>
          <MFold label="Show the calculator">
          <p className="note" style={{ marginBottom: 14 }}>Drag the spend or type one. The readout uses the same model as the rating, on the same stored inputs.</p>
          <SparkCalc inputs={m.inputs} symbol={m.symbol} coin={m.coin} ladderAt={m.ladder?.at ?? null} params={m.params} cls={w.cls} rated={(w as { pathUsed?: "spot" | "perp" | "index" }).pathUsed ?? w.path ?? "spot"} initial={{ side: w.side, spend: Math.round(w.spark), path: (w as { pathUsed?: "spot" | "perp" | "index" }).pathUsed ?? w.path ?? "spot" }} compact />
          </MFold>
            </div>
          </div>
          <CgCredit onchain jup />
        </div>
      </section>

      <section className="body-sec" aria-labelledby="hist">
        <div className="body-in">
          <h2 id="hist">Rating history, last 24 hours and before</h2>
          <p className="lede">Each dot is one stored rating read of this market (every 15 minutes since the board started, hourly before). The class and k are for the worse side. A market that is calm one hour and Extreme the next is a finding in itself.</p>
          {m.wind && <p className="note" style={{ marginTop: 6 }}>Context now: open interest {usd(m.underlying.oi)}{m.wind.oiChange24hPct != null ? `, ${m.wind.oiChange24hPct >= 0 ? "up" : "down"} ${Math.abs(m.wind.oiChange24hPct).toFixed(1)}% in 24 h` : ""}{m.wind.hlFundingHourlyPct != null ? `; Hyperliquid funding ${m.wind.hlFundingHourlyPct.toFixed(4)}% an hour` : ""}. Open interest and funding over the same reads are charted below the rating history.</p>}
          <MFold label="Show the history">
          {hist.length >= 2 ? (
            <><div className="chartbox"><HistoryChart pts={hist} symbol={m.symbol} /></div>
            <ContextSeries pts={hist} /></>
          ) : (
            <p className="status">Only {hist.length} stored run so far, so there is no line to draw yet. Runs are kept hourly and the chart fills in as they accumulate.</p>
          )}
          {hist.length > 0 && (
            <div style={{ marginTop: 16 }}>
              <TableMore noun="runs" limit={5}
                head={<tr><th>Run</th><th>Rating</th><th className="r">Spark</th><th className="r">Sets off</th><th className="r">k</th></tr>}
                rows={[...hist].reverse().slice(0, 12).map((h) => (
                  <tr key={h.at}><td>{utc(h.at)}</td><td><Chip c={h.cls} /></td><td className="r num">{usd(h.spark)}</td><td className="r num">{usd(h.q)}</td><td className="r num">{kfmt(h.k)}×</td></tr>
                ))}
              />
            </div>
          )}
          </MFold>
        </div>
      </section>

      <section className="body-sec alt" aria-labelledby="venues">
        <div className="body-in">
          <h2 id="venues">Venues and fuel</h2>
          <p className="lede">Open interest per venue from Coingecko&apos;s derivatives exchange tickers. The rating uses the {usd(s.tracedOi ?? totalVenueOi)} traced to the venues listed here. The aggregate across every venue Coingecko lists is {usd(aggOi)}{s.unscannedShare ? `, of which ${pct(s.unscannedShare, 0)} sits on venues we do not read` : ""}; shares below are of that aggregate.</p>
          {s.v16?.solanaFuel && (() => { const sf = s.v16!.solanaFuel; return (
            <div className="note solfuel" style={{ margin: "10px 0 14px", maxWidth: 820 }}>
              <p style={{ margin: 0 }}><b>Solana-native fuel vs exchange fuel.</b> {sf.split.text} {sf.split.solanaNative.share > 0 ? <>Solana-native {usd(sf.split.solanaNative.oi)} ({pct(sf.split.solanaNative.share, sf.split.solanaNative.share < 0.1 ? 1 : 0)}), exchanges {usd(sf.split.cex.oi)} ({pct(sf.split.cex.share, 0)}).</> : null}</p>
              {sf.jupiter && <p style={{ margin: "6px 0 0" }}>Jupiter Perps: {sf.jupiter.convention} The rated side holds {usd(sf.jupiter.ratedSideOi)} ({sf.jupiter.ratedSide}s); counting only that side would make k {kfmt(sf.jupiter.kIfRatedSideCounted)}×.</p>}
              <p style={{ margin: "6px 0 0" }}>Drift: {sf.drift.status === "counted" ? `counted, ${usd(sf.drift.oiUsd)} one-sided on ${sf.drift.market}. ` : sf.drift.status === "not-listed" ? "no Drift perp for this token. " : sf.drift.status === "unverified" ? "a market was found but its decode failed the checks, so it is kept out. " : `read and verified (${usd(sf.drift.oiUsd)}), not counted. `}{sf.drift.status !== "not-listed" ? sf.drift.check : ""}</p>
            </div>
          ); })()}
          <MFold label="Show the venue table">
          <TableMore noun="venues" limit={8}
            head={<tr><th>Venue</th><th className="r">Open interest</th><th className="r">Share</th><th className="r">Funding</th><th className="r">Max leverage</th><th>Tickers</th></tr>}
            rows={m.venues.map((v) => (
              <tr key={v.id}>
                <td><b>{v.name}</b>{v.solana ? <span className="tag" style={{ marginLeft: 8 }}>Solana</span> : null}</td>
                <td className="r num">{usd(v.oi)}{v.oiOwn ? <span className="tag" style={{ marginLeft: 8 }} title={`The exchange's own open interest, read ${utc(v.oiOwn.at)}. Coingecko's aggregate figure was ${v.oiCg != null ? usd(v.oiCg) : "different"}.`}>own OI</span> : null}</td>
                <td className="r num">{pct(v.oi / aggOi, 0)}</td>
                <td className="r num">{v.funding != null ? `${v.funding.toFixed(4)}%` : "—"}</td>
                <td className="r num">{v.maxLev ? `${v.maxLev}x` : "20x assumed"}</td>
                <td className="muted" style={{ fontSize: 13 }}>{v.symbols.join(", ")}</td>
              </tr>
            ))}
            foot={<>{(() => { const dr = s.v16?.solanaFuel?.drift; if (!dr || dr.status === "counted") return null; return <tr><td><b>Drift</b> <span className="tag" style={{ marginLeft: 8 }}>Solana</span></td><td className="r num">{dr.status === "not-listed" ? "—" : usd(dr.oiUsd)}</td><td className="r num">—</td><td className="r num">—</td><td className="r num">{dr.maxLev ? `${dr.maxLev}x` : "—"}</td><td className="muted">{dr.status === "not-listed" ? "no Drift perp for this token" : dr.status === "unverified" ? "found, decode failed checks, not counted" : "read and verified, not counted"}</td></tr>; })()}{untraced > aggOi * 0.005 ? <tr><td><b>Not traced</b> <span className="muted">venues we do not read</span></td><td className="r num">{usd(untraced)}</td><td className="r num">{pct(untraced / aggOi, 0)}</td><td className="r num">—</td><td className="r num">—</td><td className="muted">not in the rating</td></tr> : undefined}</>}
          />
          </MFold>
        </div>
      </section>

      <Fold id="fuel" title="Open-interest detail and fuel map" hint="Show detail" alt>
          <dl className="kv">
            {fl?.oiToMcap != null && <><dt>OI ÷ market cap</dt><dd className="num">{fl.oiToMcap.toFixed(2)}× traced{fl.oiToMcapAggregate != null ? `, ${fl.oiToMcapAggregate.toFixed(2)}× aggregate` : ""} <span className="muted">(market cap {usd(fl.marketCap)}{fl.oiToVolume != null ? `; OI is ${fl.oiToVolume.toFixed(2)}× 24 h volume` : ""})</span></dd></>}
            <dt>Aggregate OI</dt><dd className="num">{usd(m.underlying.oi)} {m.underlying.parts.length > 1 && <span className="muted">({m.underlying.parts.map((p) => `${p.id} ${usd(p.oi)}`).join(" plus ")})</span>}</dd>
            <dt>OI change</dt><dd className="num">{pct((m.underlying.oiCh1h ?? NaN) / 100, 2, true)} in 1 h, {pct((m.underlying.oiCh24h ?? NaN) / 100, 1, true)} in 24 h</dd>
            <dt>Funding (aggregate)</dt><dd className="num">{m.underlying.funding != null ? `${m.underlying.funding.toFixed(4)}%` : "—"}</dd>
            {m.hl && <><dt>Hyperliquid API</dt><dd className="num">{usd(m.hl.oiApiUsd)} as reported, {usd(m.hl.oiApiUsd / 2)} one-sided. Coingecko lists {usd(hlVenue?.oi)}.</dd></>}
            {m.folds.length > 0 && <><dt>Symbol folds</dt><dd>{m.folds.join("; ")}</dd></>}
          </dl>
          <p className="note" style={{ marginTop: 10 }}>Funding and OI change are wind: shown for context, never part of the rating.</p>
          <h3 style={{ margin: "30px 0 6px", font: "600 22px var(--cond)" }}>Fuel map</h3>
          <p className="note" style={{ marginBottom: 14 }}>Where the liquidation prices sit, modelled from 14 days of Coingecko hourly prices weighted by volume and the Central leverage mix.</p>
          <div className="chartbox"><FuelMap up={m.fuelBands.up} down={m.fuelBands.down} symbol={m.symbol} cls={w.cls} /></div>
      </Fold>

      <section className="body-sec" aria-labelledby="fb">
        <div className="body-in">
          <h2 id="fb">Firebreak by venue</h2>
          <p className="lede">Spot that arbitrage connects to the perp price: exchange spot books (de-duplicated and weighted by how much we trust each exchange), Solana DEX pools, and the perp order books themselves.</p>
          <MFold label="Show books and pools">
          <div className="cols2">
            <div>
              <h3>Exchange spot books, ±2% depth</h3>
              <TableMore noun="books" limit={8}
                head={<tr><th>Venue and pair</th><th className="r">Buy +2%</th><th className="r">Sell −2%</th></tr>}
                rows={m.depth.venues.length ? [...m.depth.venues].sort((a, b) => b.up + b.down - a.up - a.down).map((v, i) => (
                  <tr key={i}><td>{v.name} <span className="muted">{v.pair}</span>{(v as { checked?: string }).checked ? <span className="tag" style={{ marginLeft: 6 }} title={`Read from the exchange's own public book${(v as { cgUp?: number }).cgUp != null ? `; Coingecko said ${usd((v as { cgUp?: number }).cgUp!)} up, ${usd((v as { cgDown?: number }).cgDown ?? 0)} down` : ""}`}>{(v as { checked?: string }).checked}</span> : null}</td><td className="r num">{usd(v.up)}</td><td className="r num">{usd(v.down)}</td></tr>
                )) : [<tr key="none"><td colSpan={3}>No usable exchange lists {m.symbol} spot: Solana is the whole spot firebreak.</td></tr>]}
                foot={<tr><td><b>Total</b></td><td className="r num"><b>{usd(m.depth.up)}</b></td><td className="r num"><b>{usd(m.depth.down)}</b></td></tr>}
              />
              <p className="note" style={{ marginTop: 8 }}>{m.depth.duplicates ? `${m.depth.duplicates} duplicate listings were folded into the exchange that holds the real book. ` : ""}Rated depth is the weighted total above; the plain sum of every usable book is {usd(m.depth.rawUp)} up and {usd(m.depth.rawDown)} down.</p>
              <CgCredit />
            </div>
            <div>
              <h3>Solana pools</h3>
              <div className="tbl-wrap">
                <table className="tbl">
                  <thead><tr><th>Pool</th><th>Type</th><th className="r">Reserve</th><th className="r">24 h volume</th></tr></thead>
                  <tbody>
                    {m.pools.slice(0, 6).map((p) => (
                      <tr key={p.address}>
                        <td><a href={`https://www.geckoterminal.com/solana/pools/${p.address}`} rel="noopener">{p.name}</a> <span className="muted" style={{ fontSize: 12 }}>{p.dex}</span></td>
                        <td>{p.type === "cpmm" ? "Constant product" : p.type === "clmm" ? "Concentrated" : p.type === "dlmm" ? "Bins (DLMM)" : "Other"}</td>
                        <td className="r num">{usd(p.reserveUsd)}</td>
                        <td className="r num">{usd(p.vol24)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <CgCredit onchain />
            </div>
          </div>
          {(m.perp && m.perp.venues.length > 0 || (m.index ?? []).length > 0) && (
            <div style={{ marginTop: 30 }}>
              {m.perp && m.perp.venues.length > 0 && <PerpBooks perp={m.perp} symbol={m.symbol} />}
              {(m.index ?? []).length > 0 && <IndexList index={m.index!} />}
            </div>
          )}
          </MFold>
        </div>
      </section>

      <Fold id="jl" title="Jupiter ladder and perp book" hint="Show the tables">
          <h3 style={{ margin: "0 0 10px", font: "600 22px var(--cond)" }}>Jupiter ladder: what each size costs on Solana now</h3>
          {m.ladder ? (
            <>
              <div className="tbl-wrap">
                <table className="tbl">
                  <thead><tr><th>Size</th><th className="r">Buy, average cost</th><th className="r">Sell, average cost</th><th>Buy route</th></tr></thead>
                  <tbody>
                    {m.ladder.buy.map((b) => {
                      const sl = m.ladder!.sell.find((x) => x.usd === b.usd);
                      return (
                        <tr key={b.usd}>
                          <td className="num">{usd(b.usd, { exact: true })}</td>
                          <td className="r num">{pct(b.impact, 2)}</td>
                          <td className="r num">{sl ? pct(sl.impact, 2) : "no route"}</td>
                          <td className="muted" style={{ fontSize: 13 }}>{[...new Set(b.route)].join(", ")}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="note" style={{ marginTop: 8 }}>Average execution against a $100 quote, from {m.ladder.source} at {utc(m.ladder.at)}. {m.ladder.errors.length ? `${m.ladder.errors.length} sizes returned no route.` : "Every size routed."}</p>
            </>
          ) : <p className="status">No Jupiter ladder yet for {m.symbol}. The next sweep fills it.</p>}

          {m.inputs.book && m.hl && (
            <>
              <h3 style={{ margin: "34px 0 6px", font: "600 22px var(--cond)" }}>Hyperliquid book spark</h3>
              <p className="note" style={{ marginBottom: 12 }}>The perp&apos;s own book against Hyperliquid&apos;s own fuel ({usd(hlVenue?.oi)} one-sided, {m.hl.maxLev}x cap). This is the path POPCAT and FARTCOIN went through.</p>
              <div className="tbl-wrap">
                <table className="tbl">
                  <thead><tr><th>Side</th><th className="r">Q</th><th className="r">Move</th><th className="r">Book spark</th><th className="r">k</th><th>Class</th></tr></thead>
                  <tbody>
                    {(["up", "down"] as const).map((sd) => {
                      const b = s.book[sd];
                      return b ? (
                        <tr key={sd}>
                          <td>{sd === "up" ? "▲ Squeeze" : "▼ Cascade"}</td>
                          <td className="r num">{usd(b.q)}</td>
                          <td className="r num">{move(b.moveQ, sd)}</td>
                          <td className="r num">{usd(b.spark)}</td>
                          <td className="r num">{kfmt(b.k)}×</td>
                          <td><Chip c={b.cls} /></td>
                        </tr>
                      ) : null;
                    })}
                  </tbody>
                </table>
              </div>
              <p className="note" style={{ marginTop: 8 }}>Book from Hyperliquid l2Book at {utc(m.hl.at)}, extended with a √ curve beyond the last level shown.</p>
            </>
          )}
      </Fold>

      <section className="body-sec alt" aria-labelledby="cap">
        <div className="body-in">
          <div className="cols2">
            <div>
              <h2 id="cap">Suggested open-interest cap</h2>
              <p className="lede" style={{ marginBottom: 0 }}>The largest traced open interest at which the worse side still rates k = {m.oiCap.targetK}, where High begins, found by re-running the model on scaled open interest. It is a starting point for a listing committee, not a venue limit.</p>
            </div>
            <dl className="kv">
              {s.v16?.capView.band && s.v16.capView.band.low != null && s.v16.capView.band.high != null && <><dt>Cap band</dt><dd className="num"><b style={{ fontSize: 22 }}>{usd(s.v16.capView.band.low)} to {usd(s.v16.capView.band.high)}</b> <span className="muted">across {s.v16.capView.band.rows} sensitivity rows{s.v16.capView.bandToLiquidDepth.low != null && s.v16.capView.bandToLiquidDepth.high != null ? `; ${kfmt(s.v16.capView.bandToLiquidDepth.low)}× to ${kfmt(s.v16.capView.bandToLiquidDepth.high)}× the ${usd(s.v16.capView.liquidDepth.min)} of liquid depth within 2%` : ""}</span></dd></>}
              <dt>Now</dt><dd className="num">{usd(m.oiCap.current)} traced open interest, k = {kv}</dd>
              <dt>Cap</dt><dd className="num"><b style={{ fontSize: 22 }}>{m.oiCap.noCapNeeded || m.oiCap.cap == null ? "No cap needed" : usd(m.oiCap.cap)}</b> <span className="muted">{m.oiCap.noCapNeeded || m.oiCap.cap == null ? `already at or under k ${m.oiCap.targetK}` : `= traced OI × ${m.oiCap.targetK} ÷ k`}</span> {!m.oiCap.noCapNeeded && m.oiCap.cap != null && m.oiCap.cap < m.oiCap.current ? `(${pct(1 - m.oiCap.cap / m.oiCap.current, m.oiCap.cap / m.oiCap.current < 0.02 ? 1 : 0)} below today)` : ""}</dd>
              <dt>Range</dt><dd className="num">{m.oiCap.band && m.oiCap.band.low != null && m.oiCap.band.high != null ? <>{usd(m.oiCap.band.low)} to {usd(m.oiCap.band.high)} across the {m.oiCap.band.rows} scenario rows</> : <>{usd(m.oiCap.capCautious)} Cautious, {usd(m.oiCap.cap)} Central, {usd(m.oiCap.capHot)} Hot</>}</dd>
              {s.v16 && <><dt>Set by</dt><dd>{s.v16.capView.note}</dd></>}
              <dt>Basis</dt><dd>Traced open interest ({usd(m.oiCap.tracedOi)}), not the {usd(m.oiCap.aggregateOi)} aggregate. It says nothing about funding, fee tiers or an insurance fund.</dd>
              <dt>Why it scales</dt><dd>The spark depends on the firebreak and on where positions were opened, not on how many there are. Double the open interest and k doubles.</dd>
            </dl>
          </div>
          <MFold label="Show the cap band by venue">
          {(m.oiCap.perVenue?.length ?? 0) > 0 && (
            <div style={{ marginTop: 22 }}>
              <h3 style={{ margin: "0 0 8px", font: "600 20px var(--cond)" }}>Cap by venue</h3>
              <div className="tbl-wrap">
                <table className="tbl">
                  <thead><tr><th>Venue</th><th className="r">Open interest</th><th className="r">Share</th><th className="r">Share of cap</th></tr></thead>
                  <tbody>
                    {m.oiCap.perVenue!.map((v) => (
                      <tr key={v.id}>
                        <td>{v.name}</td><td className="r num">{usd(v.oi)}</td><td className="r num">{pct(v.share, 0)}</td>
                        {m.oiCap.noCapNeeded || v.cap == null ? <td className="r muted">No cap needed</td> : <td className="r num"><b>{usd(v.cap)}</b></td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="note" style={{ marginTop: 8 }}>{m.oiCap.noCapNeeded ? "This market already rates at or under the target, so no venue needs a cap." : "The cap is split by each venue's share of traced open interest. These are shares for a listing discussion, not tier limits, and nothing here prices funding, fees, an insurance fund or auto-deleveraging."}</p>
            </div>
          )}
          </MFold>
        </div>
      </section>

      {(m.sensitivity ?? []).length > 0 && (
        <Fold id="sens" title="Where the class flips" hint="Show the table">
          <SensTable rows={m.sensitivity!} />
        </Fold>
      )}

      <Fold id="ab" title="Method: without each source" hint="Show the table">
          <p className="lede">The class with each source removed (Central). If a source never changed anything, it would not belong in the rating.</p>
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>Inputs</th><th>▲ Squeeze</th><th>▼ Cascade</th></tr></thead>
              <tbody>
                {m.ablations.map((a) => (
                  <tr key={a.label}>
                    <td>{a.label}</td>
                    <td><Chip c={a.up.cls} /> <span className="num muted" style={{ marginLeft: 6 }}>k {kfmt(a.up.k)}</span></td>
                    <td><Chip c={a.down.cls} /> <span className="num muted" style={{ marginLeft: 6 }}>k {kfmt(a.down.k)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {s.v16 && <p className="note" style={{ marginTop: 10 }}>{s.v16.conventionNote}</p>}
          {(s.v16?.footnotes ?? []).map((f) => <p key={f.code} className="note" style={{ marginTop: 6 }}><b>Note:</b> {f.text}</p>)}
          <p className="note" style={{ marginTop: 10 }}>Full derivation in <Link href="/docs/model">the model docs</Link>; the limits are on <Link href="/docs/limits">the limits page</Link>.</p>
      </Fold>

      <Fold id="cal" title="Calibration on this token" hint="Show the table" alt>
          <p className="lede">Reserve math (all pools treated as constant-product) against the measured Jupiter quote. Positive error means the reserves predicted a higher cost than Jupiter found.</p>
          {m.calibration ? (
            <>
              <div className="tbl-wrap">
                <table className="tbl">
                  <thead><tr><th>Size</th><th className="r">Buy model</th><th className="r">Buy Jupiter</th><th className="r">Error</th><th className="r">Sell model</th><th className="r">Sell Jupiter</th><th className="r">Error</th></tr></thead>
                  <tbody>
                    {m.calibration.rows.filter((r) => r.side === "up").map((r) => {
                      const d = m.calibration!.rows.find((x) => x.side === "down" && x.usd === r.usd);
                      return (
                        <tr key={r.usd}>
                          <td className="num">{usd(r.usd, { exact: true })}</td>
                          <td className="r num">{pct(r.model, 2)}</td>
                          <td className="r num">{pct(r.jup, 2)}</td>
                          <td className="r num">{pct(r.err, 2, true)}</td>
                          <td className="r num">{d ? pct(d.model, 2) : "—"}</td>
                          <td className="r num">{d ? pct(d.jup, 2) : "—"}</td>
                          <td className="r num">{d ? pct(d.err, 2, true) : "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="note" style={{ marginTop: 8 }}>Pools: {usd(m.calibration.perSide * 2)} total reserve, {pct(m.calibration.cpmmShare, 0)} of it in constant-product pools (dominant type: {m.calibration.dominant}). Jupiter is the measurement; reserves are the fallback.</p>
            </>
          ) : <p className="status">No sweep yet.</p>}
      </Fold>

      {caseFile && (
        <section className="body-sec" aria-labelledby="cf">
          <div className="body-in">
            <h2 id="cf">Case file</h2>
            <p className="lede" style={{ marginBottom: 14 }}>{m.symbol} has a case file: {caseFile.kindLabel.toLowerCase()} on {caseFile.venue}, {caseFile.date}.</p>
            <Link className="btn" href={`/cases/${caseFile.slug}`}>Read the {caseFile.token} case file</Link>
          </div>
        </section>
      )}

      <Fold id="inp" title="Inputs and timestamps" hint="Show the table" alt>
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>Input</th><th>Fetched</th><th className="r">Age at rating</th></tr></thead>
              <tbody>
                {Object.entries(m.timestamps).map(([k, t]) => (
                  <tr key={k}><td>{k}</td><td>{utc(t)}</td><td className="r num">{age(t, now)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="note" style={{ marginTop: 10 }}>Rated {utc(m.at)} with model {m.version}. Any input older than its limit greys the rating. Board root {board?.merkle.root.slice(0, 16)}…</p>
      </Fold>
    </>
  );
}

function SideCard({ s, range, worst }: { s: SideSummary; range: { cautious: SideSummary["cls"]; central: SideSummary["cls"]; hot: SideSummary["cls"] }; worst: boolean }) {
  const up = s.side === "up";
  return (
    <div className="side" data-c={s.cls}>
      <div className="h">
        <b>{up ? "▲ Short squeeze" : "▼ Long cascade"}</b>
        <Chip c={s.cls} />
        <RangeBar {...range} />
        {worst && <span className="tag">worse side</span>}
      </div>
      <p className="note">{rangeWords(range)}.</p>
      <dl className="kv">
        <dt>Leveraged OI</dt><dd className="num">{usd(s.levOi)}</dd>
        <dt>Q (10%)</dt><dd className="num">{usd(s.q)} at {move(s.moveQ, s.side)}</dd>
        <dt>Spark@Q</dt><dd className="num">{usd(s.spark)}: {usd(s.sparkCex)} exchange spot books, {usd(s.sparkSolana)} Solana</dd>
        <dt>Ignition k</dt><dd className="num">{kfmt(s.k)}×</dd>
        <dt>Spread</dt><dd className="num">{s.spread.capped ? "capped at +300%, a model limit and not an observation" : `${move(s.spread.finalMove, s.side)}, ${usd(s.spread.burn)} burned`} in {s.spread.steps} steps</dd>
        <dt>Fuel ratio</dt><dd className="num">Open interest is {s.fuelRatio5 >= 100 ? Math.round(s.fuelRatio5).toLocaleString("en-US") : s.fuelRatio5.toFixed(1)}× the spot that a 5% move takes</dd>
      </dl>
      {s.solanaOnlyOverride && <p className="note" style={{ marginTop: 8 }}>Extreme by the Solana-only rule: no oracle-venue depth and a spark under $100k.</p>}
    </div>
  );
}
