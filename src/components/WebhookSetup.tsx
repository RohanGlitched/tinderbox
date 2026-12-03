"use client";
import { useState } from "react";

type Provider = { publicKey?: { toString(): string }; connect: () => Promise<{ publicKey: { toString(): string } }>; signMessage?: (m: Uint8Array, enc?: string) => Promise<{ signature: Uint8Array } | Uint8Array> };

async function sha256Hex(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
const toB64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));

export function WebhookSetup() {
  const [sub, setSub] = useState("");
  const [wallet, setWallet] = useState("");
  const [url, setUrl] = useState("");
  const [line, setLine] = useState("");
  const [action, setAction] = useState<"set" | "remove">("set");
  const [msg, setMsg] = useState("");
  const [ts, setTs] = useState(0);
  const [sig, setSig] = useState("");
  const [state, setState] = useState<{ kind: "idle" | "busy" | "ok" | "err"; text?: string }>({ kind: "idle" });

  const prepare = async () => {
    const t = Date.now();
    const h = action === "remove" ? "-" : await sha256Hex(url.trim());
    setTs(t);
    setMsg(`Tinderbox Fire Watch webhook\nsubscription: ${sub.trim()}\naction: ${action}\nurl-sha256: ${h}\nts: ${t}`);
    setSig("");
    setState({ kind: "idle" });
  };
  const ready = sub.trim().length > 20 && wallet.trim().length > 30 && (action === "remove" || url.trim().startsWith("https://"));

  const walletSign = async () => {
    const p = (window as unknown as { solana?: Provider; phantom?: { solana?: Provider } }).phantom?.solana ?? (window as unknown as { solana?: Provider }).solana;
    if (!p || !p.signMessage) { setState({ kind: "err", text: "No wallet that can sign a message was found in this browser. Sign the message above in your wallet and paste the signature." }); return; }
    try {
      const c = await p.connect();
      const pk = c.publicKey.toString();
      if (pk !== wallet.trim()) { setState({ kind: "err", text: `The connected wallet is ${pk.slice(0, 4)}…${pk.slice(-4)}, not the payer wallet you entered. Connect the wallet that paid.` }); return; }
      const r = await p.signMessage(new TextEncoder().encode(msg), "utf8");
      const bytes = r instanceof Uint8Array ? r : r.signature;
      setSig(toB64(bytes));
      setState({ kind: "idle" });
    } catch (e) {
      setState({ kind: "err", text: e instanceof Error ? e.message : "The wallet declined to sign." });
    }
  };

  const submit = async () => {
    setState({ kind: "busy" });
    try {
      const r = await fetch("/api/v1/watch/webhook", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ subscription: sub.trim(), wallet: wallet.trim(), action, webhookUrl: action === "set" ? url.trim() : undefined, sparkLine: line ? Number(line) : undefined, ts, signature: sig.trim() }),
      });
      const j = await r.json();
      if (r.ok) setState({ kind: "ok", text: action === "remove" ? "Webhook removed." : `Attached. A test message was delivered first.${j.webhook?.masked ? ` Stored as ${j.webhook.masked}.` : ""} The URL is not shown again.` });
      else setState({ kind: "err", text: j.error || `The server answered ${r.status}.` });
    } catch {
      setState({ kind: "err", text: "Could not reach the server. Try again." });
    }
  };

  return (
    <div className="whs">
      <div className="whs-grid">
        <label>Payment signature<input value={sub} onChange={(e) => setSub(e.target.value)} placeholder="The signature of your Fire Watch payment" spellCheck={false} autoComplete="off" /></label>
        <label>Payer wallet<input value={wallet} onChange={(e) => setWallet(e.target.value)} placeholder="The wallet that paid" spellCheck={false} autoComplete="off" /></label>
        <label>Action
          <select value={action} onChange={(e) => setAction(e.target.value as "set" | "remove")}><option value="set">Attach or replace</option><option value="remove">Remove</option></select>
        </label>
        {action === "set" && <label>Discord or Slack webhook URL<input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://discord.com/api/webhooks/…" spellCheck={false} autoComplete="off" /></label>}
        {action === "set" && <label>Spark line, optional (USD)<input value={line} onChange={(e) => setLine(e.target.value.replace(/[^0-9.]/g, ""))} inputMode="decimal" placeholder="Also alert when the spark falls under this" /></label>}
      </div>
      <div className="row" style={{ marginTop: 14 }}>
        <button className="btn" type="button" disabled={!ready} onClick={prepare}>1. Prepare the message</button>
        <button className="btn" type="button" disabled={!msg} onClick={walletSign}>2. Sign with my wallet</button>
        <button className="btn primary" type="button" disabled={!msg || !sig || state.kind === "busy"} onClick={submit}>{state.kind === "busy" ? "Sending…" : "3. Send"}</button>
      </div>
      {msg && (
        <>
          <p className="note" style={{ marginTop: 12 }}>Message to sign, valid for 10 minutes. It carries a hash of your URL, never the URL, and signing it costs nothing.</p>
          <pre className="whs-msg">{msg}</pre>
          <label className="whs-sig">Signature (base58 or base64). Filled in if your browser wallet signed it; otherwise paste one made elsewhere.
            <input value={sig} onChange={(e) => setSig(e.target.value)} spellCheck={false} autoComplete="off" />
          </label>
        </>
      )}
      {state.text && <p className="status" data-k={state.kind === "ok" ? "ok" : "error"} role="status" style={{ marginTop: 12 }}>{state.text}</p>}
    </div>
  );
}
