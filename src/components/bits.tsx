import { CLASSES, CLASS_INDEX, type ClassId } from "@/lib/model/params";
import { label } from "@/lib/format";

export function Chip({ c, children }: { c: ClassId; children?: React.ReactNode }) {
  return <span className="chip" data-c={c}>{children ?? label(c)}</span>;
}

/** Cautious ↔ Hot range: classes between the two lit, Central outlined */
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

export function TokenImg({ src, alt }: { src: string; alt: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img src={src} alt={alt} width={26} height={26} loading="lazy" /> : <span aria-hidden="true" style={{ width: 26, height: 26, borderRadius: "50%", background: "var(--ash-sunk)", display: "inline-block" }} />;
}
