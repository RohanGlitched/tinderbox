import Link from "next/link";
import { getBoard, getWatchStatus } from "@/lib/data";
import { WatchAction } from "@/components/WatchAction";
import { Chip, Faq, PageHead, Sec } from "@/components/bits";
import { kfmt, usd, utc } from "@/lib/format";

export const revalidate = 60;
export const metadata = { title: "Fire Watch", description: "Watch a perp market for 30 days for 1 USDC, paid through a Solana Action." };

export default async function Watch() {
  const [board, status] = await Promise.all([getBoard(), getWatchStatus()]);
  const tg = Boolean(status?.telegram.enabled);
  const slats = board?.slats ?? [];
  const initial = board?.danger?.coin ?? slats[0]?.coin ?? "";
  const options = slats.map((s) => ({ coin: s.coin, symbol: s.symbol }));
  const usdc = process.env.WATCH_PRICE_USDC || "1";
  const hot = slats.filter((s) => !s.cannotRate && (s.worst.cls === "veryhigh" || s.worst.cls === "extreme")).sort((a, b) => b.worst.levOi - a.worst.levOi).slice(0, 6);
  return (
    <>
      <PageHead
        crumbs={[{ href: "/", label: "Home" }, { label: "Fire Watch" }]}
        title="Hear it when a market gets more fragile"
        sub={`Pick a market and pay ${usdc} USDC for 30 days of watching. When its class rises, or its spark falls below your line, you get a message. Pay from any Solana wallet, or straight from a post on X where the card unfurls.`}
      >
        <div className="chips" role="list" aria-label="Status">
          <span className="schip warn" role="listitem" title="The Action builds a devnet transaction paid in devnet USDC. No real money moves. Mainnet switches on after review."><i />Devnet · no real money</span>
          <span className="schip on" role="listitem" title="Reads finalized USDC payments to the treasury and records each watch."><i />Payment checker live</span>
          <span className={tg ? "schip on" : "schip"} role="listitem" title={tg ? "Alerts are sent through the Telegram bot." : "A watch is recorded and its 30 days start now, but no message is sent until the bot token is set."}><i />{tg ? "Telegram alerts live" : "Telegram alerts off"}</span>
        </div>
        <p className="note" style={{ marginTop: 10, maxWidth: 680 }}>No real money moves on devnet. {tg ? "" : "Alerts need the Telegram bot, which is off until its token is set; watches are recorded meanwhile."}</p>
      </PageHead>

      <section className="body-sec">
        <div className="body-in split w">
          <div>
            <h2>What you get</h2>
            <ul className="prose" style={{ margin: "14px 0 34px" }}>
              <li>A message when the market moves up a class (for example High to Very High), on either side.</li>
              <li>A message when the spark falls below the dollar line you set, whatever the class.</li>
              <li>The rating card in each message, with the spark sentence and a link to the market page.</li>
            </ul>
            <h2>How it works</h2>
            <ol className="tl" style={{ margin: "18px 0 34px" }}>
              <li><time>Step 1</time>Open the Tinderbox bot on Telegram and send /start. It replies with a link code of up to 12 letters and digits. {tg ? <span className="note">Use /line SYMBOL DOLLARS in the bot to set a spark line.</span> : <span className="note">The bot is off until its token is set. The code is optional for now; once the bot is live it links your payment to your chat, and you set a spark line there with /line SYMBOL DOLLARS.</span>}</li>
              <li><time>Step 2</time>Choose the market on the card and sign. The transaction sends {usdc} USDC to the Tinderbox treasury with a memo that names the market and your code, so the payment and the alert are tied together without an account.</li>
              <li><time>Step 3</time>The payment checker reads the treasury&apos;s USDC account, finalized transactions only, and records a watch once the transfer and the memo check out. A watch lasts 30 days from that block.</li>
            </ol>
            <h2>What the transaction contains</h2>
            <div className="tbl-wrap" style={{ marginTop: 14 }}>
              <table className="tbl">
                <thead><tr><th>Instruction</th><th>Purpose</th></tr></thead>
                <tbody>
                  <tr><td>Compute budget</td><td>A small priority fee so the payment lands in busy blocks.</td></tr>
                  <tr><td>Create the treasury&apos;s USDC account if missing</td><td>Idempotent; does nothing when the account exists.</td></tr>
                  <tr><td>Transfer {usdc} USDC (checked)</td><td>The payment, with the mint and decimals checked by the token program.</td></tr>
                  <tr><td>Memo <code>tbx:watch:market:code</code></td><td>Which market you watch, and the code that ties it to your Telegram chat.</td></tr>
                </tbody>
              </table>
            </div>
            <p className="note" style={{ marginTop: 8 }}>Nothing else is signed. Tinderbox never holds your keys; your wallet shows the full transaction before you approve it. If your USDC balance is short, the card says so before anything is signed.</p>
          </div>
          <div className="watch-side">
            {options.length ? <WatchAction options={options} initial={initial} /> : <p className="status">The first scan has not run yet, so there is nothing to watch.</p>}
            <p className="note" style={{ marginTop: 14 }}>This is the live Action response, the same JSON a wallet or an X unfurl receives. To sign it you need a Blink client pointed at a public URL; the hosted version will link to one here.</p>
            {status && (
              <dl className="kv" style={{ marginTop: 16 }}>
                <dt>Cluster</dt><dd className="num">{status.cluster}</dd>
                <dt>Price</dt><dd className="num">{status.priceUsdc} USDC</dd>
                <dt>Active watches</dt><dd className="num">{status.activeSubscriptions}</dd>
                <dt>Payments seen</dt><dd className="num">{status.paymentsSeen}</dd>
                <dt>Payment checker</dt><dd>live</dd>
                <dt>Telegram</dt><dd>{status.telegram.enabled ? "live" : "off until a token is set"}</dd>
                <dt>Checked</dt><dd className="num">{status.lastCheckedAt ? utc(status.lastCheckedAt) : "not yet"}</dd>
              </dl>
            )}
          </div>
        </div>
      </section>

      {hot.length > 0 && (
        <Sec id="watchlist" eyebrow="Today" title="Markets worth a watch" alt sub="The six markets with the most leveraged open interest at Very High or Extreme. A watch on these is the one most likely to ring.">
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>Market</th><th>Rating</th><th className="r">Spark</th><th className="r">Ignition k</th><th className="r">Fuel</th></tr></thead>
              <tbody>
                {hot.map((s) => (
                  <tr key={s.coin}>
                    <td><Link href={`/m/${s.coin}`}><b>{s.symbol}</b></Link> <span className="note">{s.worst.side === "up" ? "▲ squeeze" : "▼ cascade"}</span></td>
                    <td><Chip c={s.worst.cls} /></td>
                    <td className="r num">{usd(s.worst.spark)}</td>
                    <td className="r num">{kfmt(s.worst.k)}×</td>
                    <td className="r num">{usd(s.worst.levOi)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="note" style={{ marginTop: 8 }}>Ratings computed {utc(board?.at)} from Coingecko, Jupiter and Hyperliquid data.</p>
        </Sec>
      )}

      <Sec id="questions" eyebrow="Questions" title="Before you pay">
        <Faq items={[
          { q: "Why 1 USDC?", a: <p>It is the hackathon price. The list price will be 5 USDC for 30 days, which is still less than one bad squeeze.</p> },
          { q: "Can I get a refund?", a: <p>There are no refunds at 1 USDC. If the scanner misses a rating for more than a day during your watch, the watch is extended by the gap.</p> },
          { q: "Does a watch tell me what to trade?", a: <p>No. It tells you when a market&apos;s fire danger changed. A rating is a model of fragility, not a forecast or a recommendation.</p> },
          { q: "Where can I see my watches?", a: <p>The count of active watches is on this page, and <code>/api/v1/watch?wallet=ADDRESS</code> lists the watches recorded for one wallet. Your transaction on the Solana explorer is also a receipt: the memo names the market.</p> },
        ]} />
      </Sec>
    </>
  );
}
