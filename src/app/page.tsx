import Link from "next/link";
import { BlinkPreview } from "@/components/BlinkPreview";
import { getBoard, getCommits, getMarket } from "@/lib/data";
import { Dial } from "@/components/Dial";
import { Slats, classCountLine } from "@/components/Slats";
import { MarketSearch } from "@/components/MarketSearch";
import { SparkCalc } from "@/components/SparkCalc";
import { CgCredit, Chip } from "@/components/bits";
import { CASES } from "@/lib/cases";
import { CLASSES } from "@/lib/model/params";
import { age, kfmt, label, move, pct, usd, utc } from "@/lib/format";

export const revalidate = 60;

export default async function Home() {
  const board = await getBoard();
  if (!board) return <EmptyBoard />;
  const now = board.at;
  const danger = board.danger;
  const worstSlat = board.slats.find((s) => s.coin === danger?.coin) ?? board.slats[0];
  const worstMarket = worstSlat ? await getMarket(worstSlat.coin) : null;
  const counts = classCountLine(board.counts);
  const commits = await getCommits();
  const lastCommit = commits[commits.length - 1];
  const markets = board.slats.map((s) => ({ coin: s.coin, symbol: s.symbol, name: s.name, mint: "" }));
  const cal = board.calibration;
  const solanaHeavy = board.slats.filter((s) => s.worst.solanaShare >= 0.5).length;
  const venueExample = [...board.slats].filter((s) => s.worst.levOi >= 5e6 && Number.isFinite(s.worst.k)).sort((a, b) => b.worst.k - a.worst.k)[0];
  const venueMarket = venueExample ? await getMarket(venueExample.coin) : null;

  return (
    <>
      <div className="wrap">
        <section className="board" aria-labelledby="danger-h">
          <div className="board-grid">
            <div className="board-sign">
              <div>
                <h1 id="danger-h" className="danger-label" style={{ fontWeight: 400 }}>Danger today</h1>
                {danger ? (
                  <>
                    <Dial cls={danger.cls} k={worstSlat.worst.k} title={`Dial pointing at ${label(danger.cls)}`} />
                    <p className="sign danger-word ctext" data-c={danger.cls} data-animate="true">{label(danger.cls).toUpperCase()}</p>
                  </>
                ) : (
                  <p className="sign danger-word">No rating</p>
                )}
              </div>
              {danger && <p className="danger-sentence">{danger.sentence}</p>}
              <p className="danger-counts" aria-label="Markets per class">
                {counts.map((c) => (
                  <span key={c.c}><i className="dot" data-c={c.c} aria-hidden="true" />{c.n} {c.label}</span>
                ))}
              </p>
              <MarketSearch markets={markets} />
              <p className="note">
                The worst class among markets with at least $5M of leveraged open interest, the way a fire district posts its worst zone. Ratings {utc(board.at)}.
              </p>
            </div>
            <div className="board-slats">
              <Slats slats={board.slats} limit={12} />
              <div className="slat-foot">
                <span>
                  {board.slats.length} perp markets on Solana-native tokens. Fuel from Coingecko {utc(board.scanAt, false)}, Jupiter ladders {utc(board.ladderAt.max, false)}.
                </span>
                <Link href="/board" className="btn">See all {board.slats.length} markets</Link>
              </div>
            </div>
          </div>
        </section>
        <CgCredit onchain jup hl />
      </div>

      {worstMarket && (
        <section className="section" aria-labelledby="ign-h">
          <div className="wrap">
            <h2 id="ign-h">How the spark works, on {worstMarket.symbol} right now</h2>
            <p className="lede">
              The firebreak curve is the spot you would have to buy to move the price. The fuel curve is the positions that move liquidates. Where fuel rises faster than the firebreak, a small spend starts a large fire.
            </p>
            <SparkCalc inputs={worstMarket.inputs} symbol={worstMarket.symbol} coin={worstMarket.coin} ladderAt={worstMarket.ladder?.at ?? null}
              initial={{ side: worstSlat.worst.side, spend: roundSpend(worstSlat.worst.spark) }} compact />
            <p className="note" style={{ marginTop: 12 }}>
              <Link href={`/spark?coin=${worstMarket.coin}`}>Open the full spark calculator</Link> for any market, with the cascade steps and every assumption.
            </p>
          </div>
        </section>
      )}

      <section className="section" aria-labelledby="mean-h">
        <div className="wrap cols">
          <div className="span-5">
            <h2 id="mean-h">What a rating means</h2>
            <div className="measure" style={{ marginTop: 14 }}>
              <p><b>Fuel</b> is the leveraged open interest a price move can force-close, on each side of the market.</p>
              <p><b>The firebreak</b> is the spot that has to be bought (or sold) to move the price: the venues that set the oracle, plus Solana DEX pools measured with live Jupiter quotes.</p>
              <p><b>The spark</b> is how many dollars of spot it takes to liquidate 10% of the fuel. Ignition k is the liquidations each $1 of spot triggers. The class comes from k on the worse side.</p>
            </div>
          </div>
          <div className="span-7">
            <table className="tbl">
              <thead><tr><th>Class</th><th className="r">k</th><th>Plain meaning</th><th className="r">Today</th></tr></thead>
              <tbody>
                {CLASSES.map((c, i) => (
                  <tr key={c.id}>
                    <td><Chip c={c.id} /></td>
                    <td className="r num nw">{i === 4 ? "≥ 10" : `${c.min}–${CLASSES[i + 1].min}`}</td>
                    <td>{c.meaning}</td>
                    <td className="r num">{board.counts[c.id]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="note" style={{ marginTop: 10 }}>
              Extreme also applies when the firebreak is Solana-only (no oracle-venue depth) and a spark under $100k would trigger $1M or more. Every rating shows the Cautious to Hot range beside the Central class.
            </p>
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="sol-h">
        <div className="wrap cols">
          <div className="span-6">
            <h2 id="sol-h">For the long tail, Solana is a real part of the firebreak</h2>
            <p className="lede">
              On {solanaHeavy} of {board.slats.length} markets today, Solana DEX pools supply half or more of the spark. For tokens with no CEX spot, they supply all of it. Removing the Solana leg changes the class of{" "}
              {await countAblationChanges(board.slats.map((s) => s.coin))} markets.
            </p>
          </div>
          <div className="span-6">
            <SolanaShareTable slats={board.slats.slice(0, 10)} />
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="cases-h">
        <div className="wrap">
          <h2 id="cases-h">Case files</h2>
          <p className="lede">Four fires on Solana tokens, with every figure cited and the model run on the inputs we can reconstruct.</p>
          <div className="stamps">
            {CASES.map((c) => (
              <Link key={c.slug} href={`/cases/${c.slug}`} className="stamp">
                <span className="stamp-mark" data-k={c.kind === "book" ? "book" : "spot"}>{c.kindLabel}</span>
                <h3>{c.token}</h3>
                <span className="muted" style={{ fontSize: 14 }}>{c.venue}, {new Date(c.date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</span>
                <span style={{ fontSize: 15 }}>{c.loss}</span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="rec-h">
        <div className="wrap cols">
          <div className="span-5">
            <h2 id="rec-h">The record</h2>
            <p className="lede">Every board is hashed into a Merkle root and written to Solana before outcomes are known. Then it is scored, misses included.</p>
            <p style={{ marginTop: 16 }}><Link href="/record" className="btn">Open the record</Link></p>
          </div>
          <div className="span-7">
            <dl className="kv">
              <dt>Today&apos;s root</dt><dd className="num" style={{ wordBreak: "break-all" }}>{board.merkle.root}</dd>
              <dt>Last commitment</dt>
              <dd>{lastCommit ? <>{utc(lastCommit.at)} on Solana {lastCommit.cluster} (<a href={`https://explorer.solana.com/tx/${lastCommit.signature}?cluster=${lastCommit.cluster}`} rel="noopener">transaction</a>)</> : "Not yet committed"}</dd>
              <dt>Calibration</dt>
              <dd>Reserve math vs live Jupiter quotes: mean error {pct(cal.maeTo250k, 2)} points up to $250k, over {cal.entries} token sweeps</dd>
              <dt>Forward test</dt>
              <dd>Pre-registration on Dec 5; flare-ups scored from then. No results yet.</dd>
            </dl>
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="watch-h">
        <div className="wrap cols">
          <div className="span-6">
            <h2 id="watch-h">Fire Watch</h2>
            <p className="lede">Watch a market for 30 days for 1 USDC, paid through a Solana Action you can sign from any wallet or from a post on X. You get a message when its class rises or its spark falls below your line.</p>
            <p style={{ marginTop: 16 }}><Link href="/watch" className="btn btn-primary">Watch a market</Link></p>
            <p className="note" style={{ marginTop: 10 }}>Running on Solana devnet during the build. Mainnet switches on after review.</p>
          </div>
          <div className="span-6">
            {worstSlat && <BlinkPreview symbol={worstSlat.symbol} cls={worstSlat.worst.cls} sentence={worstSlat.sentence} />}
          </div>
        </div>
      </section>

      {venueExample && venueMarket && (
        <section className="section" aria-labelledby="ven-h">
          <div className="wrap cols">
            <div className="span-6">
              <h2 id="ven-h">For venues: the OI cap that keeps a market Moderate</h2>
              <p className="lede">
                In this model the spark does not grow with open interest, but the fuel does, so ignition rises in step with OI. The cap is the open interest at which the worse side would rate k = 1.5.
              </p>
            </div>
            <div className="span-6">
              <dl className="kv" style={{ fontSize: 17 }}>
                <dt>Market</dt><dd><Link href={`/m/${venueExample.coin}`}>{venueExample.symbol}</Link>, {venueExample.worst.side === "up" ? "short squeeze" : "long cascade"} side</dd>
                <dt>Open interest now</dt><dd className="num">{usd(venueMarket.oiCap.current)}</dd>
                <dt>Ignition now</dt><dd className="num">k = {kfmt(venueExample.worst.k)} (<span className="ctext" data-c={venueExample.worst.cls}>{label(venueExample.worst.cls)}</span>)</dd>
                <dt>Suggested cap</dt><dd className="num"><b>{usd(venueMarket.oiCap.cap)}</b> across all venues</dd>
              </dl>
              <p className="note" style={{ marginTop: 10 }}>Venue desk reports run this for any Solana mint before listing. <Link href="/pricing">See pricing</Link>.</p>
            </div>
          </div>
        </section>
      )}

      <section className="section" aria-labelledby="who-h">
        <div className="wrap cols">
          <div className="span-4">
            <h2 id="who-h">Who reads the board</h2>
          </div>
          <div className="span-8">
            <table className="tbl cards">
              <thead><tr><th>Reader</th><th>The decision</th><th>What they use</th></tr></thead>
              <tbody>
                <tr><td data-l="">Risk lead at a perp venue or a Hyperliquid HIP-3 deployer</td><td data-l="Decision">List a Solana token, and at what OI cap</td><td data-l="Uses">Spark, suggested cap, the venue table</td></tr>
                <tr><td data-l="">Vault depositor (HLP or JLP style)</td><td data-l="Decision">What the vault is exposed to</td><td data-l="Uses">Danger today, the book spark</td></tr>
                <tr><td data-l="">Trader</td><td data-l="Decision">Which markets one wallet can squeeze</td><td data-l="Uses">Spark calculator, Fire Watch</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="how-h">
        <div className="wrap cols">
          <div className="span-5">
            <h2 id="how-h">Where the numbers come from</h2>
            <p className="lede">Every number on the board comes from a stored response, refreshed on a schedule. No visitor triggers an upstream call except the live Jupiter check.</p>
            <p style={{ marginTop: 16 }}><Link href="/docs/data" className="btn">Read the data sources</Link></p>
          </div>
          <div className="span-7">
            <table className="tbl cards">
              <thead><tr><th>Input</th><th>Source</th><th className="r">Age when rated</th></tr></thead>
              <tbody>
                <tr><td data-l="">Aggregate open interest</td><td data-l="Source">Coingecko derivatives underlyings</td><td data-l="Age" className="r">{age(board.scanAt, now)}</td></tr>
                <tr><td data-l="">OI and leverage per venue</td><td data-l="Source">Coingecko derivatives exchanges (10 venues), Hyperliquid meta</td><td data-l="Age" className="r">{age(board.scanAt, now)}</td></tr>
                <tr><td data-l="">Oracle-venue depth ±2%</td><td data-l="Source">Coingecko coin tickers with depth</td><td data-l="Age" className="r">{age(board.scanAt, now)}</td></tr>
                <tr><td data-l="">Solana pools</td><td data-l="Source">GeckoTerminal on-chain pools via Coingecko</td><td data-l="Age" className="r">{age(board.scanAt, now)}</td></tr>
                <tr><td data-l="">Solana firebreak</td><td data-l="Source">Jupiter quote ladders, 16 quotes per token</td><td data-l="Age" className="r">{age(board.ladderAt.max, now)}</td></tr>
                <tr><td data-l="">Entry prices</td><td data-l="Source">Coingecko hourly market chart, 14 days</td><td data-l="Age" className="r">{age(board.scanAt, now)}</td></tr>
              </tbody>
            </table>
            <p className="note" style={{ marginTop: 10 }}>
              Hyperliquid&apos;s API reports open interest {board.hlConvention.median.toFixed(3)}× what Coingecko reports for the same markets (median of {board.hlConvention.n}). We use Coingecko&apos;s one-sided figures everywhere and show the two-sided case as a sensitivity.
            </p>
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="cta-h">
        <div className="wrap">
          <h2 id="cta-h">Check the market you are about to list, fund or trade</h2>
          <p className="lede">Pick it on the board, or run any spend through the calculator.</p>
          <p style={{ marginTop: 18, display: "flex", gap: 12, flexWrap: "wrap" }}>
            <Link href="/spark" className="btn btn-primary">Open the spark calculator</Link>
            <Link href="/docs/model" className="btn">Read the model</Link>
          </p>
        </div>
      </section>
    </>
  );
}

function roundSpend(x: number) {
  if (!Number.isFinite(x) || x <= 0) return 100_000;
  const p = Math.pow(10, Math.floor(Math.log10(x)));
  return Math.max(1000, Math.round(x / p) * p);
}

async function countAblationChanges(coins: string[]) {
  let n = 0;
  for (const c of coins) {
    const m = await getMarket(c);
    if (!m) continue;
    const all = m.ablations[0];
    const noSol = m.ablations[1];
    if (all.up.cls !== noSol.up.cls || all.down.cls !== noSol.down.cls) n++;
  }
  return n;
}

function SolanaShareTable({ slats }: { slats: import("@/lib/types").Slat[] }) {
  return (
    <table className="tbl cards">
      <thead><tr><th>Market</th><th className="r">Spark</th><th className="r">From Solana</th><th className="r">Move to spark</th></tr></thead>
      <tbody>
        {slats.map((s) => (
          <tr key={s.coin}>
            <td data-l=""><Link href={`/m/${s.coin}`}>{s.symbol}</Link> {s.worst.side === "up" ? "▲" : "▼"}</td>
            <td data-l="Spark" className="r num">{usd(s.worst.spark)}</td>
            <td data-l="From Solana" className="r num">{pct(s.worst.solanaShare, 0)}</td>
            <td data-l="Move" className="r num">{move(s.worst.moveQ, s.worst.side)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function EmptyBoard() {
  return (
    <div className="wrap section">
      <h1 className="page-title">The first scan has not run yet</h1>
      <p className="lede">Run <code>npm run scan</code>, <code>npm run ladders</code> and <code>npm run rate</code> to build today&apos;s board from live data.</p>
    </div>
  );
}
