import Link from "next/link";
import { getBoard, getCommits } from "@/lib/data";
import { utc } from "@/lib/format";
import { Logo } from "@/components/bits";

export async function Footer() {
  const [board, commits] = await Promise.all([getBoard(), getCommits()]);
  const last = commits[commits.length - 1];
  return (
    <footer className="foot">
      <div className="foot-top">
        <div className="foot-brand">
          <div className="brand"><Logo /><span>Tinderbox</span></div>
          <p>Fire-danger ratings for perpetual futures on Solana tokens. We weigh the leveraged open interest that can be force-closed against the spot that can actually be traded, and publish how little it takes to start a cascade.</p>
          <div className="foot-stat">
            <span>Last scan <b>{utc(board?.scanAt)}</b></span>
            <span>Ratings <b>{utc(board?.at)}</b></span>
            <span>Model <b>{board?.version ?? "v1"}</b>{last ? <> · last committed root <b>{last.root.slice(0, 10)}…</b></> : null}{board ? <> · live board, not yet sealed <b>{board.merkle.root.slice(0, 10)}…</b></> : null}</span>
            {board?.callsToday ? <span>Calls today <b>{board.callsToday.coingecko ?? 0}</b> Coingecko · <b>{board.callsToday.jupiter ?? 0}</b> Jupiter · <b>{board.callsToday.hyperliquid ?? 0}</b> Hyperliquid</span> : null}
            <span>Last devnet commit <b>{last ? utc(last.at) : "not yet"}</b></span>
          </div>
        </div>
        <div>
          <h3>Product</h3>
          <ul>
            <li><Link href="/board">Board</Link></li>
            <li><Link href="/spark">Spark calculator</Link></li>
            <li><Link href="/cases">Case files</Link></li>
            <li><Link href="/watch">Fire Watch</Link></li>
            <li><Link href="/pricing">Pricing</Link></li>
          </ul>
        </div>
        <div>
          <h3>Proof</h3>
          <ul>
            <li><Link href="/record">The record</Link></li>
            <li><Link href="/record#forward">Forward test</Link></li>
            <li><Link href="/record#calibration">Calibration</Link></li>
            <li><Link href="/docs/audit">Numbers audit</Link></li>
            <li><Link href="/record#roots">Daily roots on Solana</Link></li>
            <li><Link href="/docs/limits">Limits</Link></li>
          </ul>
        </div>
        <div>
          <h3>Docs</h3>
          <ul>
            <li><Link href="/docs">Reading a rating</Link></li>
            <li><Link href="/docs/model">The model</Link></li>
            <li><Link href="/docs/data">Data sources</Link></li>
            <li><Link href="/docs/api">API</Link></li>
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
            <li><a href="https://github.com/RohanGlitched/tinderbox" rel="noopener">Source on GitHub</a></li>
          </ul>
        </div>
      </div>
      <div className="foot-legal">
        <div className="foot-legal-in">
          <p>Ratings are a model of fragility under stated assumptions, not a forecast, and nothing here is a recommendation to trade. Fire Watch and the daily commitments run on Solana devnet during the hackathon.</p>
          <p>Built by Rohan Borade for the Long Tail hackathon, Trading and Financial Markets track.</p>
        </div>
      </div>
    </footer>
  );
}
