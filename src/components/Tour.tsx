"use client";
import Link from "next/link";
import { Suspense, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

export type TourCfg = { coin: string; symbol: string };
export const tourSteps = (c: TourCfg) => [
  { n: 1, name: "Board", href: `/board?tour=1&c=${c.coin}&s=${c.symbol}`, text: `Every Solana-token perp, rated by how little spot buying or selling starts a cascade. Tap the Extreme tile.` },
  { n: 2, name: c.symbol, href: `/m/${c.coin}?tour=2&c=${c.coin}&s=${c.symbol}`, text: `One sentence: the spot that sets it off, and the liquidations that follow. Read how the rating was set.` },
  { n: 3, name: "Calculator", href: `/spark/${c.coin}?tour=3&c=${c.coin}&s=${c.symbol}`, text: `Type any spend. It is the same model on the same stored inputs; check it against a live Jupiter quote.` },
  { n: 4, name: "Record", href: `/record?tour=4&c=${c.coin}&s=${c.symbol}`, text: `Every board is sealed on Solana each day. Verify one in your browser, and see what is scored on 5 Dec.` },
  { n: 5, name: "Fire Watch", href: `/watch?coin=${c.coin}&tour=5&c=${c.coin}&s=${c.symbol}`, text: `Watch ${c.symbol} for 1 USDC. Alerts arrive by feed, webhook or in-page.` },
];

/** The demo path as five links in a row, and a step-through that walks the same five pages. */
export function Tour({ cfg }: { cfg: TourCfg }) {
  const steps = tourSteps(cfg);
  return (
    <div className="tour">
      <ol className="tour-r">
        {steps.map((s) => (
          <li key={s.n}><Link href={s.href}><span className="n">{s.n}</span><b>{s.name}</b></Link></li>
        ))}
      </ol>
      <Link className="btn primary" href={steps[0].href}>Take the tour</Link>
    </div>
  );
}

function Bar() {
  const sp = useSearchParams();
  const path = usePathname();
  const router = useRouter();
  const [hide, setHide] = useState(false);
  const t = Number(sp.get("tour"));
  const coin = sp.get("c"), symbol = sp.get("s");
  if (!t || t < 1 || t > 5 || !coin || !symbol || hide) return null;
  const steps = tourSteps({ coin, symbol });
  const cur = steps[t - 1];
  const next = steps[t], prev = steps[t - 2];
  return (
    <aside className="tourbar" aria-label={`Tour, step ${t} of 5`}>
      <div className="tb-t"><span className="tb-n">Tour {t} / 5</span><b>{cur.name}</b></div>
      <p>{cur.text}</p>
      <div className="tb-b">
        {prev && <Link className="btn sm" href={prev.href}>Back</Link>}
        {next ? <Link className="btn primary sm" href={next.href}>Next: {next.name}</Link> : <Link className="btn primary sm" href="/">Finish</Link>}
        <button type="button" className="btn sm" onClick={() => { setHide(true); router.replace(path); }}>Close</button>
      </div>
    </aside>
  );
}

export function TourBar() {
  return <Suspense fallback={null}><Bar /></Suspense>;
}
