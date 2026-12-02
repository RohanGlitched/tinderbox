"use client";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";

type M = { coin: string; symbol: string; name: string; mint: string };

export function MarketSearch({ markets }: { markets: M[] }) {
  const router = useRouter();
  const id = useId();
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const go = (e: React.FormEvent) => {
    e.preventDefault();
    const s = q.trim().toLowerCase();
    if (!s) {
      setMsg("Type a token symbol (WIF), a Coingecko id (dogwifcoin) or paste a Solana mint.");
      return;
    }
    const hit = markets.find((m) => m.symbol.toLowerCase() === s || m.coin === s || m.mint.toLowerCase() === s || m.name.toLowerCase() === s);
    if (hit) {
      setMsg(null);
      router.push(`/m/${hit.coin}`);
      return;
    }
    const isMint = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(q.trim());
    setMsg(isMint ? "No perp references this mint yet. Paste another mint or pick a market from the board." : `No rated perp market matches “${q.trim()}”. The board covers Solana-native tokens with at least $1M of open interest.`);
  };
  return (
    <form onSubmit={go} role="search" aria-label="Check a market">
      <label htmlFor={id} className="field">Check a market</label>
      <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
        <input id={id} className="input" list={`${id}-l`} placeholder="WIF, POPCAT or a mint" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" spellCheck={false} />
        <datalist id={`${id}-l`}>
          {markets.map((m) => <option key={m.coin} value={m.symbol}>{m.name}</option>)}
        </datalist>
        <button className="btn btn-primary" type="submit">Check</button>
      </div>
      {msg && <p className="note" role="status" style={{ marginTop: 8 }}>{msg}</p>}
    </form>
  );
}
