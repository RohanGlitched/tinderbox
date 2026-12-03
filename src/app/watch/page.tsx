import Link from "next/link";
import { MFold } from "@/components/MFold";
import { getBoard, getWatchStatus } from "@/lib/data";
import { WatchAction } from "@/components/WatchAction";
import { Chip, Faq, PageHead, Sec } from "@/components/bits";
import { kfmt, usd, utc } from "@/lib/format";
import { getAlerts, getDeliveries } from "@/lib/alerts";
import { WebhookSetup } from "@/components/WebhookSetup";

type AlertRow = { id: string; coin: string; symbol: string; fromLabel: string; toLabel: string; to: string; k: number; spark: number; message: string; url: string; at: number; demo?: string; review?: { status: "ok" | "suspect" | "withdrawn"; reason: string; at: number } };
type DeliveryRow = { id: string; at: number; symbol: string; channel: string; ok: boolean; status: number | string; demo?: string };

export const revalidate = 60;
export const metadata = { title: "Fire Watch", description: "Watch a perp market for 30 days for 1 USDC, paid through a Solana Action." };

export default async function Watch() {
  const [board, status, alerts, deliveries] = await Promise.all([
    getBoard(), getWatchStatus(),
    getAlerts().catch(() => null),
    getDeliveries().catch(() => null),
  ]);
  // the delivery channels count as live once the worker has written an alert or delivery log
  const shipped = Boolean(alerts || deliveries);
  const alertItems = (alerts?.items ?? []) as AlertRow[];
  const deliveryItems = (deliveries?.items ?? []) as unknown as DeliveryRow[];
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
          <span className={shipped ? "schip on" : "schip"} role="listitem" title="Alerts are written to a public log, a feed, and optionally posted to your Discord or Slack webhook."><i />{shipped ? "Alerts: feed, webhook, in-page" : "Alerts: feed, webhook, in-page, arriving"}</span>
        </div>
      </PageHead>

      {(alertItems[0] || deliveryItems[0]) && (() => {
        const la = alertItems[0], ld = deliveryItems[0];
        const sent = ld ? alertItems.find((a) => a.coin && ld.symbol === a.symbol && Math.abs(a.at - ld.at) < 120_000) ?? null : null;
        return (
          <section className="body-sec" style={{ paddingTop: 22, paddingBottom: 6 }} aria-label="Last alert">
            <div className="body-in lastalert">
              <div>
                <h2 style={{ fontSize: 22, margin: "0 0 10px" }}>Last alert sent</h2>
                {ld ? (
                  <p style={{ margin: 0 }}><b>{utc(ld.at)}</b>: {ld.symbol} alert to <b>{ld.channel}</b>, {ld.ok ? `delivered (HTTP ${ld.status})` : `failed (${ld.status})`}. {ld.demo ? <span className="tag demo" title={ld.demo}>test delivery, local receiver</span> : <span className="tag">real</span>}</p>
                ) : <p style={{ margin: 0 }}>No alert has been delivered to a webhook yet.</p>}
                {la && <p className="note" style={{ marginTop: 8 }}>Last alert fired: <b>{la.symbol}</b> {la.fromLabel} → {la.toLabel}, {utc(la.at)}{la.demo ? " (test)" : " (real, a market moved up a class)"}.</p>}
                {ld?.demo && <p className="note" style={{ marginTop: 6 }}>The delivery above was an end-to-end test: the real alert path posting to a Discord-shaped receiver running on our own machine, to prove the path works before any user attaches a webhook. It is labelled so it cannot pass for a customer alert.</p>}
              </div>
            </div>
            <details className="body-in dp-more">
              <summary>What the Discord message looks like</summary>
              {(sent ?? alertItems.find((a) => a.demo)) && (() => {
                const a = (sent ?? alertItems.find((x) => x.demo))!;
                return (
                  <div className="dpreview" aria-label="What the Discord message looks like">
                    <span className="dp-h">{a.symbol} fire danger rose to {a.toLabel}</span>
                    <p>{a.message}</p>
                    <span className="dp-f">Tinderbox Fire Watch · {utc(a.at)}</span>
                  </div>
                );
              })()}
            </details>
          </section>
        );
      })()}

      <section className="body-sec">
        <div className="body-in split w">
          <div>
            <h2>What you get</h2>
            <ul className="prose" style={{ margin: "14px 0 34px" }}>
              <li>An alert when the market moves up a class (for example High to Very High), on either side.</li>
              <li>An alert when the spark falls below the dollar line you set, whatever the class.</li>
              <li>The rating card in each alert, with the spark sentence and a link to the market page.</li>
            </ul>
            <MFold label="Show how it works and what the transaction contains">
            <h2>How it works</h2>
            <ol className="tl" style={{ margin: "18px 0 34px" }}>
              <li><time>Step 1</time>Choose the market on the card and sign. The transaction sends {usdc} USDC to the Tinderbox treasury with a memo that names the market, so the payment and the watch are tied together without an account.</li>
              <li><time>Step 2</time>The payment checker reads the treasury&apos;s USDC account, finalized transactions only, and records a watch once the transfer and the memo check out. A watch lasts 30 days from that block.</li>
              <li><time>Step 3</time>Pick how alerts reach you: follow the public feed, or attach a Discord or Slack webhook to your watch. Every alert also appears in the record below.</li>
            </ol>
            <h2>What the transaction contains</h2>
            <div className="tbl-wrap" style={{ marginTop: 14 }}>
              <table className="tbl">
                <thead><tr><th>Instruction</th><th>Purpose</th></tr></thead>
                <tbody>
                  <tr><td>Compute budget</td><td>A small priority fee so the payment lands in busy blocks.</td></tr>
                  <tr><td>Create the treasury&apos;s USDC account if missing</td><td>Idempotent; does nothing when the account exists.</td></tr>
                  <tr><td>Transfer {usdc} USDC (checked)</td><td>The payment, with the mint and decimals checked by the token program.</td></tr>
                  <tr><td>Memo <code>tbx:watch:market:code</code></td><td>Which market you watch, and a short code that makes the memo unique to your payment.</td></tr>
                </tbody>
              </table>
            </div>
            <p className="note" style={{ marginTop: 8 }}>Nothing else is signed. Tinderbox never holds your keys; your wallet shows the full transaction before you approve it. If your USDC balance is short, the card says so before anything is signed.</p>
            </MFold>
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
                <dt>Alerts fired</dt><dd className="num">{alerts?.total ?? 0}</dd>
                <dt>Deliveries</dt><dd className="num">{deliveries ? `${deliveries.counts.ok} ok of ${deliveries.counts.total}` : "none yet"}</dd>
                <dt>Checked</dt><dd className="num">{status.lastCheckedAt ? utc(status.lastCheckedAt) : "not yet"}</dd>
              </dl>
            )}
          </div>
        </div>
      </section>

      <Sec id="delivery" eyebrow="Delivery" title="How an alert reaches you" alt sub={shipped ? "Three channels work today. None needs an account, and none holds your keys." : "Three channels are being switched on. None needs an account, and none holds your keys."}>
