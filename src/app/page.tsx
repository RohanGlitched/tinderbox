import Link from "next/link";
import { Countdown } from "@/components/Countdown";
import { buildScoreboard } from "@/lib/scoreboard";
import { getCommits, getForward, getPrereg } from "@/lib/data";
import { PREREG } from "@/lib/forward";
import { SCORING_STARTS } from "@/app/_lib/prereg";
import { CASES } from "@/lib/cases";
import { kfmt, label, pct, usd, utc } from "@/lib/format";
import { getTerminal, slim } from "@/app/_lib/terminal";
import { getCaseStored, spotLow } from "@/app/_lib/cases";
import { getFight } from "@/app/_lib/fight";
import { Terminal } from "@/components/terminal/Terminal";
import { Ticker } from "@/components/Ticker";
import { MethodLab } from "@/components/MethodLab";
import { Sec, CgCredit } from "@/components/bits";
import { CaseChart } from "@/components/CaseChart";
import { VerifyRoot } from "@/components/VerifyRoot";
import { BlinkPreview } from "@/components/BlinkPreview";
import { HomeFaq } from "@/components/Faqs";
import { Tour } from "@/components/Tour";
import { PositionPeek } from "@/components/PositionPeek";
import { Differs } from "@/components/Differs";
import { getStore } from "@/lib/store";
import { EXAMPLE_WALLET_KEY, EXAMPLE_HL_KEY } from "@/lib/example-wallet";
import { MFold } from "@/components/MFold";
import { CopyButton } from "@/components/CopyButton";

export const revalidate = 60;

