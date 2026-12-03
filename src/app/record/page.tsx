import { MFold } from "@/components/MFold";
import Link from "next/link";
import { getBoard, getCalibration, getCommits, getDrift, getForward, getHistory, getLedgerTotals, getPrereg, getAddenda } from "@/lib/data";
import { PREREG } from "@/lib/forward";
import { SCORING_STARTS } from "@/app/_lib/prereg";
import { getStore } from "@/lib/store";
import { VerifyRoot } from "@/components/VerifyRoot";
import { Countdown } from "@/components/Countdown";
import { CgCredit, Chip, PageHead, Sec } from "@/components/bits";
import { label, pct, short, usd, utc } from "@/lib/format";

export const revalidate = 60;
export const metadata = { title: "Record and calibration", description: "Daily board roots on Solana, the pre-registered forward test, and the calibration of the Solana leg against live Jupiter quotes." };

const TYPE: Record<string, string> = { cpmm: "Constant product", clmm: "Concentrated liquidity", dlmm: "Liquidity bins (DLMM)", other: "Other" };

export default async function RecordPage() {
  const [board, cal, commits, history, ledger, forward, prereg, drift, addenda] = await Promise.all([getBoard(), getCalibration(), getCommits(), getHistory(), getLedgerTotals(), getForward(), getPrereg(), getDrift(), getAddenda()]);
  const allAdd = addenda;
  const live = (await getStore().getJSON<{ at: number; coin: string; side: string; usd: number; model: number; jupiter: number; err: number }[]>("calibration/live.jsonl")) ?? [];
  const s = cal.summary;
  const frozen = !!prereg;
  return (
    <>
      <PageHead
        crumbs={[{ href: "/", label: "Home" }, { label: "Record" }]}
        title="What we committed to, and how it held up"
        aside={
          <>
          <div className="panel rec-aside">
            <div className="bar"><div className="bar-t"><span className="dot" /><b>AT A GLANCE</b><span className="muted">{frozen ? "pre-registered" : "not frozen"}</span></div></div>
            <div className="commit-b">
              <Countdown to={SCORING_STARTS} label="First board scored in" />
              <dl className="kv" style={{ marginTop: 14 }}>
                <dt>Sealed boards</dt><dd className="num">{commits.length}, each checkable in your browser</dd>
                <dt>Addenda frozen</dt><dd className="num">{allAdd.length}, each hashed and written to a devnet memo</dd>
                <dt>Scored windows</dt><dd className="num">{forward ? forward.summaries.reduce((a, sm) => Math.max(a, sm.scored), 0) : 0} so far</dd>
              </dl>
              <div className="row" style={{ marginTop: 14 }}><a className="btn primary" href="#roots">Verify a root now</a></div>
            </div>
          </div>
          {(() => { const lc = commits[commits.length - 1] as ((typeof commits)[number] & { archive?: string }) | undefined; return lc ? (
            <div className="panel rec-aside" style={{ marginTop: 12 }}>
              <div className="bar"><div className="bar-t"><span className="dot" /><b>LATEST SEAL</b><span className="muted">{lc.cluster}</span></div></div>
              <div className="commit-b">
                <b className="num" style={{ display: "block", fontSize: 18 }}>{lc.root.slice(0, 16)}…</b>
                <p className="note" style={{ margin: "6px 0 8px" }}>Board of {utc(lc.boardAt)}, {lc.leaves} markets. <a href={`https://explorer.solana.com/tx/${lc.signature}?cluster=${lc.cluster}`} rel="noopener">Memo on the explorer</a></p>
                {lc.archive ? <VerifyRoot archive={lc.archive} root={lc.root} auto /> : null}
              </div>
            </div>
          ) : null; })()}
          </>
        }
        sub="A rating is only worth something if it can be checked. This page holds the sealed boards, the pre-registered forward test, and the calibration against live quotes. Misses and null results are published as prominently as hits."
      >
        <div className="row"><a className="btn" href="#roots">Daily roots</a><a className="btn" href="#forward">Forward test</a><a className="btn" href="#retrospective">Retrospective</a><a className="btn" href="#calibration">Calibration</a><a className="btn" href="#ledger">Call ledger</a></div>
        <div className="rec-score" aria-label="How the ratings have held up so far">
          <div><span className="lab">Back-test, model v1.3, 29 markets</span><b className="num">AUC 0.79</b><p>k ranked the markets with a violent past above the rest (interval 0.61 to 0.94). Realised volatility scored 0.98: we publish that too. <a href="#retrospective">Read it</a></p></div>
          <div><span className="lab">Baseline to beat</span><b className="num">rank corr. {board?.baselineCheck?.spearman != null ? board.baselineCheck.spearman.toFixed(2) : "n/a"}</b><p>k orders the board almost like open interest over spot depth does{board?.baselineCheck ? `, and the index path sets ${board.baselineCheck.doors.index} of ${board.baselineCheck.n} ratings` : ""}. The forward test asks whether it adds anything. <Link href="/docs/v1-7">What v1.6 and v1.7 checked</Link></p></div>
          {board?.liqCheck && <div><span className="lab">Liquidation check</span><b className="num">{board.liqCheck.hardMoveEvents ?? board.liqCheck.events} moves of 12%+</b><p>On Gate, realised liquidations were {board.liqCheck.hardMoveRatioOfMeans != null ? `${(board.liqCheck.hardMoveRatioOfMeans * 100).toFixed(0)}% of what the model implies on the ${board.liqCheck.hardMoveEvents} hard moves of 12% or more` : "a fraction of what the model implies"}; {board.liqCheck.bySide?.hardSqueeze.ratioOfMeans != null && board.liqCheck.bySide?.hardFlush.ratioOfMeans != null ? <> short squeezes {(board.liqCheck.bySide.hardSqueeze.ratioOfMeans * 100).toFixed(0)}%, long flushes {(board.liqCheck.bySide.hardFlush.ratioOfMeans * 100).toFixed(0)}%;</> : null} the {board.liqCheck.windows5pct ?? board.liqCheck.events} windows of 5% or more are the wider set. k is a ranking and a review trigger, not a liquidation estimate. <a href="#liqcheck">The table</a></p></div>}
          <div><span className="lab">Solana leg vs Jupiter</span><b className="num">{s ? `${(s.maeTo250k * 100).toFixed(2)} pp` : "pending"}</b><p>Mean absolute error of the reserve model against live quotes, up to $250k. <a href="#calibration">Calibration</a></p></div>
        </div>
      </PageHead>

      <Sec id="roots" eyebrow="01 · Seal" title="Daily roots on Solana" sub={<>Each board is canonicalised (sorted-key JSON), one sha256 leaf per market, and the Merkle root goes into an SPL Memo signed by the lookout key{process.env.LOOKOUT_PUBKEY ? ` ${short(process.env.LOOKOUT_PUBKEY, 4)}` : ""}. During the build this runs on devnet.</>} first>
<MFold label="Show the sealed boards">
        {commits.length ? (
          <div className="tbl-wrap">
            <table className="tbl stack">
              <thead><tr><th>Board</th><th>Root</th><th>Transaction</th><th>Last verified</th></tr></thead>
              <tbody>
                {[...commits].reverse().map((c, i) => (
                  <tr key={c.signature}>
                    <td data-label="Board">{utc(c.boardAt)}<span className="note" style={{ display: "block" }}>{c.leaves} markets</span></td>
                    <td className="num" data-label="Root">{c.root.slice(0, 16)}…</td>
                    <td data-label="Transaction"><a href={`https://explorer.solana.com/tx/${c.signature}?cluster=${c.cluster}`} rel="noopener">{short(c.signature, 6)}</a> <span className="note">({c.cluster})</span></td>
                    <td data-label="Check">{(c as typeof c & { archive?: string }).archive ? <VerifyRoot archive={(c as typeof c & { archive: string }).archive} root={c.root} auto={i < 7} /> : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="status">
            No root has been committed to Solana yet. Today&apos;s root is computed and archived: <span className="num" style={{ wordBreak: "break-all" }}>{board?.merkle.root}</span>. The devnet lookout key is waiting for test SOL, and the first commitment follows.
          </div>
        )}
      </MFold>
      </Sec>

      <Sec id="forward" eyebrow="02 · Forward test" title="Pre-registration" alt sub="What was chosen when. The event definitions, thresholds and scoring were written down first. The model that gets scored was chosen after Dec 3's FIGHT flush and the numbers audit, in versions v1.2 to v1.8 the same day, and is frozen for scoring from Dec 5 00:05 UTC. Each step is hashed and written to a devnet memo. We report counts, base rates and what the ratings did, whatever it shows.">
<MFold label="Show the pre-registration and counts">
        <div className="split even">
          <div className="prose">
            <p>A <b>flare-up</b> is a 1-hour move of at least {(PREREG.moveThreshold * 100).toFixed(0)}% (Coingecko hourly) together with an aggregate open-interest drop of at least {Math.abs(PREREG.oiDropThresholdPct)}% in the same hour (Coingecko derivatives underlyings, sampled every 5 minutes), within {PREREG.horizonsH[0]} hours of a rating (and, as a second horizon, {PREREG.horizonsH[1]}).</p>
            <p><b>Hypothesis:</b> flare-ups are more frequent for Very High and Extreme than for High, and for High than for Moderate and Low. We report counts, base rates and the Brier score of a logistic map from k. Ten days is short, so the test has little power, and we say so.</p>
{frozen ? (
              <dl className="kv freeze">
                <dt>Original text written</dt><dd className="num">{utc(prereg!.frozenAt)}</dd>
                <dt>File</dt><dd><code>{prereg!.file}</code></dd>
                <dt>sha256</dt><dd className="num" style={{ wordBreak: "break-all" }}>{prereg!.sha256}</dd>
                <dt>Memo</dt><dd>{prereg!.memoSignature ? <a href={`https://explorer.solana.com/tx/${prereg!.memoSignature}?cluster=${prereg!.cluster}`} rel="noopener">{short(prereg!.memoSignature, 8)} on {prereg!.cluster}, view on the explorer</a> : "pending"}</dd>
                <dt>Scoring starts</dt><dd className="num">{utc(SCORING_STARTS)}</dd>
              </dl>
            ) : (
              <p className="status">Status: not frozen yet. The file is in the repository as <code>docs/PREREGISTRATION.md</code> and is hashed into a devnet memo at the freeze. Scoring starts after it; there are no forward results to show, and none will be backfilled.</p>
            )}
          </div>
          <div className="panel">
            <div className="bar"><div className="bar-t"><span className="dot" /><b>COUNTS SO FAR</b><span className="muted">{forward ? utc(forward.at) : "not started"}</span></div></div>
            <div className="commit-b">
              {forward && forward.summaries.some((sm) => sm.scored > 0) ? (
                <div style={{ display: "grid", gap: 16 }}>
                  {forward.summaries.map((sm) => (
                    <div key={`${sm.kind}-${sm.horizonH}`}>
                      <div className="lab">{sm.kind === "flare" ? "Flare-ups" : "Hard moves"} within {sm.horizonH} h</div>
                      <p style={{ margin: "6px 0 8px" }}><span className="num" style={{ fontSize: 22 }}>{sm.events}</span> in <span className="num">{sm.scored}</span> scored windows ({sm.open} still open, {sm.excluded} excluded for thin coverage). Base rate {isFinite(sm.baseRate) ? `${pct(sm.baseRate, 1)} (95% range ${pct(sm.baseLo, 1)} to ${pct(sm.baseHi, 1)})` : "not defined yet"}.</p>
                      <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Group</th><th className="r">Events</th><th className="r">Windows</th><th className="r">Rate</th></tr></thead><tbody>
                        {sm.groups.map((g) => <tr key={g.id}><td>{g.label}</td><td className="r num">{g.events}</td><td className="r num">{g.n}</td><td className="r num">{g.n ? pct(g.rate, 1) : "—"}</td></tr>)}
                      </tbody></table></div>
                      <p className="note" style={{ marginTop: 6 }}>{sm.fitNote}{sm.orderingHolds != null ? ` Ordering ${sm.orderingHolds ? "holds" : "does not hold"} so far.` : ""}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <>
                  <Countdown to={SCORING_STARTS} label="First board scored in" />
                  {forward && <p className="note" style={{ marginTop: 8 }}>{forward.units.length} board{forward.units.length === 1 ? "" : "s"} rated so far, none yet inside the scored period. Four measures will report here: flare-ups and hard moves, each over {PREREG.horizonsH[0]} h and {PREREG.horizonsH[1]} h.</p>}
                  <p className="note" style={{ marginTop: 8 }}>Scoring starts {utc(SCORING_STARTS)}, when the first board after the freeze is sealed. Every board rated from then on is a unit; each is scored over its {PREREG.horizonsH[0]} h and {PREREG.horizonsH[1]} h windows once they close. This panel fills in on its own.</p>
                  <div className="lab" style={{ marginTop: 16 }}>You can verify right now</div>
                  <ul className="vnow">
                    <li><span>Any sealed board: <a href="#roots">recompute its Merkle root in your browser</a>, then match it to the devnet memo.</span></li>
                    <li><span>The frozen pre-registration: its SHA-256 and memo are on the left, so nothing here can be edited after the fact.</span></li>
                    <li><span>A spark claim: <Link href="/spark">run it through the calculator</Link> and check it against a live Jupiter quote.</span></li>
                    <li><span>The model against the past: the <a href="#retrospective">retrospective</a> is published with the part that does not flatter it.</span></li>
                  </ul>
                </>
              )}
            </div>
          </div>
        </div>
      </MFold>
      </Sec>

      <Sec id="addenda" eyebrow="02b · Addenda" title="Changes we froze after the pre-registration" sub="The first pre-registration stays as written. Anything added later is a numbered addendum, hashed and written to a devnet memo before the first board it applies to is scored.">
<MFold label="Show the addenda">
        <div className="grid3">
          {[
            "Model v1.2: the sanity gate and the Cannot rate class. Nothing about events, horizons or scoring changes.",
            "Model v1.3 and scoring additions: k is scored against two simple baselines (open interest over 2% depth, 24 h realised volatility), with intervals that resample whole days, and a directional primary event (a hard move in the rated direction). The original events are unchanged.",
            "Model v1.4 and the scoring additions frozen with it: the float baselines and the Gate liquidation ground truth. The earlier events, horizons and baselines are unchanged.",
            "Model v1.5: priced index legs, a reference-price window and k with an interval. No event, horizon, threshold, baseline or scoring rule changes.",
            "Model v1.6: the wording of Q, class stability, the cap as a band, own-book depth and Solana fuel. No scoring rule changes.",
            "Model v1.7: a smoothed headline with hysteresis, a minimum size for the hero market, the scenario spread, and reference anchors. No scoring rule changes.",
            "Model v1.8, the model for the whole scored period: the true median headline with the published class explained, Drift read on chain as a Solana-native venue, the Jupiter Perps convention stated, and the liquidation check cut by side. No event, horizon, threshold, baseline or scoring rule changes.",
          ].map((what, ix) => ({ n: ix + 1, what, doc: `docs/PREREGISTRATION-ADDENDUM-${ix + 1}.md` })).map((a) => {
            const f = allAdd.find((x) => x.file?.includes(`ADDENDUM-${a.n}.`)) ?? allAdd[a.n - 1];
            return (
              <div className="panel" key={a.n}>
                <div className="bar"><div className="bar-t"><span className="dot" /><b>ADDENDUM {a.n}</b><span className="muted">{f ? utc(f.frozenAt) : "not frozen"}</span></div></div>
                <div className="commit-b">
                  <p style={{ margin: "0 0 12px" }}>{a.what}</p>
                  <dl className="kv freeze">
                    <dt>File</dt><dd><code>{a.doc}</code></dd>
                    {f ? (
                      <>
                        <dt>sha256</dt><dd className="num" style={{ wordBreak: "break-all" }}>{f.sha256}</dd>
                        <dt>Memo</dt><dd>{f.memoSignature ? <a href={`https://explorer.solana.com/tx/${f.memoSignature}?cluster=${f.cluster}`} rel="noopener">{short(f.memoSignature, 8)} on {f.cluster}, view on the explorer</a> : "pending"}</dd>
                      </>
                    ) : <><dt>Status</dt><dd>Hash and memo are recorded when it is frozen.</dd></>}
                  </dl>
                </div>
              </div>
            );
          })}
        </div>
        {forward?.v2 && forward.v2.summaries.some((x) => x.scored > 0) ? (
          <div style={{ marginTop: 22 }}>
            <h3>Scored against the baselines so far</h3>
            <div className="tbl-wrap"><table className="tbl">
              <thead><tr><th>Event</th><th className="r">Events</th><th className="r">Days</th><th className="r">AUC of k</th><th className="r">AUC of OI/depth</th><th className="r">AUC of volatility</th></tr></thead>
              <tbody>{forward.v2.summaries.filter((x) => x.scored > 0).map((x) => {
                const f = (sc: { auc: number | null; lo: number | null; hi: number | null }) => (sc.auc == null ? "n/a" : `${sc.auc.toFixed(2)} (${sc.lo == null ? "?" : sc.lo.toFixed(2)} to ${sc.hi == null ? "?" : sc.hi.toFixed(2)})`);
                return <tr key={`${x.kind}-${x.horizonH}`}><td>{x.kind} in {x.horizonH} h{x.kind === forward.v2!.primary.kind && x.horizonH === forward.v2!.primary.horizonH ? " (primary)" : ""}</td><td className="r num">{x.events}</td><td className="r num">{x.days}</td><td className="r num">{f(x.k)}</td><td className="r num">{f(x.oiDepth)}</td><td className="r num">{f(x.vol)}</td></tr>;
              })}</tbody>
            </table></div>
            <p className="note" style={{ marginTop: 8 }}>Intervals resample whole UTC days, because a market-wide move hits every coin at once. With a few days of data they are wide, and they will say so.</p>
          </div>
        ) : <p className="note" style={{ marginTop: 14 }}>The addendum-2 comparison table appears here once the first windows close. Nothing is back-filled.</p>}
</MFold>
      </Sec>

      {board?.liqCheck && (
        <Sec id="liqcheck" eyebrow="03b · Liquidation check" title="Did the range turn into liquidations?" alt sub={`We asked it of ${board.liqCheck.hours.toLocaleString("en-US")} market-hours of Gate's public hourly liquidations across ${board.liqCheck.marketsWithData} markets: for every move of ${board.liqCheck.minMovePct}% or more over ${board.liqCheck.windowHours} hours, how much of the model's range was actually liquidated?`}>
          <MFold label="Show the liquidation check">
            {board.liqCheck.headline && <p className="note" style={{ marginBottom: 10 }}><b>{board.liqCheck.headline}</b></p>}
            {board.liqCheck.bySide && (
              <div className="tbl-wrap" tabIndex={0} role="group" aria-label="Liquidation check by side, scrollable" style={{ marginBottom: 12 }}><table className="tbl">
                <thead><tr><th>Direction</th><th className="r">Moves</th><th className="r">Coins</th><th className="r">Realised / implied</th><th className="r">Binance OI change (median)</th></tr></thead>
                <tbody>{([board.liqCheck.bySide.hardSqueeze, board.liqCheck.bySide.hardFlush, board.liqCheck.bySide.allSqueeze, board.liqCheck.bySide.allFlush]).map((c) => <tr key={c.label}><td>{c.label}</td><td className="r num">{c.events}</td><td className="r num">{c.coins}</td><td className="r num">{c.ratioOfMeans != null ? pct(c.ratioOfMeans, 1) : "n/a"}</td><td className="r num">{c.binanceMedianTokenOiChange != null ? pct(c.binanceMedianTokenOiChange, 1, true) : "n/a"}</td></tr>)}</tbody>
              </table></div>
            )}
            {board.liqCheck.concentration && <p className="note" style={{ marginBottom: 10 }}>Concentration: the {board.liqCheck.concentration.hardMoveEvents} hard moves come from {board.liqCheck.concentration.coins} coins, and {board.liqCheck.concentration.top[0]?.events} of them are {board.liqCheck.concentration.topCoinSymbol}. The {board.liqCheck.windows5pct ?? board.liqCheck.events} windows of 5% or more are the wider set; do not confuse the two counts.</p>}
            <div className="tbl-wrap" tabIndex={0} role="group" aria-label="Liquidation check by move size, scrollable"><table className="tbl">
              <thead><tr><th>Size of move</th><th className="r">Windows</th><th className="r">Realised / implied (ratio of means)</th><th className="r">Rank corr. within bucket (interval)</th><th className="r">Binance OI change (median)</th><th className="r">Implied by the model</th></tr></thead>
              <tbody>{board.liqCheck.buckets.map((b) => <tr key={b.range}><td>{b.range}</td><td className="r num">{b.events}</td><td className="r num">{b.ratioOfMeans != null ? pct(b.ratioOfMeans, 1) : "n/a"}</td><td className="r num">{b.spearman != null ? b.spearman.toFixed(2) : "n/a"}{(b as { spearmanCI?: [number, number] }).spearmanCI ? <small className="muted"> ({(b as { spearmanCI: [number, number] }).spearmanCI[0].toFixed(2)} to {(b as { spearmanCI: [number, number] }).spearmanCI[1].toFixed(2)})</small> : null}</td><td className="r num">{b.binance?.medianTokenOiChange != null ? pct(b.binance.medianTokenOiChange, 1) : "n/a"}</td><td className="r num">{b.meanImpliedShare != null ? pct(b.meanImpliedShare, 1) : "n/a"}</td></tr>)}</tbody>
              <tfoot><tr><td><b>All</b></td><td className="r num"><b>{board.liqCheck.events}</b></td><td className="r muted">pooled {board.liqCheck.pooledRatio != null ? pct(board.liqCheck.pooledRatio, 1) : "n/a"}</td><td className="r num">{board.liqCheck.spearmanPooled != null ? board.liqCheck.spearmanPooled.toFixed(2) : "n/a"}</td><td className="r num">{board.liqCheck.binance?.medianTokenOiChangeHard != null ? pct(board.liqCheck.binance.medianTokenOiChangeHard, 1) : "n/a"}</td><td /></tr></tfoot>
            </table></div>
            <p className="note" style={{ marginTop: 8 }}><b>Two results that do not flatter k.</b> Within a move size, the fuel map is a weak ranker of realised liquidations: the rank correlation is {Math.min(...board.liqCheck.buckets.map((b) => b.spearman ?? 1)).toFixed(2)} to {Math.max(...board.liqCheck.buckets.map((b) => b.spearman ?? 0)).toFixed(2)} across the four buckets, low and unstable. And Binance open interest did not delever by the size Q implies: on the {board.liqCheck.hardMoveEvents ?? ""} hard moves its token OI {(board.liqCheck.binance?.medianTokenOiChangeHard ?? 0) >= 0 ? "rose" : "fell"} by a median of {board.liqCheck.binance?.medianTokenOiChangeHard != null ? pct(Math.abs(board.liqCheck.binance.medianTokenOiChangeHard), 1) : "n/a"} against an implied {board.liqCheck.binance?.medianImpliedShareHard != null ? pct(board.liqCheck.binance.medianImpliedShareHard, 1) : "n/a"} fall. {board.liqCheck.binance?.fightFlush && <>FIGHT&apos;s own {pct(board.liqCheck.binance.fightFlush.move, 0)} move is the clearest case: the model implied {pct(board.liqCheck.binance.fightFlush.impliedShare, 0)} of its open interest, Binance token OI changed {pct(board.liqCheck.binance.fightFlush.binanceTokenOiChange, 1, true)} and Gate realised {pct(board.liqCheck.binance.fightFlush.gateRealisedShare, 1)}. </>}Q is therefore an upper bound on what the range holds, not what will liquidate. <b>What k is for:</b> {board.liqCheck.whatKIsFor ?? "a ranking of which markets are most fragile and a trigger for review, not an estimate of dollars that will liquidate."} <Link href="/docs/liq-check">Read the full check</Link></p>
          </MFold>
        </Sec>
      )}

      <Sec id="retrospective" eyebrow="03 · Retrospective" title="A first look back, and what it can and cannot show" alt sub="Before any forward data exists, we checked the model v1.3 ranking (the 29 markets rated that day; the board now has 27 rated and 2 Cannot rate) against the last 14 days of hourly prices. It is a descriptive check on 29 markets, not a forecast test, and it is published with the part that does not flatter k.">
<MFold label="Show the retrospective">
        <div className="split even">
          <div>
            <div className="tbl-wrap"><table className="tbl">
              <thead><tr><th>Score</th><th className="r">AUC, any hard hour</th><th className="r">AUC, hard hour in the rated direction</th></tr></thead>
              <tbody>
                <tr><td>k (v1.3)</td><td className="r num">0.79 <span className="muted">(0.61 to 0.94)</span></td><td className="r num">0.85 <span className="muted">(0.70 to 0.97)</span></td></tr>
                <tr><td>OI over 2% depth</td><td className="r num">0.77 <span className="muted">(0.56 to 0.94)</span></td><td className="r num">0.86 <span className="muted">(0.71 to 0.97)</span></td></tr>
                <tr><td>14-day realised volatility</td><td className="r num">0.98 <span className="muted">(0.93 to 1.00)</span></td><td className="r num">0.97 <span className="muted">(0.88 to 1.00)</span></td></tr>
                <tr><td>k minus volatility</td><td className="r num">−0.19 <span className="muted">(−0.37 to −0.04)</span></td><td className="r num">−0.12 <span className="muted">(−0.28 to 0.02)</span></td></tr>
              </tbody>
            </table></div>
            <p className="note" style={{ marginTop: 8 }}>Event: at least one hourly move of 8% or more in the 14 days (8 of 29 markets), or one in the rated direction (5 of 29). AUC is the chance that a market with the event outranks one without it; 0.5 is chance. Board of 3 Dec 2026, 29 rated markets; intervals resample markets. Numbers move a little with every board.</p>
          </div>
          <div className="prose">
            <p><b>What it shows.</b> Markets with a high k did tend to be the ones with violent hours: AUC near 0.8 with the interval clear of 0.5. The ranking is not noise.</p>
            <p><b>What it does not.</b> Realised volatility beats k on this small sample, 0.98 against 0.79. That is expected, because the event is defined by price moves and volatility is a summary of price moves. k is barely better than its own main ingredient, open interest over depth.</p>
            <p><b>Why that is not the end of it.</b> k measures something different. Volatility says how far a token has moved. k says how much forced selling or buying a move of a given size would add, which is a question about liquidity and leverage, not about the past. A calm token with thin books and a lot of leverage scores high on k and low on volatility until the day it moves. This check cannot test that, because Coingecko keeps no open-interest history: today&apos;s open interest and depth are not those of the last 14 days.</p>
            <p><b>What the forward test will settle.</b> Scoring starts {utc(SCORING_STARTS)}. For each board, it asks whether markets with a high k, at the same volatility, see more flare-ups (a hard move together with an open-interest drop) and more hard moves in the rated direction than markets with a low k. It reports k beside both baselines with day-clustered intervals. A few days of 30 markets will probably not settle it either way, and this page will say so rather than round it up. <Link href="/docs/retrospective">Read the full retrospective</Link>.</p>
          </div>
        </div>
</MFold>
      </Sec>

      <Sec id="calibration" eyebrow="04 · Calibration" title="Reserve maths against live Jupiter quotes" sub="For every ladder sweep we predict each rung's average cost from the pools' reserves, treating all pools as one constant-product pool, and compare it with the Jupiter quote. Jupiter is the measurement; reserves are the fallback when quotes are paused. Errors are percentage points of average cost, rungs up to $250k.">
<MFold label="Show the calibration">
        {s ? (
          <>
            <div className="kpis">
              <div className="kpi"><span className="lab">Up to $250k</span><div className="v">{(s.maeTo250k * 100).toFixed(2)}<small>pp</small></div><p>Mean absolute error of the reserve model against Jupiter.</p></div>
              <div className="kpi"><span className="lab">All sizes</span><div className="v">{(s.maeAll * 100).toFixed(2)}<small>pp</small></div><p>Including $1M, where many routes run out of liquidity and reserve maths cannot follow.</p></div>
              <div className="kpi"><span className="lab">Sweeps compared</span><div className="v">{s.entries}</div><p>Token sweeps scored, across {s.sweeps} sweep hour{s.sweeps === 1 ? "" : "s"}.</p></div>
              <div className="kpi"><span className="lab">Ladder drift</span><div className="v">{drift ? "tracked" : "pending"}</div><p>{drift ? "Stored Jupiter ladders are compared with fresh quotes between sweeps." : "Drift of stored ladders against fresh quotes starts once a second sweep exists."}</p></div>
            </div>
            <div className="cols2">
              <div>
                <h3>By dominant pool type</h3>
                <div className="tbl-wrap"><table className="tbl">
                  <thead><tr><th>Pool type</th><th className="r">Mean abs. error</th><th className="r">Bias</th><th className="r">Quotes</th></tr></thead>
                  <tbody>{[...s.byType].sort((a, b) => a.mae - b.mae).map((t) => <tr key={t.type}><td>{TYPE[t.type] ?? t.type}</td><td className="r num">{pct(t.mae, 2)}</td><td className="r num">{pct(t.bias, 2, true)}</td><td className="r num">{t.n}</td></tr>)}</tbody>
                </table></div>
                <p className="note" style={{ marginTop: 8 }}>Constant-product reserves predict Jupiter well. Concentrated and bin pools hold their liquidity near the price, so reserves misstate depth in both directions: this is why the rating uses quotes, not reserves.</p>
                <h3 style={{ marginTop: 28 }}>By size</h3>
                <div className="tbl-wrap"><table className="tbl">
                  <thead><tr><th>Size</th><th className="r">Mean abs. error</th><th className="r">Bias</th></tr></thead>
                  <tbody>{s.bySize.map((t) => <tr key={t.usd}><td className="num">{usd(t.usd, { exact: true })}</td><td className="r num">{pct(t.mae, 2)}</td><td className="r num">{pct(t.bias, 2, true)}</td></tr>)}</tbody>
                </table></div>
              </div>
              <div>
                <h3>By token (latest sweep)</h3>
                <div className="tbl-wrap"><table className="tbl">
                  <thead><tr><th>Token</th><th>Pools</th><th className="r">Error</th><th className="r">Bias</th></tr></thead>
                  <tbody>{s.byToken.map((t) => <tr key={t.coin}><td><Link href={`/m/${t.coin}`}>{t.symbol}</Link></td><td>{TYPE[t.dominant] ?? t.dominant}, {pct(t.cpmmShare, 0)} CP</td><td className="r num">{pct(t.mae, 2)}</td><td className="r num">{pct(t.bias, 2, true)}</td></tr>)}</tbody>
                </table></div>
              </div>
            </div>
          </>
        ) : <p className="status">No sweep has been scored yet.</p>}
        <CgCredit onchain jup />
</MFold>
      </Sec>

      <Sec id="live" eyebrow="05 · Live checks" title="Checks run from the calculator" alt sub="Each “Check with a live Jupiter quote” compares the stored ladder with a fresh quote. The gap is how much the Solana leg moved since the sweep.">
<MFold label="Show the live checks">
        {live.length ? (
          <div className="tbl-wrap"><table className="tbl">
            <thead><tr><th>When</th><th>Market</th><th className="r">Size</th><th className="r">Stored</th><th className="r">Live</th><th className="r">Gap</th></tr></thead>
            <tbody>{live.slice(-12).reverse().map((r, i) => <tr key={i}><td>{utc(r.at)}</td><td>{r.coin} {r.side === "up" ? "buy" : "sell"}</td><td className="r num">{usd(r.usd)}</td><td className="r num">{pct(r.model, 2)}</td><td className="r num">{pct(r.jupiter, 2)}</td><td className="r num">{pct(r.err, 2, true)}</td></tr>)}</tbody>
          </table></div>
        ) : <p className="status">No live checks yet. Run one from the <Link href="/spark">spark calculator</Link>.</p>}
</MFold>
      </Sec>

      <Sec id="boards" eyebrow="06 · Runs" title="Boards so far" sub="Every rating run, with its worst market. The first run is kept, not replaced.">
<MFold label="Show every run">
        <div className="tbl-wrap"><table className="tbl">
          <thead><tr><th>Run</th><th>Danger today</th><th>Root</th></tr></thead>
          <tbody>{(() => {
            const vers = [{ from: 0, v: "v1.0 to v1.1" }, ...[...allAdd].sort((a, b) => a.frozenAt - b.frozenAt).map((a, i) => ({ from: a.frozenAt, v: ["v1.2", "v1.3", "v1.4", "v1.5", "v1.6", "v1.7", "v1.8"][i] ?? `addendum ${i + 1}` }))];
            const verOf = (t: number) => [...vers].reverse().find((x) => t >= x.from)!.v;
            const rows: React.ReactNode[] = [];
            let prev = "";
            for (const h of [...history].reverse().slice(0, 20)) {
              const v = verOf(h.at);
              if (v !== prev) rows.push(<tr className="vmark" key={`v-${h.at}`}><td colSpan={3}>Model {v}, rated from here down</td></tr>);
              prev = v;
              rows.push(<tr key={h.at}><td>{utc(h.at)}</td><td>{h.danger ? <><Chip c={h.danger.cls} /> <span style={{ marginLeft: 8 }}>{h.danger.symbol}</span></> : "—"}</td><td className="num">{h.root.slice(0, 12)}…</td></tr>);
            }
            return rows;
          })()}</tbody>
        </table></div>
        {history.length > 0 && <p className="note" style={{ marginTop: 8 }}>{history.length} run{history.length === 1 ? "" : "s"} stored. Latest worst class: {history[history.length - 1].danger ? label(history[history.length - 1].danger!.cls) : "none"}.</p>}
</MFold>
      </Sec>

      <Sec id="ledger" eyebrow="07 · Spend" title="Call ledger" alt sub="Every upstream request the scanner and the site made, by day and source. Cache hits are not counted because they cost nothing.">
<MFold label="Show the call ledger">
        <div className="tbl-wrap"><table className="tbl">
          <thead><tr><th>Day (UTC)</th><th className="r">Coingecko</th><th className="r">Jupiter</th><th className="r">Hyperliquid</th><th className="r">Solana RPC</th></tr></thead>
          <tbody>{ledger.map((d) => <tr key={d.day}><td>{d.day}</td><td className="r num">{d.bySource.coingecko ?? 0}</td><td className="r num">{d.bySource.jupiter ?? 0}</td><td className="r num">{d.bySource.hyperliquid ?? 0}</td><td className="r num">{(d.bySource["solana-mainnet"] ?? 0) + (d.bySource["solana-devnet"] ?? 0)}</td></tr>)}</tbody>
        </table></div>
        <p className="note" style={{ marginTop: 8 }}>Budget: at most 90,000 Coingecko calls a month for Tinderbox, out of the 500,000 the four entries share.</p>
</MFold>
      </Sec>
    </>
  );
}
