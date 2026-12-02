import Link from "next/link";
import { CASES } from "@/lib/cases";

export const metadata = { title: "Case files", description: "Four fires on Solana tokens: JELLYJELLY, POPCAT, FARTCOIN and Mango Markets, with every figure cited." };

export default function CasesPage() {
  return (
    <div className="wrap">
      <section className="section-tight">
        <h1 className="page-title">Case files</h1>
        <p className="lede" style={{ maxWidth: "64ch" }}>
          Four times a thin firebreak met a lot of fuel. Each file lists what happened with a source for every figure, shows the spot and perp price paths from Coingecko and Hyperliquid, and runs the model on what could be known a day before.
        </p>
      </section>
      <div className="stamps">
        {CASES.map((c) => (
          <Link key={c.slug} href={`/cases/${c.slug}`} className="stamp">
            <span className="stamp-mark" data-k={c.kind === "book" ? "book" : "spot"}>{c.kindLabel}</span>
            <h3>{c.token}</h3>
            <span className="muted" style={{ fontSize: 14 }}>{c.venue}, {new Date(c.date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</span>
            <span style={{ fontSize: 15 }}>{c.headline}</span>
            <span className="note">{c.loss}</span>
          </Link>
        ))}
      </div>

      <section className="section cols" aria-labelledby="how-h">
        <div className="span-5"><h2 id="how-h">How a case is scored</h2></div>
        <div className="span-7 measure">
          <ol style={{ margin: 0, paddingLeft: 20 }}>
            <li><b>Solana firebreak then.</b> Kyle&apos;s λ from Coingecko&apos;s minute bars for the main pools, over the 24 hours that ended a day before the event: the median price change per dollar traded.</li>
            <li><b>CEX firebreak then.</b> Listing status from the sources. Coingecko keeps no history of ±2% depth, so today&apos;s depth per dollar of volume, scaled by the volume then, stands in. It is labelled as an estimate.</li>
            <li><b>Fuel then.</b> The positions the reports cite. Coingecko keeps no open interest history, so where sources disagree we run each figure.</li>
            <li><b>Outcome.</b> Coingecko&apos;s hourly aggregate spot against Hyperliquid&apos;s 4-hour perp candles. When the perp ran far past spot, the fire went through the book, and the case counts as outside the spot model.</li>
          </ol>
          <p className="note" style={{ marginTop: 12 }}>The model&apos;s thresholds were set before these runs and are not tuned on them. These are four cases, not a validation set; the forward record is the evidence.</p>
        </div>
      </section>
    </div>
  );
}
