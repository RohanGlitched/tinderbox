import Link from "next/link";
import { CASES } from "@/lib/cases";
import { getBoard } from "@/lib/data";
import { utc } from "@/lib/format";

export const revalidate = 300;
export const metadata = { title: "About", description: "Why Tinderbox exists, who it is for, and the data it stands on." };

export default async function About() {
  const board = await getBoard();
  const cases = [...CASES].sort((a, b) => a.date.localeCompare(b.date));
  return (
    <div className="wrap">
      <section className="section-tight cols">
        <div className="span-7">
          <h1 className="page-title">About Tinderbox</h1>
          <p className="lede" style={{ marginTop: 14 }}>
            Perpetual futures now list Solana tokens within days of launch, with leverage that is often larger than the spot market under them. When that gap gets wide enough, one trader with a few hundred thousand dollars can move spot, force a wave of liquidations, and leave a vault holding the loss. It has happened again and again.
          </p>
          <p style={{ marginTop: 14 }} className="measure">
            Fire services post a danger rating every morning, not because they know where a fire will start, but because fuel, dryness and wind are measurable. Tinderbox does the same for perp markets: the fuel is leveraged open interest, the firebreak is the spot that has to trade to move the price, and the rating is how many dollars of liquidations one dollar of spot can set off.
          </p>
        </div>
      </section>

      <section className="section cols" aria-labelledby="hist">
        <div className="span-5">
          <h2 id="hist">The same fire, four times</h2>
          <p className="lede">Each case is written up with cited figures and a back-test of the model on the data from the day before.</p>
        </div>
        <div className="span-7">
          <ol className="timeline">
            {cases.map((c) => (
              <li key={c.slug}>
                <time dateTime={c.date}>{c.date}, {c.venue}</time>
                <Link href={`/cases/${c.slug}`}><b>{c.token}</b></Link>: {c.headline}. <span className="muted">{c.loss}.</span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="section cols" aria-labelledby="who">
        <div className="span-5"><h2 id="who">Who it is for</h2></div>
        <div className="span-7">
          <dl className="kv faq">
            <dt>Traders</dt><dd>Before you size up on a thin market, see which side one wallet could squeeze, and how much it would cost them.</dd>
            <dt>Vault depositors</dt><dd>Market-making vaults take the other side of these squeezes. The board shows which of their markets are the most fragile today.</dd>
            <dt>Venues and market builders</dt><dd>A suggested open interest cap per market, in dollars, from public data, before the listing goes live.</dd>
          </dl>
        </div>
      </section>

      <section className="section cols" aria-labelledby="how">
        <div className="span-5"><h2 id="how">How it is built</h2></div>
        <div className="span-7 measure">
          <p>A scanner pulls open interest and funding for every coin from Coingecko&apos;s derivatives data, venue by venue, and maps each perp to its Solana mint. For every mapped market it reads oracle-venue depth from Coingecko, Solana pools from GeckoTerminal, and a ladder of Jupiter quotes from $100 to $1M in both directions. A pure model turns these into a rating, the same code in the scanner, the API and your browser.</p>
          <p style={{ marginTop: 12 }}>Each day&apos;s board is hashed into a Merkle root and written to Solana in a memo, so anyone can check later that a rating was not changed after the fact. Every calculation is in the <Link href="/docs/model">field guide</Link> and every input carries the time it was fetched.</p>
          <p style={{ marginTop: 12 }}>Tinderbox is built by Rohan Borade for the Long Tail hackathon (Coingecko and Superteam), Trading and Financial Markets track.</p>
        </div>
      </section>

      <section className="section cols" aria-labelledby="credits">
        <div className="span-5"><h2 id="credits">Data and credits</h2></div>
        <div className="span-7">
          <ul style={{ paddingLeft: 20 }}>
            <li><a href="https://www.coingecko.com/en/api" rel="noopener">Data provided by Coingecko</a>: derivatives, tickers with depth, prices and volumes.</li>
            <li><a href="https://www.geckoterminal.com" rel="noopener">On-chain data provided by GeckoTerminal</a>: Solana pools, reserves and minute candles.</li>
            <li><a href="https://jup.ag" rel="noopener">Jupiter</a>: swap quotes for the Solana firebreak.</li>
            <li><a href="https://hyperliquid.xyz" rel="noopener">Hyperliquid</a>: leverage caps, order books and perp candles.</li>
            <li>Solana RPC: mint accounts and the daily memo.</li>
          </ul>
          <p className="note" style={{ marginTop: 14 }}>Current board computed {utc(board?.at)}. Changes are listed in the <Link href="/docs/limits">changelog</Link>.</p>
        </div>
      </section>
    </div>
  );
}