<MFold label="Show the delivery channels">
        <div className="chan">
          <div>
            <h3>In-page <span className={shipped ? "schip on" : "schip"}><i />{shipped ? "live" : "next"}</span></h3>
            <p>Every alert is written to a public log and listed below, newest first, with its market, class change and spark. Per market: <code>/api/v1/alerts?coin=fight-2</code>.</p>
          </div>
          <div>
            <h3>Feed <span className={shipped ? "schip on" : "schip"}><i />{shipped ? "live" : "next"}</span></h3>
            <p>Follow all markets or one in any reader. <a href="/api/v1/feed?format=rss">RSS</a> · <a href="/api/v1/feed">Atom</a> · one market: <code>/api/v1/feed/fight-2</code>.</p>
          </div>
          <div>
            <h3>Webhook <span className={shipped ? "schip on" : "schip"}><i />{shipped ? "live" : "next"}</span></h3>
            <p>Attach a Discord or Slack webhook to your watch. A test message is sent first and the URL is stored only if it accepts it. <a href="/api/v1/watch/webhook">How to attach one</a>.</p>
          </div>
          <div className="sec">
            <h3>Telegram <span className="schip"><i />coming</span></h3>
            <p>A bot for the same alerts, once its token is set. The three channels above do not wait for it.</p>
          </div>
        </div>
      </MFold>
      </Sec>

      <Sec id="webhook" eyebrow="Attach a webhook" title="Send alerts to Discord or Slack" sub="For a watch you have already paid for. You prove the payer wallet owns the watch by signing a short message; nothing is spent and no key leaves your wallet.">
