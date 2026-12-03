import { CLASSES, CLASS_INDEX, type ClassId } from "@/lib/model/params";
import Link from "next/link";
import { label } from "@/lib/format";
import type { Flag } from "@/lib/types";

export const level = (c: ClassId) => CLASS_INDEX[c] + 1;

/** Five rising bars: how many are lit is the rating, so the class never depends on colour alone. */
export function Pips({ c }: { c: ClassId }) {
  return (
    <span className="pips" data-n={level(c)} aria-hidden="true">
      <i /><i /><i /><i /><i />
    </span>
  );
}

export function Chip({ c, children, line }: { c: ClassId; children?: React.ReactNode; line?: boolean }) {
  return (
    <span className={line ? "chip line" : "chip"} data-c={c}>
      <Pips c={c} />
      {children ?? label(c)}
    </span>
  );
}

/** Neutral chip for a market the sanity gate refused to rate: no class, no colour from the ramp. */
export function CannotChip({ line }: { line?: boolean }) {
  return (
    <span className={line ? "chip line" : "chip"} data-c="none">
      <span className="pips off" aria-hidden="true"><i /><i /><i /><i /><i /></span>
      Cannot rate
    </span>
  );
}

export const warnCount = (flags?: Flag[]) => (flags ?? []).filter((f) => f.severity === "warn").length;

/** Flags from the sanity gate, worst first. Severity is shown with a symbol and a word, never colour alone. */
export function FlagList({ flags, skipInfo }: { flags?: Flag[]; skipInfo?: boolean }) {
  const order = { block: 0, warn: 1, info: 2 } as const;
  const list = [...(flags ?? [])].filter((f) => !(skipInfo && f.severity === "info")).sort((a, b) => order[a.severity] - order[b.severity]);
  if (!list.length) return null;
  const mark = { block: "×", warn: "!", info: "i" } as const;
  const word = { block: "Blocks the rating", warn: "Warning", info: "Note" } as const;
  return (
    <ul className="flags">
      {list.map((f) => (
        <li key={f.code} data-sev={f.severity}>
          <span className="fm" aria-hidden="true">{mark[f.severity]}</span>
          <span><b className="fw">{word[f.severity]}</b>{f.message}</span>
        </li>
      ))}
    </ul>
  );
}

export function Logo({ size = 20 }: { size?: number }) {
  return (
    <svg className="mark" width={size} height={size} viewBox="0 0 18 18" aria-hidden="true">
      <rect x="1" y="1" width="9" height="9" rx="1.5" fill="var(--x)" />
      <rect x="11" y="1" width="6" height="6" rx="1.5" fill="var(--vh)" />
      <rect x="11" y="8" width="6" height="9" rx="1.5" fill="var(--h)" />
      <rect x="1" y="11" width="4" height="6" rx="1.5" fill="var(--m)" />
      <rect x="6" y="11" width="4" height="6" rx="1.5" fill="var(--l)" />
    </svg>
  );
}

/** Cautious to Hot range: classes between the two lit, Central outlined */
export function RangeBar({ cautious, central, hot }: { cautious: ClassId; central: ClassId; hot: ClassId }) {
  const lo = Math.min(CLASS_INDEX[cautious], CLASS_INDEX[hot]);
  const hi = Math.max(CLASS_INDEX[cautious], CLASS_INDEX[hot]);
  const desc = lo === hi ? `${label(central)} in every scenario` : `${label(central)}, could be ${CLASSES[lo].label} to ${CLASSES[hi].label}`;
  return (
    <span className="range" role="img" aria-label={desc} title={desc}>
      {CLASSES.map((c, i) => (
        <span key={c.id} data-c={c.id} data-on={i >= lo && i <= hi} data-mid={c.id === central} />
      ))}
    </span>
  );
}

export function rangeWords(r: { cautious: ClassId; central: ClassId; hot: ClassId }) {
  const lo = Math.min(CLASS_INDEX[r.cautious], CLASS_INDEX[r.hot]);
  const hi = Math.max(CLASS_INDEX[r.cautious], CLASS_INDEX[r.hot]);
  return lo === hi ? `${label(r.central)} in all three scenarios` : `${label(r.central)}, could be ${CLASSES[lo].label} to ${CLASSES[hi].label}`;
}

export function CgCredit({ onchain = false, jup = false, hl = false }: { onchain?: boolean; jup?: boolean; hl?: boolean }) {
  return (
    <p className="attrib">
      <a href="https://www.coingecko.com/en/api" rel="noopener">Data provided by Coingecko</a>
      {onchain && <>. <a href="https://www.geckoterminal.com" rel="noopener">On-chain data provided by GeckoTerminal</a></>}
      {jup && <>. Solana quotes from <a href="https://dev.jup.ag" rel="noopener">Jupiter</a></>}
      {hl && <>. Perp books from <a href="https://app.hyperliquid.xyz" rel="noopener">Hyperliquid</a></>}.
    </p>
  );
}

export function TokenImg({ src, alt = "", size = 36 }: { src?: string; alt?: string; size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img className="tok" src={src} alt={alt} width={size} height={size} loading="lazy" /> : <span className="tok" aria-hidden="true" style={{ display: "inline-block", width: size, height: size }} />;
}

export function PageHead({ crumbs, title, sub, children, aside }: { aside?: React.ReactNode; crumbs?: { href?: string; label: string }[]; title: React.ReactNode; sub?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <header className="ph">
      <div className={`ph-in${aside ? " has-aside" : ""}`}>
        <div className="ph-main">
        {crumbs && (
          <nav className="crumbs" aria-label="Breadcrumb">
            {crumbs.map((c, i) => (
              <span key={i} style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
                {i > 0 && <span aria-hidden="true">/</span>}
                {c.href ? <Link href={c.href}>{c.label}</Link> : <span aria-current="page">{c.label}</span>}
              </span>
            ))}
          </nav>
        )}
        <h1>{title}</h1>
        {sub && <p className="sub">{sub}</p>}
        {children}
        </div>
        {aside && <aside className="ph-aside">{aside}</aside>}
      </div>
    </header>
  );
}

export function Sec({ id, eyebrow, title, sub, alt, first, children }: { id?: string; eyebrow?: string; title?: React.ReactNode; sub?: React.ReactNode; alt?: boolean; first?: boolean; children?: React.ReactNode }) {
  return (
    <section className={`sec${alt ? " alt" : ""}${first ? " first" : ""}`} id={id} aria-labelledby={id ? `${id}-h` : undefined}>
      <div className="sec-in">
        {(title || eyebrow) && (
          <header className="sec-h">
            {eyebrow && <p className="eyebrow">{eyebrow}</p>}
            {title && <h2 id={id ? `${id}-h` : undefined}>{title}</h2>}
            {sub && <p className="sub">{sub}</p>}
          </header>
        )}
        {children}
      </div>
    </section>
  );
}

export function Faq({ items }: { items: { q: string; a: React.ReactNode }[] }) {
  return (
    <div className="faq">
      {items.map((it) => (
        <details key={it.q}>
          <summary>{it.q}</summary>
          <div>{it.a}</div>
        </details>
      ))}
    </div>
  );
}
