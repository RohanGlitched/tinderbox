import Link from "next/link";
import { getBoard, getCalibration, getCommits, getHistory, getLedgerTotals } from "@/lib/data";
import { getStore } from "@/lib/store";
import { VerifyRoot } from "@/components/VerifyRoot";
import { CgCredit } from "@/components/bits";
import { label, pct, short, usd, utc } from "@/lib/format";

export const revalidate = 60;
export const metadata = { title: "Record and calibration", description: "Daily board roots on Solana, the calibration of the Solana leg against live Jupiter quotes, and the forward test." };

const TYPE: Record<string, string> = { cpmm: "Constant product", clmm: "Concentrated liquidity", dlmm: "Liquidity bins (DLMM)", other: "Other" };

export default async function RecordPage() {
  const [board, cal, commits, history, ledger] = await Promise.all([getBoard(), getCalibration(), getCommits(), getHistory(), getLedgerTotals()]);
  const live = (await getStore().getJSON<{ at: number; coin: string; side: string; usd: number; model: number; jupiter: number; err: number }[]>("calibration/live.jsonl")) ?? [];
  const s = cal.summary;
  return (
    <div className="wrap">
      <section className="section-tight">
        <h1 className="page-title">The record</h1>
        <p className="lede" style={{ maxWidth: "64ch" }}>
          What we committed to, when, and how the numbers held up. Misses and null results are published as prominently as hits.
        </p>
      </section>

      <section className="section cols" aria-labelledby="roots">
        <div className="span-5">
          <h2 id="roots">Daily roots on Solana</h2>
          <p className="lede">Each board is canonicalised (sorted-key JSON), one sha256 leaf per market, and the Merkle root goes into an SPL Memo signed by the lookout key {process.env.LOOKOUT_PUBKEY ? short(process.env.LOOKOUT_PUBKEY, 4) : ""}. During the build this runs on devnet.</p>
        </div>
        <div className="span-7">
          {commits.length ? (
            <table className="tbl cards">
              <thead><tr><th>Board</th><th>Root</th><th>Transaction</th><th>Check</th></tr></thead>
              <tbody>
                {[...commits].reverse().map((c) => (
                  <tr key={c.signature}>
                    <td data-l="">{utc(c.boardAt)}<span className="note" style={{ display: "block" }}>{c.leaves} markets</span></td>
                    <td data-l="Root" className="num">{c.root.slice(0, 16)}…</td>
                    <td data-l="Transaction"><a href={`https://explorer.solana.com/tx/${c.signature}?cluster=${c.cluster}`} rel="noopener">{short(c.signature, 6)}</a> <span className="note">({c.cluster})</span></td>
                    <td data-l="Check">{(c as typeof c & { archive?: string }).archive ? <VerifyRoot archive={(c as typeof c & { archive: string }).archive} root={c.root} /> : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="status">
              No root has been committed yet. Today&apos;s root is <span className="num" style={{ wordBreak: "break-all" }}>{board?.merkle.root}</span>. The devnet lookout key is waiting for test SOL: the RPC faucet is closed, so it is funded through faucet.solana.com.
            </div>
          )}
        </div>
      </section>

      <section className="section cols" aria-labelledby="pre">
        <div className="span-5">
          <h2 id="pre">Pre-registration</h2>
        </div>
        <div className="span-7 measure">
          <p>Frozen on Dec 5 at 00:00 UTC, in the repository and in a memo, before any scoring. A flare-up is a 1-hour move of at least 8% (Coingecko hourly) together with an aggregate open interest drop of at least 8% in an hour (Coingecko derivatives underlyings, sampled every 5 minutes), within 72 hours of a rating.</p>
          <p>Hypothesis: flare-ups are more frequent for Very High and Extreme than for High, and for High than for Moderate and Low. We report counts, base rates and the Brier score of a logistic map from k. Ten days is short, so the test has little power, and we say so.</p>
          <p className="status" style={{ marginTop: 12 }}>Status: not frozen yet. Scoring starts after the freeze; there are no forward results to show.</p>
        </div>
      </section>

      <section className="section" aria-labelledby="cal">
        <h2 id="cal">Calibration: reserve math against live Jupiter quotes</h2>
        <p className="lede" style={{ maxWidth: "66ch" }}>
          For every ladder sweep we predict each rung&apos;s average cost from the pools&apos; reserves, treating all pools as one constant-product pool, and compare it with the Jupiter quote. Jupiter is the measurement; reserves are the fallback when quotes are paused. Errors are percentage points of average cost, rungs up to $250k.
        </p>
        {s ? (
          <div className="cols" style={{ marginTop: 20 }}>
            <div className="span-6">
              <h3 style={{ fontSize: 21 }}>By dominant pool type</h3>
              <table className="tbl cards" style={{ marginTop: 10 }}>
                <thead><tr><th>Pool type</th><th className="r">Mean abs. error</th><th className="r">Bias</th><th className="r">Quotes</th></tr></thead>
                <tbody>
                  {s.byType.sort((a, b) => a.mae - b.mae).map((t) => (
                    <tr key={t.type}><td data-l="">{TYPE[t.type] ?? t.type}</td><td data-l="Error" className="r num">{pct(t.mae, 2)}</td><td data-l="Bias" className="r num">{pct(t.bias, 2, true)}</td><td data-l="Quotes" className="r num">{t.n}</td></tr>
                  ))}
                </tbody>
              </table>
              <p className="note" style={{ marginTop: 8 }}>Constant-product reserves predict Jupiter well. Concentrated and bin pools hold their liquidity near the price, so reserves misstate depth in both directions: this is why the rating uses quotes, not reserves.</p>
              <h3 style={{ fontSize: 21, marginTop: 28 }}>By size</h3>
              <table className="tbl cards" style={{ marginTop: 10 }}>
                <thead><tr><th>Size</th><th className="r">Mean abs. error</th><th className="r">Bias</th></tr></thead>
                <tbody>
                  {s.bySize.map((t) => <tr key={t.usd}><td data-l="">{usd(t.usd, { exact: true })}</td><td data-l="Error" className="r num">{pct(t.mae, 2)}</td><td data-l="Bias" className="r num">{pct(t.bias, 2, true)}</td></tr>)}
                </tbody>
              </table>
              <p className="note" style={{ marginTop: 8 }}>At $1M many routes run out of liquidity, where reserve math cannot follow. Overall: {pct(s.maeTo250k, 2)} up to $250k, {pct(s.maeAll, 2)} including $1M, over {s.entries} token sweeps.</p>
            </div>
            <div className="span-6">
              <h3 style={{ fontSize: 21 }}>By token (latest sweep)</h3>
              <table className="tbl cards" style={{ marginTop: 10 }}>
                <thead><tr><th>Token</th><th>Pools</th><th className="r">Error</th><th className="r">Bias</th></tr></thead>
                <tbody>
                  {s.byToken.map((t) => (
                    <tr key={t.coin}><td data-l=""><Link href={`/m/${t.coin}`}>{t.symbol}</Link></td><td data-l="Pools">{TYPE[t.dominant] ?? t.dominant}, {pct(t.cpmmShare, 0)} constant product</td><td data-l="Error" className="r num">{pct(t.mae, 2)}</td><td data-l="Bias" className="r num">{pct(t.bias, 2, true)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : <p className="status">No sweep has been scored yet.</p>}
        <CgCredit onchain jup />
      </section>

      <section className="section cols" aria-labelledby="livechk">
        <div className="span-5">
          <h2 id="livechk">Live checks from the calculator</h2>
          <p className="lede">Each “Check with a live Jupiter quote” compares the stored ladder with a fresh quote. The gap is how much the Solana leg moved since the sweep.</p>
        </div>
        <div className="span-7">
          {live.length ? (
            <table className="tbl cards">
              <thead><tr><th>When</th><th>Market</th><th className="r">Size</th><th className="r">Stored</th><th className="r">Live</th><th className="r">Gap</th></tr></thead>
              <tbody>
                {live.slice(-12).reverse().map((r, i) => (
                  <tr key={i}><td data-l="">{utc(r.at)}</td><td data-l="Market">{r.coin} {r.side === "up" ? "buy" : "sell"}</td><td data-l="Size" className="r num">{usd(r.usd)}</td><td data-l="Stored" className="r num">{pct(r.model, 2)}</td><td data-l="Live" className="r num">{pct(r.jupiter, 2)}</td><td data-l="Gap" className="r num">{pct(r.err, 2, true)}</td></tr>
                ))}
              </tbody>
            </table>
          ) : <p className="status">No live checks yet. Run one from the <Link href="/spark">spark calculator</Link>.</p>}
        </div>
      </section>

      <section className="section cols" aria-labelledby="hist">
        <div className="span-5">
          <h2 id="hist">Boards so far</h2>
          <p className="lede">Every rating run, with its worst market. The first run is kept, not replaced.</p>
        </div>
        <div className="span-7">
          <table className="tbl cards">
            <thead><tr><th>Run</th><th>Danger today</th><th>Root</th></tr></thead>
            <tbody>
              {[...history].reverse().slice(0, 20).map((h) => (
                <tr key={h.at}><td data-l="">{utc(h.at)}</td><td data-l="Danger">{h.danger ? <><span className="ctext" data-c={h.danger.cls}>{label(h.danger.cls)}</span> ({h.danger.symbol})</> : "—"}</td><td data-l="Root" className="num">{h.root.slice(0, 12)}…</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="section cols" aria-labelledby="ledger">
        <div className="span-5">
          <h2 id="ledger">Call ledger</h2>
          <p className="lede">Every upstream request the scanner and the site made, by day and source. Cache hits are not counted because they cost nothing.</p>
        </div>
        <div className="span-7">
          <table className="tbl cards">
            <thead><tr><th>Day (UTC)</th><th className="r">Coingecko</th><th className="r">Jupiter</th><th className="r">Hyperliquid</th><th className="r">Solana RPC</th></tr></thead>
            <tbody>
              {ledger.map((d) => (
                <tr key={d.day}><td data-l="">{d.day}</td><td data-l="Coingecko" className="r num">{d.bySource.coingecko ?? 0}</td><td data-l="Jupiter" className="r num">{d.bySource.jupiter ?? 0}</td><td data-l="Hyperliquid" className="r num">{d.bySource.hyperliquid ?? 0}</td><td data-l="Solana RPC" className="r num">{(d.bySource["solana-mainnet"] ?? 0) + (d.bySource["solana-devnet"] ?? 0)}</td></tr>
              ))}
            </tbody>
          </table>
          <p className="note" style={{ marginTop: 8 }}>Budget: at most 90,000 Coingecko calls a month for Tinderbox, out of the 500,000 the four entries share.</p>
        </div>
      </section>
    </div>
  );
}
