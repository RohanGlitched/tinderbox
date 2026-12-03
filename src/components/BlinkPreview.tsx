import type { ClassId } from "@/lib/model/params";
import { label } from "@/lib/format";

export function BlinkPreview({ symbol, cls, sentence }: { symbol: string; cls: ClassId; sentence: string }) {
  return (
    <div className="blink" aria-label="Preview of the Fire Watch card as it unfurls on X">
      <div className="blink-top" data-c={cls}>
        <p>{symbol} fire danger</p>
        <div className="big">{label(cls)}</div>
      </div>
      <div className="blink-b">
        <p>{symbol} fire danger: {label(cls)}</p>
        <p>{sentence}</p>
        <span className="btn primary" aria-hidden="true">Watch {symbol} for 30 days: 1 USDC</span>
        <span className="btn" aria-hidden="true">Open the board</span>
      </div>
    </div>
  );
}
