import Link from "next/link";

const CONTACT = process.env.NEXT_PUBLIC_CONTACT_EMAIL || "";
const mail = (subject: string) => (CONTACT ? `mailto:${CONTACT}?subject=${encodeURIComponent(subject)}` : "/pricing#pfaq");

export const TIERS = [
  {
    name: "Free", price: "$0", per: "no account, no key",
    who: "Traders and researchers checking a market before they size up.",
    gets: ["Today's board and every market page", "Spark calculator with live Jupiter checks", "Case files and the full record", "API: no key, edge-cached"],
    cta: { href: "/board", label: "Open the board" },
  },
  {
    name: "Fire Watch", price: "1 USDC", per: "per market, 30 days", hl: true,
    who: "Active traders on a thin market who want to hear when it gets more fragile.",
    gets: ["Message when the class rises", "Message when the spark falls below your line", "Paid through a Solana Action, no account", "Planned list price: 5 USDC after the hackathon"],
    cta: { href: "/watch", label: "Watch a market" },
  },
  {
    name: "Vault desk", price: "Planned", per: "not built yet", planned: true,
    who: "Depositors in market-making vaults such as HLP, and the people running them.",
    gets: ["Planned: a vault's public positions mapped to ratings", "Planned: a daily report of the markets it is long or short into", "Exists today: webhooks and a feed on class changes, through Fire Watch"],
    cta: { href: mail("Tinderbox vault desk"), label: "Tell us you want it" },
  },
  {
    name: "Venue desk", price: "Planned", per: "not built yet", planned: true,
    who: "Risk leads at perp venues, and builders deploying their own perp markets.",
    gets: ["Exists today: a suggested open-interest cap per market, on every market page", "Planned: a pre-listing spark report for any Solana mint", "Planned: your own assumptions (leverage caps, hedged share) beside the published ones"],
    cta: { href: mail("Tinderbox venue desk"), label: "Tell us you want it" },
  },
];

export function Tiers() {
  return (
    <div className="tiers">
      {TIERS.map((t) => (
        <div className={`tier${t.hl ? " hl" : ""}`} key={t.name}>
          {t.hl && <span className="tag">Live on devnet</span>}{"planned" in t && t.planned && <span className="tag">Planned</span>}
          <h3>{t.name}</h3>
          <p style={{ margin: 0 }}><span className="price">{t.price}</span><span className="per">{t.per}</span></p>
          <p className="who">{t.who}</p>
          <ul>{t.gets.map((g) => <li key={g}>{g}</li>)}</ul>
          {t.cta.href.startsWith("mailto:") ? <a className="btn" href={t.cta.href}>{t.cta.label}</a> : <Link className={t.hl ? "btn primary" : "btn"} href={t.cta.href}>{t.cta.label}</Link>}
        </div>
      ))}
    </div>
  );
}
