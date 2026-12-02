import Link from "next/link";
import { getBoard } from "@/lib/data";
import { WatchAction } from "@/components/WatchAction";
import { Chip } from "@/components/bits";
import { kfmt, usd, utc } from "@/lib/format";

export const revalidate = 60;
export const metadata = { title: "Fire Watch", description: "Watch a perp market for 30 days for 1 USDC, paid through a Solana Action." };

export default async function Watch() {
  const board = await getBoard();
  const slats = board?.slats ?? [];
  const initial = board?.danger?.coin ?? slats[0]?.coin ?? "";
  const options = slats.map((s) => ({ coin: s.coin, symbol: s.symbol }));
  const usdc = process.env.WATCH_PRICE_USDC || "1";
  return (
    <div className="wrap">
      <section className="section-tight cols">
        <div className="span-6">
          <h1 className="page-title">Fire Watch</h1>
          <p className="lede" style={{ marginTop: 14 }}>
            Pick a market and pay {usdc} USDC for 30 days of watching. When its class rises, or its spark falls below your line, you get a message. You pay from any Solana wallet, or straight from a post on X where the card unfurls.
          </p>
          <div className="status" style={{ marginTop: 18 }}>
            During the build this runs on Solana devnet: the Action builds a devnet transaction paid in devnet USDC, and no real money moves. The Telegram bot and the payment checker are still being built, so a devnet payment does not yet start alerts. Mainnet switches on after review.
          </div>
          <h2 style={{ fontSize: 26, marginTop: 36 }}>What you get</h2>
          <ul style={{ marginTop: 10, paddingLeft: 20 }}>
            <li>A message when the market moves up a class (for example High to Very High), on either side.</li>
            <li>A message when Spark@Q falls below the dollar line you set, whatever the class.</li>
            <li>The rating card in each message, with the spark sentence and a link to the market page.</li>
          </ul>
          <h2 style={{ fontSize: 26, marginTop: 36 }}>How it works</h2>
          <ol className="timeline" style={{ marginTop: 14 }}>
            <li><time>Step 1</time>Open the Tinderbox bot on Telegram and send /start. It replies with a link code of up to 12 letters and digits. <span className="note">The bot is not live yet; until it is, the code is optional and alerts start once the bot links your payment.</span></li>
            <li><time>Step 2</time>Choose the market on the card and sign. The transaction sends {usdc} USDC to the Tinderbox treasury with a memo that names the market and your code, so the payment and the alert are tied together without an account.</li>
            <li><time>Step 3</time>The scanner reads the treasury&apos;s payments each minute. A watch starts once the transaction is finalized and lasts 30 days from that block.</li>
          </ol>
          <h2 style={{ fontSize: 26, marginTop: 36 }}>What the transaction contains</h2>
          <table className="tbl cards" style={{ marginTop: 10 }}>
            <thead><tr><th>Instruction</th><th>Purpose</th></tr></thead>
            <tbody>
              <tr><td data-l="">Compute budget</td><td data-l="Purpose">A small priority fee so the payment lands in busy blocks.</td></tr>
              <tr><td data-l="">Create the treasury&apos;s USDC account if missing</td><td data-l="Purpose">Idempotent; does nothing when the account exists.</td></tr>
              <tr><td data-l="">Transfer {usdc} USDC (checked)</td><td data-l="Purpose">The payment, with the mint and decimals checked by the token program.</td></tr>
              <tr><td data-l="">Memo <code>tbx:watch:market:code</code></td><td data-l="Purpose">Which market you watch and which Telegram chat gets the alerts.</td></tr>
            </tbody>
          </table>
          <p className="note" style={{ marginTop: 8 }}>Nothing else is signed. Tinderbox never holds your keys; your wallet shows the full transaction before you approve it. If your USDC balance is short, the card says so before anything is signed.</p>
        </div>
        <div className="span-6">
          {options.length ? <WatchAction options={options} initial={initial} /> : <p className="status">The first scan has not run yet, so there is nothing to watch.</p>}
          <p className="note" style={{ marginTop: 14 }}>
            This is the live Action response, the same JSON a wallet or an X unfurl receives. To sign it you need a Blink client pointed at a public URL; the hosted version will link to one here.
          </p>
        </div>
      </section>

      {slats.length > 0 && (
        <section className="section" aria-labelledby="watchlist">
          <h2 id="watchlist">Markets worth a watch today</h2>
          <p className="lede">The six markets with the most leveraged open interest at Very High or Extreme. A watch on these is the one most likely to ring.</p>
          <table className="tbl cards" style={{ marginTop: 18 }}>
            <thead><tr><th>Market</th><th>Class</th><th className="r">Spark@Q</th><th className="r">k</th><th className="r">Leveraged OI</th></tr></thead>
            <tbody>
              {slats.filter((s) => s.worst.cls === "veryhigh" || s.worst.cls === "extreme").sort((a, b) => b.worst.levOi - a.worst.levOi).slice(0, 6).map((s) => (
                <tr key={s.coin}>
                  <td data-l=""><Link href={`/m/${s.coin}`}>{s.symbol}</Link> <span className="note">{s.worst.side === "up" ? "▲ squeeze" : "▼ cascade"}</span></td>
                  <td data-l="Class"><Chip c={s.worst.cls} /></td>
                  <td data-l="Spark@Q" className="r num">{usd(s.worst.spark)}</td>
                  <td data-l="k" className="r num">{kfmt(s.worst.k)}</td>
                  <td data-l="Leveraged OI" className="r num">{usd(s.worst.levOi)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="note" style={{ marginTop: 8 }}>Ratings computed {utc(board?.at)} from Coingecko, Jupiter and Hyperliquid data.</p>
        </section>
      )}

      <section className="section cols" aria-labelledby="watch-faq">
        <div className="span-5"><h2 id="watch-faq">Questions</h2></div>
        <div className="span-7">
          <dl className="kv faq">
            <dt>Why 1 USDC?</dt><dd>It is the hackathon price. The list price will be 5 USDC for 30 days, which is still less than one bad squeeze.</dd>
            <dt>Can I get a refund?</dt><dd>There are no refunds at 1 USDC. If the scanner misses a rating for more than a day during your watch, the watch is extended by the gap.</dd>
            <dt>Does a watch tell me what to trade?</dt><dd>No. It tells you when a market&apos;s fire danger changed. A rating is a model of fragility, not a forecast or a recommendation.</dd>
            <dt>Where can I see my watches?</dt><dd>A lookup by wallet ships with the payment checker. Until then, your transaction on the Solana explorer is the receipt: the memo names the market.</dd>
          </dl>
        </div>
      </section>
    </div>
  );
}
