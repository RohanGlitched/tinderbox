import Link from "next/link";
import { CASES } from "@/lib/cases";
import { usd } from "@/lib/format";
import { getCaseStored, spotLow } from "@/app/_lib/cases";
import { getFight } from "@/app/_lib/fight";
import { CaseChart } from "@/components/CaseChart";
import { PageHead, Sec } from "@/components/bits";

export const revalidate = 300;
export const metadata = { title: "Case files", description: "FIGHT, our own live case, and four fires on Solana tokens: JELLYJELLY, POPCAT, FARTCOIN and Mango Markets, with every figure cited." };

export default async function CasesPage() {
  const fight = await getFight();
  const data = await Promise.all(CASES.map(async (c) => ({ c, s: await getCaseStored(c.slug) })));
  return (
    <>
      <PageHead
        crumbs={[{ href: "/", label: "Home" }, { label: "Case files" }]}
        title="Four times a thin firebreak met a lot of fuel"
        sub="Each file lists what happened with a source for every figure, shows the spot and perp price paths from Coingecko and Hyperliquid, and runs the model on what could be known a day before."
      />
      <section className="body-sec">
        <div className="body-in">
          {fight && (
            <Link href="/cases/fight" className="card" style={{ padding: 22, gap: 10, marginBottom: 16 }}>
              <div className="row" style={{ alignItems: "center" }}><span className="tag">Our own boards</span><span className="tag">3 Dec 2026</span><span className="tag">Perp flush</span></div>
              <h3 style={{ fontSize: 28 }}>FIGHT</h3>
              <p style={{ color: "var(--tx)", fontSize: 15.5 }}>The price fell {Math.abs(fight.event.move1100to1200 * 100).toFixed(0)}% in an hour. Every board said Extreme on both sides, which was right; the committed 09:35 board named the squeeze up as the worse side, which was wrong.</p>
              <p className="note">This is the honest case: what we said before, what happened, and what newer models say about the same inputs.</p>
              <span className="btn sm" style={{ alignSelf: "flex-start" }}>Open the case file</span>
            </Link>
          )}
          <div className="cols2" style={{ gap: 16 }}>
            {data.map(({ c, s }) => {
              const rl = s?.realised;
              const sp = s?.sparks ?? [];
              return (
                <Link key={c.slug} href={`/cases/${c.slug}`} className="card" style={{ padding: 22, gap: 12 }}>
                  <div className="row" style={{ alignItems: "center" }}><span className="tag">{c.kindLabel}</span><span className="tag">{c.venue}, {new Date(c.date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</span></div>
                  <h3 style={{ fontSize: 28 }}>{c.token}</h3>
                  <p style={{ color: "var(--tx)", fontSize: 15.5 }}>{c.headline}.</p>
                  {s?.spot && rl && <div className="chart" style={{ margin: "4px 0" }}><CaseChart spot={s.spot} before={rl.spotBefore} name={c.token} /></div>}
                  <div className="row" style={{ gap: 24 }}>
                    {rl && <div><div className="lab">Spot peak / low vs before</div><div className="num" style={{ fontSize: 20 }}>+{((rl.spotMax / rl.spotBefore - 1) * 100).toFixed(rl.spotMax / rl.spotBefore > 2 ? 0 : 1)}%{spotLow(rl) ? ` / ${spotLow(rl)}` : ""}</div></div>}
                    {sp.length > 0 && <div><div className="lab">Spot the model needed</div><div className="num" style={{ fontSize: 20 }}>{usd(Math.min(...sp.map((x) => x.total)))}–{usd(Math.max(...sp.map((x) => x.total)))}</div></div>}
                  </div>
                  <p className="note">{c.loss}</p>
                  <p className="note" style={{ fontSize: 12 }}>Estimate: exchange depth uses today&apos;s depth-to-volume ratio, so it is not a point-in-time back-test.</p>
                  <span className="btn sm" style={{ alignSelf: "flex-start", marginTop: "auto" }}>Open the case file</span>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      <Sec id="how" eyebrow="Method" title="How a case is scored" alt>
        <div className="split even">
          <ol className="how">
            <li><span className="n">01</span><div><h3>Solana firebreak then</h3><p>Kyle&apos;s λ from Coingecko&apos;s minute bars for the main pools, over the 24 hours that ended a day before the event: the median price change per dollar traded.</p></div></li>
            <li><span className="n">02</span><div><h3>CEX firebreak then</h3><p>Listing status from the sources. Coingecko keeps no history of ±2% depth, so today&apos;s depth per dollar of volume, scaled by the volume then, stands in. It is labelled as an estimate.</p></div></li>
            <li><span className="n">03</span><div><h3>Fuel then</h3><p>The positions the reports cite. Coingecko keeps no open-interest history, so where sources disagree we run each figure.</p></div></li>
            <li><span className="n">04</span><div><h3>Outcome</h3><p>Coingecko&apos;s hourly aggregate spot against Hyperliquid&apos;s 4-hour perp candles. When the perp ran far past spot, the fire went through the book, and the case counts as outside the spot model.</p></div></li>
          </ol>
          <div className="panel" style={{ padding: 22 }}>
            <h3 style={{ margin: "0 0 8px", font: "600 22px var(--cond)" }}>What these four cases are not</h3>
            <p style={{ color: "var(--tx2)", fontSize: 14.5, margin: "0 0 12px" }}>The model&apos;s thresholds were set before these runs and are not tuned on them. These are four cases, not a validation set. The forward record is the evidence, and it starts on Dec 5.</p>
            <p style={{ color: "var(--tx2)", fontSize: 14.5, margin: "0 0 16px" }}>Mango Markets is the odd one out: it was an oracle attack on one venue, not a squeeze on Solana spot, so it is listed as not rated.</p>
            <Link className="btn" href="/record">Open the record</Link>
          </div>
        </div>
      </Sec>
    </>
  );
}
