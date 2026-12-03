import Link from "next/link";
import { getFight } from "@/app/_lib/fight";
import { CaseChart } from "@/components/CaseChart";
import { CgCredit, PageHead } from "@/components/bits";
import { kfmt, label, pct, usd, utc } from "@/lib/format";
import { getMarket } from "@/lib/data";

export const revalidate = 300;
export const metadata = { title: "FIGHT case file, Dec 3 2026", description: "A flush on FIGHT, and the honest record of what the boards said before it: the committed board named the wrong side." };

const hhmm = (t: number) => new Date(t).toISOString().slice(11, 16);
const sideName = (s: string) => (s === "up" ? "up (shorts)" : "down (longs)");

export default async function FightCase() {
  const f = await getFight();
  if (!f) return <PageHead crumbs={[{ href: "/cases", label: "Case files" }, { label: "FIGHT" }]} title="FIGHT, Dec 3 2026" sub="The case file has not been built yet." />;
  const live = await getMarket(f.coin);
  const e = f.event;
  const wrong = f.boards.find((b) => b.committed && !b.sealed);
  const spot: [number, number][] = f.series.map((s) => [s.t, s.price]);
  const gateTotal = f.measured.gate.reduce((a, g) => a + g.longLiqUsd + g.shortLiqUsd, 0);
  const rr = f.rerated;
  return (
    <>
      <PageHead crumbs={[{ href: "/cases", label: "Case files" }, { label: "FIGHT" }]} title="FIGHT, Dec 3 2026" sub="The price fell 20% in an hour. Every board before it said Extreme on both sides, which was right. The committed 09:35 board named the squeeze up as the worse side, which was wrong.">
        <div className="row" style={{ marginTop: 18, alignItems: "center" }}>
          <span className="tag">Live case, our own boards</span><span className="tag">Perp flush</span><span className="tag">One event</span>
        </div>
        <p className="bigsent" style={{ ["--c" as string]: "var(--x)" }}>The pre-event board named the wrong side. We show that first.</p>
      </PageHead>

      <section className="body-sec" aria-labelledby="what">
        <div className="body-in cols2" style={{ gap: 36 }}>
          <div>
            <h2 id="what">What happened</h2>
            <dl className="kv" style={{ marginTop: 16 }}>
              <dt>09:35 UTC</dt><dd className="num">${e.priceAt0935.toPrecision(3)}</dd>
              <dt>11:00 UTC</dt><dd className="num">${e.priceAt1100.toPrecision(3)}</dd>
              <dt>12:00 UTC</dt><dd className="num">${e.priceAt1200.toPrecision(3)}, <b>{pct(e.move1100to1200, 0, true)}</b> in the hour ({pct(e.moveFrom0935, 0, true)} from 09:35)</dd>
              <dt>Open interest</dt><dd className="num">{pct(e.oi1hChangePctAt1200 / 100, 0, true)} in the hour, {pct(e.oi24hChangePctAt1200 / 100, 0, true)} in 24 h</dd>
            </dl>
            <p className="note" style={{ marginTop: 10 }}>{e.note}</p>
          </div>
          <div>
            <h2>Price through the morning</h2>
            <div className="chart" style={{ marginTop: 16 }}><CaseChart spot={spot} before={f.series[0].price} name="FIGHT" /></div>
            <CgCredit hl={false} />
          </div>
        </div>
      </section>

      <section className="body-sec alt" aria-labelledby="boards">
        <div className="body-in">
          <h2 id="boards">What the boards said, in order</h2>
          <p className="lede">Each board is a sealed root. The 09:35 one is on devnet before the event, so it cannot be edited. The others were sealed after, and are labelled that way.</p>
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>Board</th><th>Said</th><th>Verdict</th><th>On chain</th></tr></thead>
              <tbody>
                {f.boards.map((b) => (
                  <tr key={b.root}>
                    <td>{b.label}</td>
                    <td>Worst side <b>{sideName(b.rated.side)}</b>, {label(b.rated.cls as never)}, k {kfmt(b.rated.k)}×</td>
                    <td>{b.verdict}</td>
                    <td><a href={b.explorer} rel="noopener">{b.signature.slice(0, 8)}…</a>{b.sealed ? <span className="note"> sealed after</span> : <span className="note"> before</span>}</td>
                  </tr>
                ))}
                {f.sealedV14 && (
                  <tr><td>{f.sealedV14.label}</td><td>v1.4 re-rating, below</td><td>Sealed after the candle, so it is not a prediction.</td><td><a href={f.sealedV14.explorer} rel="noopener">{f.sealedV14.signature.slice(0, 8)}…</a><span className="note"> sealed after</span></td></tr>
                )}
              </tbody>
            </table>
          </div>
          <h3 style={{ margin: "26px 0 8px", font: "600 20px var(--cond)" }}>The snapshots in between</h3>
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>UTC</th><th>Model</th><th>Worst side</th><th className="r">k</th><th>Up</th><th>Down</th></tr></thead>
              <tbody>
                {f.hourly.map((h) => (
                  <tr key={h.at}><td>{hhmm(h.at)}</td><td>{h.v}</td><td><b>{sideName(h.side)}</b></td><td className="r num">{kfmt(h.k)}×</td><td>{label(h.up as never)}</td><td>{label(h.down as never)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          {wrong && <p className="note" style={{ marginTop: 10 }}>{wrong.verdict}</p>}
        </div>
      </section>

      <section className="body-sec" aria-labelledby="rerate">
        <div className="body-in cols2" style={{ gap: 36 }}>
          <div>
            <h2 id="rerate">The same inputs, rated by newer models</h2>
            <p style={{ color: "var(--tx2)", margin: "12px 0" }}>{rr.note}</p>
            <div className="tbl-wrap">
              <table className="tbl">
                <thead><tr><th>Model</th><th>Worst side</th><th className="r">Up k</th><th className="r">Down k</th></tr></thead>
                <tbody>
                  <tr><td>v1.3</td><td>{rr.v13.worstSide}</td><td className="r num">{kfmt(rr.v13.up.k)}×</td><td className="r num">{kfmt(rr.v13.down.k)}×</td></tr>
                  <tr><td>v1.4</td><td>{rr.v14.worstSide}</td><td className="r num">{kfmt(rr.v14.up.k)}×</td><td className="r num">{kfmt(rr.v14.down.k)}×</td></tr>
                </tbody>
              </table>
            </div>
            {rr.v14.kSpot != null && <p className="note" style={{ marginTop: 8 }}>v1.4 reads the down side three ways: spot {kfmt(rr.v14.kSpot)}×, perp books {rr.v14.kPerp != null ? `${kfmt(rr.v14.kPerp)}×` : "n/a"}, index {rr.v14.kIndex != null ? `${kfmt(rr.v14.kIndex)}×` : "n/a"}.</p>}
          </div>
          <div>
            <h2>What was measured</h2>
            <p style={{ color: "var(--tx2)", margin: "12px 0" }}>Gate is the only exchange whose liquidations we can read without a key. It reported {usd(gateTotal)} of liquidations across the six hours shown, with its open interest falling from {usd(f.measured.gate[0].oiUsd)} to {usd(f.measured.gate[f.measured.gate.length - 1].oiUsd)}.</p>
            <p className="note">{f.measured.note}</p>
          </div>
        </div>
      </section>

      <section className="body-sec alt" aria-labelledby="hon">
        <div className="body-in">
          <h2 id="hon">Said plainly</h2>
          <ul style={{ marginTop: 12, paddingLeft: 18, color: "var(--tx2)", display: "grid", gap: 8, maxWidth: "80ch" }}>
            {f.honesty.map((h, i) => <li key={i}>{h}</li>)}
          </ul>
          <div className="row" style={{ marginTop: 20 }}>
            {live && <Link className="btn primary" href={`/m/${live.coin}`}>FIGHT today</Link>}
            <Link className="btn" href="/record">The forward record</Link>
            <a className="btn" href="/api/v1/case?slug=fight-2026-12-03">The case file as JSON</a>
          </div>
          <p className="note" style={{ marginTop: 16 }}>Built {utc(f.builtAt)}. Data provided by Coingecko (<a href="https://www.coingecko.com/en/api">coingecko.com/en/api</a>); on-chain data by GeckoTerminal.</p>
        </div>
      </section>
    </>
  );
}
