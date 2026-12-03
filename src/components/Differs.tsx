import Link from "next/link";

/** How a rating differs from a liquidation map or heatmap, in plain words. `short` is the home-page version. */
export function Differs({ short = false }: { short?: boolean }) {
  return (
    <div className="differs">
      <div className="df-col">
        <span className="lab">A liquidation map or heatmap</span>
        <p>shows <b>where</b> liquidations sit: at each price, how much leveraged open interest would be force-closed. It answers &ldquo;what is out there?&rdquo;</p>
      </div>
      <div className="df-col df-us">
        <span className="lab">Tinderbox</span>
        <p>answers the next question: <b>how little spot</b> has to trade to reach them, and what happens when it does. Every market gets one number (ignition, k), a class from Low to Extreme, and the stated assumptions behind it.</p>
      </div>
      {!short && (
        <>
          <p className="df-wide">A map is a picture of fuel. A rating also measures the firebreak: the spot that has to be bought or sold to move the price, read from the exchange order books, the perp order books, the exchanges&apos; own index and Solana pools. It then takes the cheapest route and publishes how fragile the class is, so a reader can compare markets and see which ones deserve a second look. It is a ranking and a review trigger, not a forecast and not an estimate of dollars that will liquidate; we checked that against realised liquidations and say so (<Link href="/docs/liq-check">the check</Link>).</p>
          <p className="df-wide"><b>Where the numbers come from, Coingecko endpoints:</b> <code>/derivatives/underlyings</code> (aggregate open interest and funding), <code>/derivatives/exchanges/{"{id}"}?include_tickers=all</code> (open interest by venue), <code>/coins/{"{id}"}/tickers?depth=true</code> (cost to move the price 2% up and down), <code>/onchain/networks/solana/tokens/{"{mint}"}/pools</code> (Solana pools), <code>/coins/{"{id}"}/market_chart</code> (entry prices and volume), <code>/coins/list?include_platform=true</code> and <code>/coins/{"{id}"}</code> (token to mint, native or bridged). Jupiter quotes and Hyperliquid books add the Solana firebreak and the perp books. <Link href="/docs/data">Every call, with its field and schedule</Link>.</p>
        </>
      )}
      {short && <p className="df-wide"><Link href="/docs#differs">How this differs from a liquidation map, and the data behind it</Link></p>}
    </div>
  );
}
