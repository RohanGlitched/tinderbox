import Link from "next/link";
import { getBoard } from "@/lib/data";
import { utc } from "@/lib/format";

export async function Footer() {
  const board = await getBoard();
  return (
    <footer className="foot">
      <div className="wrap">
        <div className="foot-grid">
          <div>
            <p className="sign" style={{ fontSize: 30 }}>Tinderbox</p>
            <p className="muted" style={{ marginTop: 8, maxWidth: "42ch" }}>
              Fire-danger ratings for perpetual futures on Solana tokens. We weigh open interest that can be force-closed against the spot that can actually be bought or sold, and publish how little it takes to start a fire.
            </p>
            <p className="note" style={{ marginTop: 14 }}>
              Last scan {utc(board?.scanAt)}. Ratings computed {utc(board?.at)}.
            </p>
            <p className="note" style={{ marginTop: 6 }}>Ratings are a model, not a forecast or advice. Nothing here is a recommendation to trade.</p>
          </div>
          <div>
            <h3>Product</h3>
            <ul>
              <li><Link href="/">Today&apos;s board</Link></li>
              <li><Link href="/spark">Spark calculator</Link></li>
              <li><Link href="/cases">Case files</Link></li>
              <li><Link href="/record">Record and calibration</Link></li>
              <li><Link href="/watch">Fire Watch</Link></li>
              <li><Link href="/pricing">Pricing</Link></li>
            </ul>
          </div>
          <div>
            <h3>Field guide</h3>
            <ul>
              <li><Link href="/docs">Reading a rating</Link></li>
              <li><Link href="/docs/model">The model</Link></li>
              <li><Link href="/docs/data">Data sources</Link></li>
              <li><Link href="/docs/api">API</Link></li>
              <li><Link href="/docs/limits">Limits and changelog</Link></li>
              <li><Link href="/about">About</Link></li>
            </ul>
          </div>
          <div>
            <h3>Data credits</h3>
            <ul>
              <li><a href="https://www.coingecko.com/en/api" rel="noopener">Data provided by Coingecko</a></li>
              <li><a href="https://www.geckoterminal.com" rel="noopener">On-chain data provided by GeckoTerminal</a></li>
              <li><a href="https://dev.jup.ag" rel="noopener">Quotes from Jupiter</a></li>
              <li><a href="https://hyperliquid.gitbook.io/hyperliquid-docs" rel="noopener">Perp books from Hyperliquid</a></li>
              <li><a href="https://solana.com/docs/rpc" rel="noopener">Solana RPC: mainnet reads, devnet commits</a></li>
            </ul>
          </div>
        </div>
        <div className="foot-base">
          <span>Model {board?.version ?? "v1"}, thresholds freeze on Dec 5 with the pre-registration</span>
          <span>Changelog: Dec 2, first live scan with model v1 and the calibration log</span>
        </div>
      </div>
    </footer>
  );
}
