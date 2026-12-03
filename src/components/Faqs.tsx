import Link from "next/link";
import { Faq } from "@/components/bits";

export function HomeFaq() {
  return (
    <Faq
      items={[
        { q: "What does a rating actually measure?", a: <><p>How many dollars of leveraged positions one dollar of spot trading puts inside the liquidation range on a perp market. We call that ratio ignition, or k. A market is Extreme when $1 of spot puts $10 or more of leveraged positions inside the range. Realised liquidations are a fraction of that; we checked, and publish it.</p><p>It measures fragility under stated assumptions. It does not say which way a price will go.</p></> },
        { q: "Is this a prediction of the next squeeze?", a: <p>No. Fire services post a danger rating because fuel, dryness and wind are measurable, not because they know where the next fire starts. We pre-register a forward test and publish the hits and misses on <Link href="/record">the record</Link>.</p> },
        { q: "Where do the numbers come from?", a: <p>Open interest, depth and prices from Coingecko and GeckoTerminal. Solana liquidity from live Jupiter quotes. Leverage caps and order books from Hyperliquid. Every input carries the time it was fetched, and <Link href="/docs/data">the data page</Link> lists each call.</p> },
        { q: "Can I check a rating myself?", a: <p>Yes. The model is pure code that runs in your browser on the same stored inputs. Each day&apos;s board is hashed into a Merkle root and written to Solana, and the record page recomputes it for you.</p> },
        { q: "Why only Solana tokens?", a: <p>The long tail is where the spot market under a perp is thinnest, and where Solana DEX liquidity is part of the firebreak. Bridged tokens are listed with the reason they are not rated.</p> },
        { q: "What does it cost?", a: <p>The board, calculator, case files, record and API are free. Fire Watch is 1 USDC for 30 days on a market. Desk plans shape the ratings to your own book. <Link href="/pricing">See pricing</Link>.</p> },
        { q: "Is this financial advice?", a: <p>No. A rating is a model of how fragile a market is, with its assumptions shown. Nothing on this site is a recommendation to buy, sell or hold.</p> },
      ]}
    />
  );
}
