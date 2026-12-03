import Link from "next/link";
import { notFound } from "next/navigation";
import { CASES, caseBySlug } from "@/lib/cases";
import { getStore } from "@/lib/store";
import { getMarket } from "@/lib/data";
import { PricePaths } from "@/components/PricePaths";
import { CgCredit, Chip, PageHead } from "@/components/bits";
import { kfmt, label, pct, usd, utc } from "@/lib/format";
import { classOf } from "@/lib/model/model";

export function generateStaticParams() {
  return CASES.map((c) => ({ slug: c.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const c = caseBySlug((await params).slug);
  return { title: c ? `${c.token} case file` : "Case file", description: c?.summary };
}

type Stored = {
  at: number;
  notes: string[];
  spot?: [number, number][];
  perp?: { t: number; h: number; l: number; c: number }[];
  atT24?: { price: number; volume24h: number };
  solanaPools?: { pool: { address: string; name: string; dex: string; created: string }; type: string; bars: number; volumeUsd: number; lambda: number }[];
  lambda?: number;
  solanaUsdPer1pct?: number;
  poolVolumeCoverage?: number;
  cexEstimate?: { d2Up: number; d2Down: number; label: string };
  side?: "up" | "down";
  sparks?: { lev: number; move: number; solana: number; cex: number; total: number }[];
  realised?: { spotMax: number; spotMin: number; spotBefore: number; perpMax: number | null; perpMin: number | null };
  pools?: { name: string; created: string; reserveUsd: number }[];
};

const FUEL: Record<string, { label: string; usd: number; source: string }[]> = {
  jellyjelly: [
    { label: "Short, Cointelegraph", usd: 4.1e6, source: "cited" },
    { label: "Short, Decrypt (not read directly)", usd: 6e6, source: "cited" },
    { label: "Short, FXStreet", usd: 8e6, source: "cited" },
  ],
  popcat: [{ label: "Leveraged longs opened, Cointelegraph", usd: 26e6, source: "cited" }],
  fartcoin: [{ label: "145.24M tokens at the $0.2519 candle open", usd: 145.24e6 * 0.2519, source: "cited count × cited price" }],
};

export default async function CasePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const c = caseBySlug(slug);
  if (!c) notFound();
  const s = await getStore().getJSON<Stored>(`cases/${slug}.json`);
  const live = c.coin ? await getMarket(c.coin) : null;
  const fuel = FUEL[slug] ?? [];
  const sparks = s?.sparks ?? [];
  const r = s?.realised;

  return (
    <>
      <PageHead crumbs={[{ href: "/cases", label: "Case files" }, { label: c.token }]} title={`${c.token}, ${new Date(c.date).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}`} sub={c.summary}>
        <div className="row" style={{ marginTop: 18, alignItems: "center" }}>
          <span className="tag">{c.kindLabel}</span><span className="tag">{c.venue}</span>
        </div>
        <p className="bigsent" style={{ ["--c" as string]: "var(--x)" }}>{c.headline}.</p>
        <p className="note" style={{ marginTop: 10 }}>{c.loss}</p>
      </PageHead>

      <section className="body-sec" aria-labelledby="tl">
        <div className="body-in cols2" style={{ gap: 36 }}>
          <div>
            <h2 id="tl">What happened</h2>
            <ol className="tl" style={{ marginTop: 18 }}>
              {c.timeline.map((t, i) => <li key={i}><time>{t.t}</time>{t.text}</li>)}
            </ol>
          </div>
          <div>
            <h2>Cited figures</h2>
            <div className="tbl-wrap" style={{ marginTop: 18 }}>
              <table className="tbl">
                <thead><tr><th>Figure</th><th>Value</th><th>Source</th></tr></thead>
                <tbody>
                  {c.figures.map((f, i) => (
                    <tr key={i}>
                      <td>{f.what}</td>
                      <td>{f.value}{f.quote && <span className="note" style={{ display: "block" }}>“{f.quote}”</span>}</td>
                      <td><a href={f.cite.url} rel="noopener">{f.cite.label}</a>, {f.cite.date}{!f.cite.read && <span className="note"> (page refused automated reading)</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      {s?.spot && c.window && (
        <section className="body-sec alt" aria-labelledby="pp">
          <div className="body-in">
            <h2 id="pp">Price paths</h2>
            <p className="lede">{c.hlCoin ? "If the perp runs far past spot, the fire went through the perp's own book." : "Spot alone: Hyperliquid has delisted this market, so its candles are no longer served."}</p>
            <PricePaths spot={s.spot} perp={s.perp} event={c.window.event} token={c.token} />
            {r && (
              <dl className="kv" style={{ marginTop: 16 }}>
                <dt>Spot a day before</dt><dd className="num">${r.spotBefore.toPrecision(4)}</dd>
                <dt>Spot range around the event</dt><dd className="num">${r.spotMin.toPrecision(4)} to ${r.spotMax.toPrecision(4)} (hourly)</dd>
                {r.perpMax != null && <><dt>Perp range</dt><dd className="num">${r.perpMin!.toPrecision(4)} to ${r.perpMax.toPrecision(4)} (4 h candles)</dd></>}
              </dl>
            )}
            <CgCredit hl={Boolean(c.hlCoin)} />
          </div>
        </section>
      )}

      <section className="body-sec" aria-labelledby="mdl">
        <div className="body-in">
          <h2 id="mdl">The model a day before</h2>
          {s?.notes?.length ? s.notes.map((n, i) => <p key={i} className="status" style={{ marginBottom: 12 }}>{n}</p>) : null}
          {sparks.length > 0 && s && (
            <>
              <p className="lede">
                Solana firebreak measured from {s.solanaPools?.map((p) => `${p.pool.name} (${p.bars} minute bars, ${usd(p.volumeUsd)} traded)`).join(" and ")}: about <b>{usd(s.solanaUsdPer1pct)}</b> of buying per 1% of price.
                {" "}Those pools carried {pct(s.poolVolumeCoverage ?? NaN, 1)} of the spot volume Coingecko recorded for the day, so the rest traded on venues this measure cannot see. CEX: {s.cexEstimate?.label}.
              </p>
              <div className="tbl-wrap">
                <table className="tbl">
                  <thead><tr><th>Position leverage</th><th className="r">Move to liquidation</th><th className="r">Solana spot</th><th className="r">CEX spot</th><th className="r">Spark</th>{fuel.map((f) => <th key={f.label} className="r">k for {usd(f.usd)}</th>)}</tr></thead>
                  <tbody>
                    {sparks.map((x) => (
                      <tr key={x.lev}>
                        <td className="num">{x.lev}x</td>
                        <td className="r num">{s.side === "up" ? "+" : "−"}{(x.move * 100).toFixed(1)}%</td>
                        <td className="r num">{usd(x.solana)}</td>
                        <td className="r num">{usd(x.cex)}</td>
                        <td className="r num"><b>{usd(x.total)}</b></td>
                        {fuel.map((f) => {
                          const k = f.usd / x.total;
                          return <td key={f.label} className="r num" style={{ whiteSpace: "nowrap" }}>{kfmt(k)}× <Chip c={classOf(k)} /></td>;
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="note" style={{ marginTop: 10 }}>
                Measured: λ from Coingecko pool OHLCV. Estimated: CEX depth. Cited: the fuel ({fuel.map((f) => f.label).join("; ")}). Leverage is not reported, so every row is shown. k here is one position against the spot needed to reach its liquidation, which is the single-wallet version of the board&apos;s ignition.
              </p>
            </>
          )}
        </div>
      </section>

      <section className="body-sec alt" aria-labelledby="res">
        <div className="body-in cols2" style={{ gap: 36 }}>
          <div>
            <h2 id="res">Result</h2>
            <p style={{ color: "var(--tx2)", margin: "12px 0" }}>{verdict(c.slug, sparks, fuel)}</p>
            <p style={{ color: "var(--tx2)", margin: 0 }}>{c.lesson}</p>
          </div>
          <div>
            <h2>Where the sources disagree</h2>
            <ul style={{ marginTop: 12, paddingLeft: 18, color: "var(--tx2)", display: "grid", gap: 8 }}>
              {c.conflicts.map((x, i) => <li key={i}>{x}</li>)}
            </ul>
          </div>
        </div>
      </section>

      {live && (
        <section className="body-sec" aria-labelledby="today">
          <div className="body-in">
            <h2 id="today">{c.token} today</h2>
            <p className="lede" style={{ marginBottom: 16 }}>
              {c.slug === "jellyjelly" ? "Hyperliquid delisted it, but the perp still trades elsewhere. " : ""}
              {live.slat.sentence} Rated <span className="ctext" data-c={live.slat.worst.cls}>{label(live.slat.worst.cls)}</span> on {utc(live.at)} with {usd(live.underlying.oi)} of open interest across {live.venues.filter((v) => v.oi > 0).map((v) => v.name).join(", ")}.
            </p>
            <Link className="btn primary" href={`/m/${live.coin}`}>Open the {c.token} market page</Link>
          </div>
        </section>
      )}
      <div className="body-sec" style={{ paddingTop: 28 }}><div className="body-in"><p className="note">Back-test computed {utc(s?.at)} by worker/casefiles.ts from cached Coingecko responses. Sources were read on Dec 2 2026.</p></div></div>
    </>
  );
}

function verdict(slug: string, sparks: { lev: number; total: number }[], fuel: { usd: number }[]) {
  if (!sparks.length) return "There is not enough on-chain history to run the model on this case, so it stands on its cited figures.";
  const lo = Math.min(...sparks.map((s) => s.total));
  const hi = Math.max(...sparks.map((s) => s.total));
  const f = fuel.map((x) => x.usd);
  if (slug === "jellyjelly") {
    const small = Math.min(...f);
    const classes = [...new Set(sparks.map((s) => label(classOf(small / s.total))))];
    return `Spot path. A day before, liquidating the cited short needed between ${usd(lo)} (20x) and ${usd(hi)} (3x) of Solana buying; the short was ${usd(small)} to ${usd(Math.max(...f))}. With the smallest cited short, the rows rate ${classes.join(", ")}.`;
  }
  return `Book path, outside the spot model. Spot needed ${usd(lo)} to ${usd(hi)} to reach these liquidation distances, against ${usd(Math.max(...f))} of cited fuel, so the spot spark rates the market as dangerous; but the event itself ran on Hyperliquid's book, where the perp moved far beyond aggregate spot. It is scored against the book spark, which needs book history that no public API keeps. It counts as a case the spot model did not see coming through the path it took.`;
}

export const dynamicParams = false;
