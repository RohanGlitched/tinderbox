import type { ClassId } from "@/lib/model/params";
import { label } from "@/lib/format";
import { Chip } from "@/components/bits";

export function BlinkPreview({ symbol, cls, sentence }: { symbol: string; cls: ClassId; sentence: string }) {
  return (
    <div className="blink" data-c={cls} aria-label="Preview of the Fire Watch card as it unfurls on X">
      <div className="blink-top">
        <div className="blink-k"><span>{symbol} fire danger</span><Chip c={cls} /></div>
        <div className="big">{label(cls)}</div>
      </div>
      <div className="blink-b">
        <p>{sentence}</p>
        <span className="btn primary" aria-hidden="true">Watch {symbol} for 30 days: 1 USDC</span>
        <span className="btn" aria-hidden="true">Open the board</span>
        <p className="blink-foot"><span className="schip"><i />Devnet</span> Mainnet switches on after review.</p>
      </div>
    </div>
  );
}