export default async function Home() {
  const t = await getTerminal();
  if (!t) return <Empty />;
  const { board, rows, rated } = t;
  const sl = slim(rated);
  const cannot = rows.filter((r) => r.cannot);
  const warned = rated.filter((r) => r.flags.some((f) => f.severity === "warn")).length;
  const danger = board.danger;
  const dangerRow = rated.find((r) => r.coin === danger?.coin) ?? [...rated].sort((a, b) => b.k - a.k)[0];
  const [commits, forward, prereg] = await Promise.all([getCommits(), getForward(), getPrereg()]);
  const last = commits[commits.length - 1] as (typeof commits)[number] & { archive?: string };
  const cal = board.calibration;
  const total = sl.reduce((s, r) => s + r.oi, 0);
  const hotShare = sl.filter((r) => r.cls === "extreme" || r.cls === "veryhigh").reduce((s, r) => s + r.oi, 0) / total;
  const venueEx = [...sl].filter((r) => r.oiCap != null && r.oiCap < r.oi && (r.cls === "extreme" || r.cls === "veryhigh")).sort((a, b) => b.oi - a.oi)[0];
  const cheapest = [...sl].sort((a, b) => a.spark - b.spark)[0];
  const topK = [...rated].sort((x, y) => y.k - x.k)[0];
  const heroNote = topK && dangerRow && topK.coin !== dangerRow.coin
    ? `Why ${dangerRow.symbol} and not ${topK.symbol} (${kfmt(topK.k)}× on the board)? ${topK.symbol} is rated, but ${[topK.levOi < 5e6 ? `only ${usd(topK.levOi)} of leveraged ${topK.side === "up" ? "shorts" : "longs"} (headline minimum $5M)` : "", topK.q < 1e6 ? `a Q of only ${usd(topK.q)} (minimum $1M)` : ""].filter(Boolean).join(" and ") || "it did not clear the smoothed headline minimum"}, so it cannot be the day's headline.`
    : undefined;
  const fight = await getFight();
  const exW = await getStore().getJSON<{ wallet: string; positions: never[] }>(EXAMPLE_WALLET_KEY).catch(() => null) as import("@/components/PositionPeek").PeekEx;
  const exH = await getStore().getJSON<{ wallet: string; positions: never[] }>(EXAMPLE_HL_KEY).catch(() => null) as import("@/components/PositionPeek").PeekEx;
  const caseData = await Promise.all(CASES.map(async (c) => ({ c, s: await getCaseStored(c.slug) })));
  const sb = buildScoreboard(forward ?? null, Date.now());
  const fwd = forward?.summaries.find((s) => s.kind === "flare" && s.horizonH === PREREG.primaryHorizonH);
  const sample = {
    coin: dangerRow.coin, symbol: dangerRow.symbol, side: dangerRow.side, scenario: "central", model: board.version,
    class: dangerRow.cls, k: Number(dangerRow.k.toPrecision(4)), q: Math.round(dangerRow.q), spark: Math.round(dangerRow.spark),
    moveQ: Number(dangerRow.moveQ.toFixed(4)), sparkSolana: Math.round(dangerRow.sparkSolana),
  };

  return (
    <>
      {process.env.NEXT_PUBLIC_DEMO_URL ? <p className="demo-strip"><a className="btn" href={process.env.NEXT_PUBLIC_DEMO_URL} target="_blank" rel="noopener">Watch the 3-min demo</a></p> : null}
      <Terminal rows={rows} dangerCoin={danger?.coin ?? null} variant="hero" meta={{ at: board.at, rule: board.danger?.rule, heroNote, liq: (() => { const lc = board.liqCheck; const cut = lc?.bySide ? (dangerRow?.side === "up" ? lc.bySide.hardSqueeze : lc.bySide.hardFlush) : null; if (cut && cut.ratioOfMeans != null) return { ratio: cut.ratioOfMeans, n: cut.events, label: cut.label }; return lc?.hardMoveRatioOfMeans != null ? { ratio: lc.hardMoveRatioOfMeans, n: lc.hardMoveEvents, label: "hard moves of 12% or more" } : null; })(), solana: t.solana, jup: (() => { const j = board.slats.find((x) => x.v16?.solanaFuel.jupiter)?.v16?.solanaFuel.jupiter; return j ? { long: j.longOi, short: j.shortOi } : null; })() }} />
      <section className="fwd-strip" aria-label="Forward test"><div className="fwd-in">
        <span className="lab">Forward test</span>
        {sb.state === "waiting"
          ? <><span>First board scored in</span><Countdown to={SCORING_STARTS} label="" compact /><span className="muted">Nothing is scored yet and nothing will be backfilled. {sb.boards.dryRun} dry-run windows were used only to test the scorer.</span></>
          : <><span><b className="num">{sb.boards.scored}</b> scored board{sb.boards.scored === 1 ? "" : "s"}{sb.primary ? <> · <b className="num">{sb.primary.scored}</b> windows scored · <b className="num">{sb.primary.events}</b> hard moves</> : null}</span><span className="muted">{sb.headline}</span></>}
        <Link className="btn sm" href="/record#forward">How it is scored</Link>
      </div></section>
      <Sec id="yours" eyebrow="Check your own position" title="How much spot reaches your liquidation price?" sub="Paste a Jupiter Perps wallet or a Hyperliquid address. We read the open positions and say how many dollars of spot would carry the price to each liquidation price.">
        <PositionPeek example={exW} hlExample={exH} />
      </Sec>
      <section className="start" aria-labelledby="start-h">
        <div className="start-in">
          <h2 id="start-h" className="start-t">This already happened</h2>
          <p className="start-lede">These squeezes were real. For each, the model is run on the day before and asked how much spot it would have taken.</p>
          <div className="cstrip">
            {fight && (
              <Link className="ccard" href="/cases/fight">
                <span className="cc-d">FIGHT · 3 Dec 2026 · our own boards</span>
                <b>Price fell {Math.abs(fight.event.move1100to1200 * 100).toFixed(0)}% in an hour. Our committed board named the wrong side.</b>
                <span className="cc-s">
                  <span>Both sides rated <b>Extreme</b>, correctly</span>
                  <span>Worst side called: <b>up, wrong</b></span>
                  <span>Open interest <b>{(fight.event.oi24hChangePctAt1200).toFixed(0)}%</b> in 24 h</span>
                </span>
                <span className="cc-go">Read the case →</span>
              </Link>
            )}
            {caseData.map(({ c, s }) => {
              const rl = s?.realised;
              const sp = s?.sparks ?? [];
              const lo = sp.length ? Math.min(...sp.map((x) => x.total)) : null, hi = sp.length ? Math.max(...sp.map((x) => x.total)) : null;
              return (
                <Link className="ccard" key={c.slug} href={`/cases/${c.slug}`}>
                  <span className="cc-d">{c.token} · {new Date(c.date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</span>
                  <b>{c.headline}</b>
                  <span className="cc-s">
                    {rl ? <span>Spot peaked <b>+{((rl.spotMax / rl.spotBefore - 1) * 100).toFixed(rl.spotMax / rl.spotBefore > 2 ? 0 : 1)}%</b>{spotLow(rl) ? <>, low <b>{spotLow(rl)}</b></> : null}</span> : <span>No Solana spot involved</span>}
                    {lo != null && hi != null && <span>Model needed <b>{usd(lo)}–{usd(hi)}</b></span>}
                    <span>Loss <b>{c.loss.split(";")[0].split("(")[0].trim()}</b></span>
                  </span>
                  <span className="cc-go">Replay it →</span>
                </Link>
              );
            })}
          </div>
          <h2 className="start-t" style={{ marginTop: 30 }}>See it in three minutes</h2>
          <p className="start-lede">Five pages, one market: the board, {dangerRow.symbol}, the calculator, the record, Fire Watch.</p>
          <Tour cfg={{ coin: dangerRow.coin, symbol: dangerRow.symbol }} />
          <MFold label="What fuel, firebreak and spark mean">
            <p className="start-terms">The three parts have names. <b>Fuel</b> is the leveraged money that could be force-closed. <b>Firebreak</b> is how much spot trading it takes to move the price. <b>Spark</b> is the spot buying that starts the chain. <Link href="/docs#glossary">Glossary</Link></p>
          </MFold>
        </div>
      </section>
      <Ticker rows={sl} counts={board.counts} calls={board.callsToday} cannot={cannot.length} />
      <div className="wrap-wide" style={{ paddingTop: 10 }}><CgCredit onchain jup hl /></div>

      {/* ---------------- how a rating is made ---------------- */}
      <Sec id="differs" eyebrow="What this is, and is not" title="A rating, not a liquidation map">
        <MFold label="Show how this differs"><Differs short /></MFold>
      </Sec>
      <Sec id="method" eyebrow="01 · How a rating is made" title="Fuel against firebreak, in dollars" sub="Four steps, all from public data. Pick any market and the numbers below recompute from its real inputs." alt>
        <MFold label="Show the four steps and the lab">
        <div className="split">
          <ol className="how">
            <li><span className="n">01</span><div><h3>Measure the fuel</h3><p>Open interest per coin from Coingecko&apos;s derivatives data, venue by venue. Part of it is hedged and will not liquidate; the rest is leveraged enough to be force-closed if the price moves.</p></div></li>
            <li><span className="n">02</span><div><h3>Measure the firebreak</h3><p>The spot you would have to trade to move the price: live Jupiter quote ladders on Solana, plus the de-duplicated, trust-weighted order-book depth of the exchange spot markets, and the perp books themselves.</p></div></li>
            <li><span className="n">03</span><div><h3>Find the spark</h3><p>The dollars of spot that move the price far enough to liquidate Q, set at 10% of the leveraged open interest. Ignition k is Q divided by that spark.</p></div></li>
            <li><span className="n">04</span><div><h3>Publish the rating</h3><p>Five classes on k, with a cautious-to-hot range so the assumption is visible on every market. The model was chosen after Dec 3's flush and is frozen for scoring from Dec 5.</p></div></li>
          </ol>
          <MethodLab rows={sl} dangerCoin={danger?.coin ?? null} />
        </div>
        </MFold>
      </Sec>

      {/* ---------------- proof ---------------- */}
      <Sec id="proof" eyebrow="02 · Proof" title="Checked against the market, misses included" sub="The model is tested four ways: against live Jupiter quotes, against past squeezes it had to explain, forward in time, and by a seal nobody can edit after the fact.">
        <div className="kpis">
          <div className="kpi"><span className="lab">Calibration</span><div className="v">{(cal.maeTo250k * 100).toFixed(2)}<small>pp</small></div><p>Mean error of our Solana depth maths against live Jupiter quotes, for trades up to $250k.</p></div>
          <div className="kpi"><span className="lab">Calibration, all sizes</span><div className="v">{(cal.maeAll * 100).toFixed(2)}<small>pp</small></div><p>Including $1M trades, where reserve maths cannot follow the routes. This is why we measure with quotes.</p></div>
          <div className="kpi"><span className="lab">Coverage</span><div className="v">{cal.entries}</div><p>Token sweeps compared so far, over {cal.sweeps} sweep hour{cal.sweeps === 1 ? "" : "s"}. It grows with every run.</p></div>
          <div className="kpi"><span className="lab">Jupiter quotes</span><div className="v">{board.callsToday.jupiter ?? 0}</div><p>Pulled today to measure the Solana firebreak, from $100 to $1M, both sides.</p></div>
        </div>

        <Link className="audit" href="/docs/audit">
          <span className="lab">Numbers audit · 3 Dec</span>
          <b>We re-checked the headline numbers against the exchanges&apos; own books.</b>
          <span>No number was invented, but the first spark for SOON was understated by a method choice, and it is fixed in model v1.2, and from model v1.3 on it rates on traced open interest and takes the worst of the spot, perp-book and index firebreaks (v1.4 added the index path and a coverage floor). {cannot.length ? `${cannot.map((r) => r.symbol).join(" and ")} ${cannot.length === 1 ? "is" : "are"} now Cannot rate. ` : ""}{warned} rated market{warned === 1 ? "" : "s"} carry a warning.</span>
          <span className="go">Read the audit →</span>
        </Link>

        <MFold label="Show the replayed squeezes and the latest seal">
        <div className="record-grid">
          <div className="panel">
            <div className="bar"><div className="bar-t"><span className="dot" /><b>REPLAYED SQUEEZES</b><span className="muted">hourly spot price from Coingecko</span></div><Link className="chip-k" href="/cases" style={{ minHeight: 44, display: "inline-flex", alignItems: "center" }}>All case files</Link></div>
            <div className="cases">
              {caseData.map(({ c, s }) => {
                const rl = s?.realised;
                const sp = s?.sparks ?? [];
                const lo = sp.length ? Math.min(...sp.map((x) => x.total)) : null, hi = sp.length ? Math.max(...sp.map((x) => x.total)) : null;
                return (
                  <article className="case" key={c.slug}>
                    <div>
                      <h3><Link href={`/cases/${c.slug}`}>{c.token}</Link><span>{new Date(c.date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</span><span>{c.kindLabel}</span></h3>
                      <p className="note" style={{ marginTop: 6 }}>{c.headline}.</p>
                      {s?.spot && rl && <div className="chart"><CaseChart spot={s.spot} before={rl.spotBefore} name={c.token} /></div>}
                    </div>
                    <dl className="stats">
                      {rl ? (
                        <div><dt>Spot, peak / low vs the day before</dt><dd>+{((rl.spotMax / rl.spotBefore - 1) * 100).toFixed(rl.spotMax / rl.spotBefore > 2 ? 0 : 1)}%{spotLow(rl) ? <> / {spotLow(rl)}</> : null}<small>${rl.spotBefore.toPrecision(3)} → peak ${rl.spotMax.toPrecision(3)}{spotLow(rl) ? `, low $${rl.spotMin.toPrecision(3)}` : ""}</small></dd></div>
                      ) : (
                        <div><dt>Not rated</dt><dd>No Solana spot<small>an oracle attack on one venue</small></dd></div>
                      )}
                      {lo != null && hi != null && <div><dt>Spot the model needed, a day before</dt><dd>{usd(lo)}–{usd(hi)}<small>across 3x to 20x positions; exchange depth uses today&apos;s depth-to-volume ratio</small></dd></div>}
                      <div><dt>Reported loss</dt><dd style={{ fontSize: 14, fontFamily: "var(--sans)" }}>{c.loss}</dd></div>
                    </dl>
                  </article>
                );
              })}
            </div>
          </div>

          <div className="record-r">
            <div className="panel" id="forward">
              <div className="bar"><div className="bar-t"><span className="dot" /><b>FORWARD TEST</b><span className="muted">{prereg ? `frozen ${utc(prereg.frozenAt)}` : "freeze pending"}</span></div></div>
              <div className="commit-b">
                <p>Pre-registered: do Very High and Extreme markets flare up more often than High, and High more than Moderate and Low? A flare-up is a 1-hour move of {(PREREG.moveThreshold * 100).toFixed(0)}% or more with open interest falling {Math.abs(PREREG.oiDropThresholdPct)}% or more.</p>
                {fwd && fwd.scored > 0 ? (
                  <>
                    <div className="bignum">{fwd.events}<small>flare-ups in {fwd.scored} scored windows</small></div>
                    <p className="note">Base rate {pct(fwd.baseRate, 1)} (95% range {pct(fwd.baseLo, 1)} to {pct(fwd.baseHi, 1)}). Groups: {fwd.groups.map((g) => `${g.label} ${g.events}/${g.n}`).join(", ")}.</p>
                  </>
                ) : (
                  <>
                    <div className="bignum">0<small>scored windows</small></div>
                    <p className="note">Scoring starts {utc(SCORING_STARTS)}. Until then there is nothing to report, and we will not backfill it.</p>
                    {prereg?.memoSignature && <p className="note">The test is frozen: file hash <span className="num">{prereg.sha256.slice(0, 12)}…</span> in a <a href={`https://explorer.solana.com/tx/${prereg.memoSignature}?cluster=${prereg.cluster}`} rel="noopener">devnet memo</a>.</p>}
                  </>
                )}
                <p className="note">Ten days of data is little. A null result is published as prominently as a hit.</p>
                <p><Link className="btn sm" href="/record#forward">Read the pre-registration</Link></p>
              </div>
            </div>
            <div className="panel" id="seal">
              <div className="bar"><div className="bar-t"><span className="dot" /><b>BOARD SEAL</b><span className="muted">Solana devnet</span></div></div>
              <div className="commit-b">
                <p>Each day&apos;s board is hashed into one Merkle root and written to Solana in a memo, so no rating can be changed after the fact. The root below is the last one <b>committed</b>: it covers {last?.leaves ?? board.merkle.leaves.length} leaves, and a hash is never shown here before it is on chain.</p>
                {last ? (
                  <>
                    <div className="hash" tabIndex={0} aria-label="Last committed Merkle root">{last.root.match(/.{1,8}/g)?.map((p, i) => <span key={i}>{p}</span>)}</div>
                    <p className="note">Committed {utc(last.at)} on {last.cluster} (board of {utc(last.boardAt)}): <a href={`https://explorer.solana.com/tx/${last.signature}?cluster=${last.cluster}`} rel="noopener">view the transaction</a>.</p>
                    {last.archive && <VerifyRoot archive={last.archive} root={last.root} />}
                    <p className="note live-root">Live board, <b>not yet sealed</b>: root <code>{board.merkle.root.slice(0, 10)}…</code> ({utc(board.at)}). It changes with every rating pass and is sealed at the next commit.</p>
                  </>
                ) : (
                  <p className="note">The first devnet commitment is pending. The live board root is computed and archived now; anyone can recompute it from the stored board.</p>
                )}
              </div>
            </div>
          </div>
        </div>
        </MFold>
        <p style={{ marginTop: 20 }}><Link className="btn" href="/record">Open the full record</Link></p>
      </Sec>

      {/* ---------------- who it is for ---------------- */}
      <Sec id="who" eyebrow="03 · Who it is for" title="Three people who need the same number" sub="The dollars it takes to start a cascade is the number a risk committee, a depositor and a trader are each missing." alt>
        <MFold label="Show the three"><div className="grid3">
          <div className="card">
            <span className="lab">Perp-venue risk lead</span>
            <h3>Set the open-interest cap before you list</h3>
            <p>Spark does not grow with open interest, but the fuel does, so ignition rises in step with it. The cap is the open interest at which the worse side rates k = 1.5.</p>
            {venueEx && <p className="note">{venueEx.symbol} today: {usd(venueEx.oi)} open interest, k {kfmt(venueEx.k)}×. Keeping it Moderate means capping near <b className="num" style={{ color: "var(--tx)" }}>{usd(venueEx.oiCap)}</b> across all venues.</p>}
            <Link className="btn" href={venueEx ? `/m/${venueEx.coin}#cap` : "/pricing"}>See a suggested cap</Link>
          </div>
          <div className="card">
            <span className="lab">Vault depositor</span>
            <h3>Know what the vault is standing in front of</h3>
            <p>Market-making vaults take the other side of squeezes. The board shows which of the markets they quote are the most fragile today.</p>
            <p className="note"><b className="num" style={{ color: "var(--tx)" }}>{pct(hotShare, 0)}</b> of rated open interest sits in Very High or Extreme markets right now.</p>
            <Link className="btn" href="/board">Open the board</Link>
          </div>
          <div className="card">
            <span className="lab">Trader</span>
            <h3>See which markets one wallet can move</h3>
            <p>Before sizing up on a thin market, see how much spot it takes to start a fire and which side gets hurt.</p>
            {cheapest && <p className="note">Cheapest spark on the board: <Link href={`/m/${cheapest.coin}`}>{cheapest.symbol}</Link> at <b className="num" style={{ color: "var(--tx)" }}>{usd(cheapest.spark)}</b> for {usd(cheapest.q)} of {cheapest.side === "up" ? "short" : "long"} liquidations.</p>}
            <Link className="btn" href="/spark">Open the calculator</Link>
          </div>
        </div></MFold>
      </Sec>

      {/* ---------------- fire watch ---------------- */}
      <Sec id="watch" eyebrow="04 · Fire Watch" title="A message when a market gets more fragile" sub="Pay 1 USDC from any Solana wallet, or straight from a post on X, and watch a market for 30 days.">
        <MFold label="Show how Fire Watch works">
        <div className="split even" style={{ alignItems: "center" }}>
          <div>
            <ul className="tl" style={{ marginBottom: 22 }}>
              <li><time>Step 1</time>Pick a market and open the card. It unfurls in a post on X, or in any wallet that reads Solana Actions.</li>
              <li><time>Step 2</time>Sign one transaction: 1 USDC to the Tinderbox treasury, with a memo naming the market. Nothing else is signed.</li>
              <li><time>Step 3</time>When the class rises, or the spark falls below your line, a message arrives with the rating card and a link.</li>
            </ul>
            <div className="row"><Link className="btn primary" href="/watch">Watch a market</Link><Link className="btn" href="/docs/api#actions">How the Action works</Link></div>
            <p className="chips" style={{ marginTop: 12 }}><span className="schip warn"><i />Devnet · no real money</span><span className="schip on"><i />Payment checker live</span></p>
          </div>
          <BlinkPreview symbol={dangerRow.symbol} cls={dangerRow.cls} sentence={`${usd(dangerRow.spark)} of spot ${dangerRow.side === "up" ? "buying moves" : "selling moves"} ${dangerRow.symbol} ${dangerRow.side === "up" ? "+" : "−"}${(dangerRow.moveQ * 100).toFixed(1)}%. Modelled: that puts ${usd(dangerRow.q)} of leveraged ${dangerRow.side === "up" ? "shorts" : "longs"} inside the range, not what will liquidate.`} />
        </div>
        </MFold>
      </Sec>

      {/* ---------------- api ---------------- */}
      <Sec id="api" eyebrow="05 · API and docs" title="Every number on the board, as JSON" sub="No key, open CORS. The same pure model runs in the scanner, the API and your browser, so you can recompute any rating." alt>
        <MFold label="Show the endpoints and a sample">
        <div className="split even">
          <div style={{ display: "grid", gap: 14 }}>
            {[
              ["/api/v1/board", "Today's board: danger, counts, every market with both sides and three scenarios, and the Merkle root."],
              [`/api/v1/market/${dangerRow.coin}`, "One market: inputs, venue tables, ladder, ablations, OI cap and calibration."],
              [`/api/v1/spark?coin=${dangerRow.coin}&side=${dangerRow.side}&usd=100000`, "Run any spend through the model: the move, the liquidations, the cascade."],
            ].map(([p, d]) => (
              <div key={p} className="card" style={{ padding: 16, gap: 6 }}>
                <code style={{ alignSelf: "flex-start" }}>GET {p}</code>
                <p style={{ fontSize: 14 }}>{d}</p>
              </div>
            ))}
            <div className="row"><Link className="btn primary" href="/docs/api">Open the API docs</Link><Link className="btn" href="/docs/model">Read the model</Link></div>
          </div>
          <div>
            <div className="code-h"><span>GET /api/v1/spark?coin={dangerRow.coin}&amp;side={dangerRow.side}</span><CopyButton text={`curl "/api/v1/spark?coin=${dangerRow.coin}&side=${dangerRow.side}"`} label="Copy curl" /></div>
            <pre className="code">{JSON.stringify(sample, null, 2)}</pre>
          </div>
        </div>
        </MFold>
      </Sec>

      {/* ---------------- faq ---------------- */}
      <Sec id="faq" eyebrow="06 · Questions" title="What people ask first" alt>
        <MFold label="Show the questions"><HomeFaq /></MFold>
        <p className="price-line"><b>What it costs.</b> The board, the calculator and the record are free, and the API needs no key (cached at the edge, please be kind). Watching a market is 1 USDC for 30 days, on devnet for now. <Link href="/pricing">Full pricing</Link></p>
        <div className="cta-band" style={{ marginTop: 48 }}>
          <div>
            <h2>Check the market you are about to list, fund or trade</h2>
            <p>{rated.length} markets rated today{cannot.length ? `, ${cannot.length} left unrated` : ""}, {board.counts.extreme} of them Extreme. Pick one, or run any spend through the calculator.</p>
          </div>
          <div className="row"><Link className="btn primary" href="/board">Open the board</Link><Link className="btn" href="/spark">Try the calculator</Link></div>
        </div>
        <p className="attrib">Ratings {utc(board.at)}. {label(dangerRow.cls)} is the worst class today, on {dangerRow.symbol}.</p>
      </Sec>
    </>
  );
}

function Empty() {
  return (
    <div className="wrap" style={{ padding: "80px 24px" }}>
      <p className="eyebrow">No board yet</p>
      <h1 className="hero-h" style={{ marginTop: 12 }}>The first scan has not run yet</h1>
      <p className="lede" style={{ marginTop: 14, maxWidth: "60ch" }}>Run <code>npm run scan</code>, <code>npm run ladders</code> and <code>npm run rate</code> to build today&apos;s board from live data.</p>
    </div>
  );
}

