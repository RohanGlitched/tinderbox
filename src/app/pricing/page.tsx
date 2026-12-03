import Link from "next/link";
import { getBoard, getMarket } from "@/lib/data";
import { kfmt, usd } from "@/lib/format";
import { Faq, PageHead, Sec } from "@/components/bits";
import { Tiers } from "@/components/Tiers";

export const revalidate = 60;
export const metadata = { title: "Pricing", description: "Free board and API, Fire Watch for traders (live on devnet), and two planned desks for vault depositors and perp venues." };

const CONTACT = process.env.NEXT_PUBLIC_CONTACT_EMAIL || "";

export default async function Pricing() {
  const board = await getBoard();
  const ex = board?.slats.find((s) => s.coin === "popcat") ?? board?.slats[0];
  const m = ex ? await getMarket(ex.coin) : null;
  return (
    <>
      <PageHead
        crumbs={[{ href: "/", label: "Home" }, { label: "Pricing" }]}
        title="Free to check, paid to be told"
        sub="The board, the calculator and the record are free, because a rating is only worth something if people can check it. You pay for being told when it changes, and for ratings shaped to your own book."
      />
      <section className="body-sec">
        <div className="body-in">
          <Tiers />
          <p className="note" style={{ marginTop: 14 }}>Pay-per-call API access beyond the free quota, settled in USDC on Solana, is planned after the hackathon.</p>
        </div>
      </section>

      <Sec id="why" eyebrow="Why a desk pays" title="The losses landed on vaults and venues" alt sub="The losses on these markets landed on the vaults that took the other side and on the venues that listed them.">
        <div className="tbl-wrap">
          <table className="tbl">
            <thead><tr><th>Event</th><th>Who paid</th><th>Reported loss</th></tr></thead>
            <tbody>
              <tr><td><Link href="/cases/jellyjelly">JELLYJELLY, Mar 2025</Link></td><td>Hyperliquid&apos;s HLP vault</td><td>About $12M unrealised (The Block); $13.5M at one point (CoinDesk)</td></tr>
              <tr><td><Link href="/cases/popcat">POPCAT, Nov 2025</Link></td><td>Hyperliquid&apos;s HLP vault</td><td>$4.9M (Cointelegraph); $4.5–4.9M (CCN)</td></tr>
              <tr><td><Link href="/cases/mango">MNGO, Oct 2022</Link></td><td>Mango Markets depositors</td><td>About $116M drained (Cointelegraph, SEC)</td></tr>
            </tbody>
          </table>
        </div>
        {ex && m?.oiCap.cap && (
          <div className="panel" style={{ padding: 22, marginTop: 20 }}>
            <p className="lab" style={{ margin: "0 0 8px" }}>The open-interest cap exists today on every market page; a venue desk would add more to it</p>
            <p style={{ margin: 0, color: "var(--tx2)", maxWidth: "70ch" }}>{ex.symbol} has <b className="num" style={{ color: "var(--tx)" }}>{usd(m.oiCap.current)}</b> of open interest and rates k = {kfmt(ex.worst.k)}. Keeping k under 1.5, which is Moderate, would mean capping open interest near <b className="num" style={{ color: "var(--tx)" }}>{usd(m.oiCap.cap)}</b> across all venues. <Link href={`/m/${ex.coin}#cap`}>See the market page</Link>.</p>
          </div>
        )}
      </Sec>

      <Sec id="alt" eyebrow="Against the alternatives" title="Where this fits">
        <div className="grid3">
          <div className="card"><h3>Risk firms</h3><p>Large protocols hire firms such as Gauntlet and Chaos Labs on retainer. Nothing comparable is self-serve for a small venue or a builder launching one market.</p></div>
          <div className="card"><h3>Liquidation heatmaps</h3><p>They show where leveraged positions might sit, but not how much spot has to trade to reach them, and they leave out Solana pools.</p></div>
          <div className="card"><h3>Depth data</h3><p>Order books show depth but not the perps resting on them. Tinderbox joins the two into one dollar figure a listing committee can argue about.</p></div>
        </div>
      </Sec>

      <Sec id="pfaq" eyebrow="Questions" title="Plans, plainly" alt>
        <Faq items={[
          { q: "Is the free tier going away?", a: <p>No. The board, market pages, calculator and record stay free. Ratings that can&apos;t be checked aren&apos;t worth paying for.</p> },
          { q: "Can I use the API in a bot?", a: <p>Yes. There is no key and no per-address limit, responses are cached at the edge, so please be kind. Every response carries the Coingecko attribution; keep it when you show the numbers.</p> },
          { q: "Do the planned desks get different ratings?", a: <p>The desks are planned and not built. When they exist they will use the same model and the same frozen thresholds, with your own assumptions shown beside the published ones.</p> },
          { q: "Is any of this financial advice?", a: <p>No. A rating measures how fragile a market is under stated assumptions. It does not say which way a price will go or what to trade.</p> },
          { q: "How do I reach you?", a: <p>{CONTACT ? <>Email <a href={`mailto:${CONTACT}`}>{CONTACT}</a>. Nothing you send is stored by the site.</> : "A contact address goes up with the hosted version. Until then the API and the docs are the way in."}</p> },
        ]} />
      </Sec>
    </>
  );
}
