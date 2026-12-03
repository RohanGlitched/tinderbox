"use client";
import { useState } from "react";

type Out = { kind: "idle" | "busy" | "ok" | "err"; text?: string; href?: string; sig?: string };

export function FaucetForm({ amount }: { amount: number }) {
  const [wallet, setWallet] = useState("");
  const [out, setOut] = useState<Out>({ kind: "idle" });
  const valid = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet.trim());
  const claim = async () => {
    setOut({ kind: "busy" });
    try {
      const r = await fetch("/api/faucet", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ account: wallet.trim() }) });
      const j = await r.json();
      if (r.ok && j.ok) setOut({ kind: "ok", text: `Sent ${j.amountUsdc} test-USDC${j.solSent ? ` and ${j.solSent} devnet SOL` : ""} to your wallet on devnet.`, href: j.explorer, sig: j.signature });
      else setOut({ kind: "err", text: j.error || j.message || `The faucet answered ${r.status}.` });
    } catch {
      setOut({ kind: "err", text: "Could not reach the faucet. Try again in a minute." });
    }
  };
  return (
    <div className="whs">
      <label className="field" htmlFor="fw">Your devnet wallet address
        <input id="fw" className="input" value={wallet} onChange={(e) => setWallet(e.target.value)} placeholder="Paste a Solana address (the same address works on devnet)" spellCheck={false} autoComplete="off" />
      </label>
      <div className="row" style={{ marginTop: 14 }}>
        <button className="btn primary" type="button" disabled={!valid || out.kind === "busy"} onClick={claim}>{out.kind === "busy" ? "Sending on devnet…" : `Send me ${amount} test-USDC`}</button>
        <span className="note">Devnet test tokens with no value. Nothing is signed by you.</span>
      </div>
      <div role="status" aria-live="polite" style={{ marginTop: 12 }}>
        {out.kind === "ok" && (
          <p style={{ margin: 0 }}>{out.text} <a href={out.href} target="_blank" rel="noreferrer">See it on Solana Explorer (devnet)</a>.</p>
        )}
        {out.kind === "err" && <p style={{ margin: 0 }}><b>Not sent.</b> {out.text}</p>}
      </div>
    </div>
  );
}
