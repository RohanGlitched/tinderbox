import Link from "next/link";
import { getBoard, getMarket } from "@/lib/data";
import { kfmt, usd } from "@/lib/format";

export const revalidate = 60;
export const metadata = { title: "Pricing", description: "Free board and API, Fire Watch for traders, and risk desks for vault depositors and perp venues." };

const CONTACT = process.env.NEXT_PUBLIC_CONTACT_EMAIL || "";
const mail = (subject: string) => (CONTACT ? `mailto:${CONTACT}?subject=${encodeURIComponent(subject)}` : "#pfaq");

const TIERS = [
  {
    name: "Free",
    price: "$0",
    per: "no account, no key",
    who: "Traders, researchers, anyone checking a market before they size up.",
    gets: ["Today's board and every market page", "Spark calculator with live Jupiter checks", "Case files and the full record", "API: 100 calls a day, no key"],
    cta: { href: "/", label: "Open the board" },
  },
  {
    name: "Fire Watch",
    price: "1 USDC",
    per: "per market, 30 days",
    who: "Active traders who hold a position on a thin market and want to hear when it gets more fragile.",
    gets: ["Telegram message when the class rises", "Message when Spark@Q falls below your line", "Paid through a Solana Action, no account", "List price 5 USDC after the hackathon"],
    cta: { href: "/watch", label: "Watch a market" },
  },
  {
    name: "Vault desk",
    price: "$299",
    per: "a month",
    who: "Depositors in market-making vaults such as HLP, and the people running them.",
    gets: ["Your vault's public positions mapped to ratings", "Daily PDF of the markets it is short or long into", "Webhooks on class changes", "90 days of rating history"],
    cta: { href: mail("Tinderbox vault desk"), label: "Ask about the vault desk" },
  },
  {
    name: "Venue desk",
    price: "$1,500–3,000",
    per: "a month",
    who: "Risk leads at perp venues, and builders deploying their own perp markets on Hyperliquid.",
    gets: ["Pre-listing spark report for any Solana mint", "Suggested open interest cap per market", "Your own assumptions: leverage caps, hedged share", "99.5% API uptime commitment"],
    cta: { href: mail("Tinderbox venue desk"), label: "Ask about the venue desk" },
  },
];

export default async function Pricing() {
  const board = await getBoard();
  const ex = board?.slats.find((s) => s.coin === "popcat") ?? board?.slats[0];
  const m = ex ? await getMarket(ex.coin) : null;
  return (
    <div className="wrap">
      <section className="section-tight">
        <h1 className="page-title">Pricing</h1>
        <p className="lede" style={{ maxWidth: "62ch", marginTop: 14 }}>
          The board, the calculator and the record are free, because a rating is only worth something if people can check it. You pay for being told when it changes, and for ratings shaped to your own book.
        </p>
        <div className="tiers">
          {TIERS.map((t) => (
            <div className="tier" key={t.name}>
              <h2 style={{ fontSize: 24 }}>{t.name}</h2>
              <p><span className="price">{t.price}</span>{t.per && <span className="note" style={{ display: "block", marginTop: 4 }}>{t.per}</span>}</p>
              <p className="muted" style={{ fontSize: 15 }}>{t.who}</p>
              <ul>{t.gets.map((g) => <li key={g}>{g}</li>)}</ul>
              <p style={{ marginTop: "auto" }}>
                {t.cta.href.startsWith("mailto:")
                  ? <a className="btn" href={t.cta.href}>{t.cta.label}</a>
                  : <Link className={t.name === "Fire Watch" ? "btn btn-primary" : "btn"} href={t.cta.href}>{t.cta.label}</Link>}
              </p>
            </div>
          ))}
        </div>
        <p className="note" style={{ marginTop: 14 }}>Pay-per-call API access beyond the free quota, settled in USDC on Solana, is planned after the hackathon.</p>
      </section>

      <section className="section cols" aria-labelledby="why">
        <div className="span-5">
          <h2 id="why">Why a desk pays</h2>
          <p className="lede">The losses on these markets landed on the vaults that took the other side and on the venues that listed them.</p>
        </div>
        <div className="span-7">
          <table className="tbl cards">
            <thead><tr><th>Event</th><th>Who paid</th><th>Reported loss</th></tr></thead>
            <tbody>
              <tr><td data-l=""><Link href="/cases/jellyjelly">JELLYJELLY, Mar 2025</Link></td><td data-l="Who paid">Hyperliquid&apos;s HLP vault</td><td data-l="Loss">About $12M unrealised (The Block); $13.5M at one point (CoinDesk)</td></tr>
              <tr><td data-l=""><Link href="/cases/popcat">POPCAT, Nov 2025</Link></td><td data-l="Who paid">Hyperliquid&apos;s HLP vault</td><td data-l="Loss">$4.9M (Cointelegraph); $4.5–4.9M (CCN)</td></tr>
              <tr><td data-l=""><Link href="/cases/mango">MNGO, Oct 2022</Link></td><td data-l="Who paid">Mango Markets depositors</td><td data-l="Loss">About $116M drained (Cointelegraph, SEC)</td></tr>
            </tbody>
          </table>
          {ex && m?.oiCap.cap && (
            <p style={{ marginTop: 18 }}>
              What the venue desk adds, on today&apos;s data: {ex.symbol} has {usd(m.oiCap.current)} of open interest and rates k = {kfmt(ex.worst.k)}. Keeping k under 1.5, which is Moderate, would mean capping open interest near {usd(m.oiCap.cap)} across all venues. <Link href={`/m/${ex.coin}`}>See the market page</Link>.
            </p>
          )}
        </div>
      </section>

      <section className="section cols" aria-labelledby="alt">
        <div className="span-5"><h2 id="alt">Against the alternatives</h2></div>
        <div className="span-7 measure">
          <p>Large protocols hire risk firms such as Gauntlet and Chaos Labs on retainer. Nothing comparable is self-serve for a small venue or a builder launching one market.</p>
          <p style={{ marginTop: 12 }}>Liquidation heatmaps show where leveraged positions might sit, but not how much spot has to trade to reach them, and they leave out Solana pools. Depth data shows order books but not the perps resting on them. Tinderbox joins the two into one dollar figure a listing committee can argue about.</p>
        </div>
      </section>

      <section className="section cols" aria-labelledby="pfaq">
        <div className="span-5"><h2 id="pfaq">Questions</h2></div>
        <div className="span-7">
          <dl className="kv faq">
            <dt>Is the free tier going away?</dt><dd>No. The board, market pages, calculator and record stay free. Ratings that can&apos;t be checked aren&apos;t worth paying for.</dd>
            <dt>Can I use the API in a bot?</dt><dd>Yes, within 100 calls a day per address. Every response carries the Coingecko attribution; keep it when you show the numbers.</dd>
            <dt>Do the desks get different ratings?</dt><dd>Same model, same frozen thresholds. Desks can run their own assumptions next to the published ones, and both are shown side by side.</dd>
            <dt>Is any of this financial advice?</dt><dd>No. A rating measures how fragile a market is under stated assumptions. It does not say which way a price will go or what to trade.</dd>
            <dt>How do I reach you?</dt><dd>{CONTACT ? <>Email <a href={`mailto:${CONTACT}`}>{CONTACT}</a>. Nothing you send is stored by the site.</> : "A contact address goes up with the hosted version. Until then the API and the field guide are the way in."}</dd>
          </dl>
        </div>
      </section>
    </div>
  );
}
