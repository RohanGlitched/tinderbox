import Link from "next/link";
import { CASES } from "@/lib/cases";
import { getBoard } from "@/lib/data";
import { utc } from "@/lib/format";
import { PageHead, Sec } from "@/components/bits";

export const revalidate = 300;
export const metadata = { title: "About", description: "Why Tinderbox exists, who it is for, and the data it stands on." };

export default async function About() {
  const board = await getBoard();
  const cases = [...CASES].sort((a, b) => a.date.localeCompare(b.date));
  return (
    <>
      <PageHead
        crumbs={[{ href: "/", label: "Home" }, { label: "About" }]}
        title="A danger rating for perp markets"
        sub="Perpetual futures now list Solana tokens within days of launch, with leverage that is often larger than the spot market under them. When that gap gets wide enough, one trader with a few hundred thousand dollars can move spot, force a wave of liquidations, and leave a vault holding the loss. It has happened again and again."
      />
      <section className="body-sec">
        <div className="body-in cols2" style={{ gap: 40 }}>
          <div className="prose">
            <h2>Why a rating</h2>
            <p>Fire services post a danger rating every morning, not because they know where a fire will start, but because fuel, dryness and wind are measurable.</p>
            <p>Tinderbox does the same for perp markets: the fuel is leveraged open interest, the firebreak is the spot that has to trade to move the price, and the rating is how many dollars of leveraged positions one dollar of spot can put inside the liquidation range.</p>
          </div>
          <div>
            <h2 style={{ margin: "0 0 18px", font: "600 30px/1.12 var(--cond)" }}>The same fire, four times</h2>
            <ol className="tl">
              {cases.map((c) => (
                <li key={c.slug}>
                  <time dateTime={c.date}>{c.date}, {c.venue}</time>
                  <Link href={`/cases/${c.slug}`}><b>{c.token}</b></Link>: {c.headline}. <span className="muted">{c.loss}.</span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      <Sec id="who" eyebrow="Who it is for" title="Three readers" alt>
        <div className="grid3">
          <div className="card"><span className="lab">Traders</span><h3>Before you size up</h3><p>See which side one wallet could squeeze on a thin market, and how much it would cost them.</p><Link className="btn" href="/spark">Open the calculator</Link></div>
          <div className="card"><span className="lab">Vault depositors</span><h3>What the vault stands in front of</h3><p>Market-making vaults take the other side of these squeezes. The board shows which of their markets are the most fragile today.</p><Link className="btn" href="/board">Open the board</Link></div>
          <div className="card"><span className="lab">Venues and market builders</span><h3>A cap before the listing</h3><p>A suggested open-interest cap per market, in dollars, from public data, before the listing goes live.</p><Link className="btn" href="/pricing">See the desks</Link></div>
        </div>
      </Sec>

      <Sec id="how" eyebrow="How it is built" title="A scanner, a pure model, a seal">
        <div className="split even">
          <div className="prose">
            <p>A scanner pulls open interest and funding for every coin from Coingecko&apos;s derivatives data, venue by venue, and maps each perp to its Solana mint. For every mapped market it reads oracle-venue depth from Coingecko, Solana pools from GeckoTerminal, and a ladder of Jupiter quotes from $100 to $1M in both directions.</p>
            <p>A pure model turns these into a rating, the same code in the scanner, the API and your browser. Each day&apos;s board is hashed into a Merkle root and written to Solana in a memo, so anyone can check later that a rating was not changed after the fact.</p>
            <p>Every calculation is in the <Link href="/docs/model">docs</Link> and every input carries the time it was fetched.</p>
          </div>
          <div className="panel" style={{ padding: 22 }}>
            <h3 style={{ margin: "0 0 12px", font: "600 22px var(--cond)" }}>Data and credits</h3>
            <ul style={{ paddingLeft: 18, margin: 0, display: "grid", gap: 8, color: "var(--tx2)", fontSize: 14.5 }}>
              <li><a href="https://www.coingecko.com/en/api" rel="noopener">Data provided by Coingecko</a>: derivatives, tickers with depth, prices and volumes.</li>
              <li><a href="https://www.geckoterminal.com" rel="noopener">On-chain data provided by GeckoTerminal</a>: Solana pools, reserves and minute candles.</li>
              <li><a href="https://jup.ag" rel="noopener">Jupiter</a>: swap quotes for the Solana firebreak.</li>
              <li><a href="https://hyperliquid.xyz" rel="noopener">Hyperliquid</a>: leverage caps, order books and perp candles.</li>
              <li>Solana RPC: mint accounts and the daily memo.</li>
            </ul>
            <p className="note" style={{ marginTop: 14 }}>Current board computed {utc(board?.at)}. Changes are listed in the <Link href="/docs/limits#changelog">changelog</Link>.</p>
          </div>
        </div>
        <p className="note" style={{ marginTop: 28 }}>Tinderbox is made by Rohan Borade for the Long Tail hackathon (Coingecko and Superteam), Trading and Financial Markets track.</p>
      </Sec>
    </>
  );
}
