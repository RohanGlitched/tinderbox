import Link from "next/link";

const CONTACT = process.env.NEXT_PUBLIC_CONTACT_EMAIL || "";
const mail = (subject: string) => (CONTACT ? `mailto:${CONTACT}?subject=${encodeURIComponent(subject)}` : "/pricing#pfaq");

export const TIERS = [
  {
    name: "Free", price: "$0", per: "no account, no key",
    who: "Traders and researchers checking a market before they size up.",
    gets: ["Today's board and every market page", "Spark calculator with live Jupiter checks", "Case files and the full record", "API: 100 calls a day, no key"],
    cta: { href: "/board", label: "Open the board" },
  },
  {
    name: "Fire Watch", price: "1 USDC", per: "per market, 30 days", hl: true,
    who: "Active traders on a thin market who want to hear when it gets more fragile.",
    gets: ["Message when the class rises", "Message when the spark falls below your line", "Paid through a Solana Action, no account", "List price 5 USDC after the hackathon"],
    cta: { href: "/watch", label: "Watch a market" },
  },
  {
    name: "Vault desk", price: "$299", per: "a month",
    who: "Depositors in market-making vaults such as HLP, and the people running them.",
    gets: ["Your vault's public positions mapped to ratings", "Daily report of the markets it is long or short into", "Webhooks on class changes", "90 days of rating history"],
    cta: { href: mail("Tinderbox vault desk"), label: "Ask about the vault desk" },
  },
  {
    name: "Venue desk", price: "$1,500–3,000", per: "a month",
    who: "Risk leads at perp venues, and builders deploying their own perp markets.",
    gets: ["Pre-listing spark report for any Solana mint", "Suggested open-interest cap per market", "Your own assumptions: leverage caps, hedged share", "99.5% API uptime commitment"],
    cta: { href: mail("Tinderbox venue desk"), label: "Ask about the venue desk" },
  },
];

export function Tiers() {
  return (
    <div className="tiers">
      {TIERS.map((t) => (
        <div className={`tier${t.hl ? " hl" : ""}`} key={t.name}>
          {t.hl && <span className="tag">Live on devnet</span>}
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
