"use client";
import { useState } from "react";
import Link from "next/link";
import { usd } from "@/lib/format";

export type PeekEx = { wallet: string; positions: { market: string; side: "long" | "short"; sizeUsd: number; leverage: number; entryPrice: number; liquidationPrice: number; rated: boolean }[] } | null;
type Ex = PeekEx;

const SOL = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/, HL = /^0x[0-9a-fA-F]{40}$/;

/** Home-page "check your own position": two inputs that hand the address to /position, and a worked example from the live public example wallet. */
export function PositionPeek({ example, hlExample }: { example: Ex; hlExample: Ex }) {
  const [sol, setSol] = useState("");
  const [hl, setHl] = useState("");
  const [err, setErr] = useState("");
  const go = (v: string, re: RegExp, what: string) => {
    const w = v.trim();
    if (!re.test(w)) { setErr(`That is not a ${what} address.`); return; }
    window.location.href = `/position?wallet=${encodeURIComponent(w)}`;
  };
  const row = example?.positions.find((p) => p.rated && p.liquidationPrice > 0) ?? example?.positions.find((p) => p.liquidationPrice > 0);
  return (
    <div className="ppeek">
      <div className="pp-f">
        <label><span className="lab">Solana wallet (Jupiter Perps)</span>
          <span className="pf-row"><input className="input" placeholder="Solana address" autoComplete="off" spellCheck={false} value={sol} onChange={(e) => { setSol(e.target.value); setErr(""); }} onKeyDown={(e) => { if (e.key === "Enter") go(sol, SOL, "Solana"); }} /><button type="button" className="btn primary" onClick={() => go(sol, SOL, "Solana")}>Check</button></span></label>
        <label><span className="lab">Hyperliquid address</span>
          <span className="pf-row"><input className="input" placeholder="0x…" autoComplete="off" spellCheck={false} value={hl} onChange={(e) => { setHl(e.target.value); setErr(""); }} onKeyDown={(e) => { if (e.key === "Enter") go(hl, HL, "Hyperliquid"); }} /><button type="button" className="btn primary" onClick={() => go(hl, HL, "Hyperliquid")}>Check</button></span></label>
        {err && <p className="note" role="status">{err}</p>}
        <p className="note">Read-only, nothing is stored. We read open positions from the Jupiter Perps program on mainnet and from Hyperliquid&apos;s public API.</p>
      </div>
      <div className="pp-ex">
        <span className="lab">Worked example · live public wallet</span>
        {row && example ? (
          <>
            <p><b>{row.market} {row.side}</b>, {usd(row.sizeUsd)} at {row.leverage.toFixed(1)}×, entered near ${row.entryPrice.toPrecision(4)}, liquidated at ${row.liquidationPrice.toPrecision(4)}. We turn that price into dollars of spot: how much would have to trade to carry the market there.</p>
            <Link className="btn" href={`/position?wallet=${example.wallet}`}>See it worked through</Link>{hlExample && <> <Link className="btn" href={`/position?wallet=${hlExample.wallet}`}>Hyperliquid example</Link></>}
          </>
        ) : <p>Open the tool to load a live public example.</p>}
        {!row && <Link className="btn" href="/position">Open the position tool</Link>}
      </div>
    </div>
  );
}