<MFold label="Show the webhook setup">
        <WebhookSetup />
        <p className="note" style={{ marginTop: 10 }}>A test message is posted to the webhook first, and the URL is stored only if it accepts it. One webhook per watch. The URL is never shown again. Discord and Slack hosts only. Prefer curl? <a href="/api/v1/watch/webhook">The same call, documented</a>.</p>
      </MFold>
      </Sec>

      <Sec id="record" eyebrow="Alert record" title="Alerts that have fired" sub="This is the public log and the delivery log, read from the same files the worker writes. The FIGHT row is an end-to-end test, run against a receiver on our own machine to prove the path works; it is labelled and is not a market alert. A real alert never carries the label.">
        {alertItems.length ? (
          <>
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>When</th><th>Market</th><th>Class change</th><th className="r">Spark</th><th className="r">k</th><th>Record</th><th>Review</th></tr></thead>
              <tbody>
                {alertItems.slice(0, 10).map((a) => (
                  <tr className="alert-row" key={a.id}>
                    <td>{utc(a.at)}</td>
                    <td><Link href={`/m/${a.coin}`}><b>{a.symbol}</b></Link></td>
                    <td>{a.fromLabel} → <b>{a.toLabel}</b></td>
                    <td className="r num">{usd(a.spark)}</td>
                    <td className="r num">{kfmt(a.k)}×</td>
                    <td>{a.demo ? <span className="tag demo" title={a.demo}>test delivery, local receiver</span> : <span className="tag">real</span>}</td>
                    <td>{a.review ? <span className={`tag${a.review.status === "ok" ? "" : " demo"}`} title={a.review.reason}>{a.review.status}</span> : <span className="muted">not reviewed</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="note" style={{ marginTop: 8 }}>Review: <b>ok</b> means the alert came from a smoothed rating of a market still rated; <b>suspect</b> means it fired across a model change or before smoothing existed, so treat it as noise; <b>withdrawn</b> alerts (the market is now Cannot rate) are hidden from the feed.</p>
          </>
        ) : <p className="status">No alert has fired yet. The first class rise on a watched market appears here, and in the feed, within a minute of the scan that finds it.</p>}
        {deliveryItems.length > 0 && (
          <div className="tbl-wrap" style={{ marginTop: 16 }}>
            <table className="tbl">
              <thead><tr><th>Delivered</th><th>Market</th><th>Channel</th><th>Result</th><th>Record</th></tr></thead>
              <tbody>
                {deliveryItems.slice(0, 8).map((d) => (
                  <tr key={d.id}><td>{utc(d.at)}</td><td>{d.symbol}</td><td>{d.channel}</td><td>{d.ok ? `delivered (${d.status})` : `failed (${d.status})`}</td><td>{d.demo ? <span className="tag demo" title={d.demo}>test delivery, local receiver</span> : <span className="tag">real</span>}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="note" style={{ marginTop: 8 }}>Delivery rows hold no URL, token or wallet. {deliveries ? `${deliveries.counts.ok} of ${deliveries.counts.total} attempts delivered.` : ""}</p>
      </Sec>

      {hot.length > 0 && (
        <Sec id="watchlist" eyebrow="Today" title="Markets worth a watch" alt sub="The six markets with the most leveraged open interest at Very High or Extreme. A watch on these is the one most likely to ring.">
<MFold label="Show markets worth a watch">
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
        </MFold>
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
