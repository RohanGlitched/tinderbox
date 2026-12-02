import type { ClassId } from "@/lib/model/params";
import { label } from "@/lib/format";

export function BlinkPreview({ symbol, cls, sentence }: { symbol: string; cls: ClassId; sentence: string }) {
  return (
    <div className="blink-card" aria-label="Preview of the Fire Watch Action card">
      <div style={{ background: `var(--c-${cls})`, color: `var(--c-${cls}-ink)`, padding: "22px 18px" }}>
        <p style={{ fontSize: 15 }}>{symbol} fire danger</p>
        <p className="sign" style={{ fontSize: 56 }}>{label(cls).toUpperCase()}</p>
      </div>
      <div className="b-body">
        <p style={{ fontWeight: 600 }}>{symbol} fire danger: {label(cls)}</p>
        <p className="muted" style={{ fontSize: 15 }}>{sentence}</p>
        <span className="btn btn-primary" aria-hidden="true">Watch {symbol} for 30 days: 1 USDC</span>
        <span className="btn" aria-hidden="true">Open the board</span>
      </div>
    </div>
  );
}
