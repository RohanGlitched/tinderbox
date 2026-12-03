"use client";
import { useEffect, useState } from "react";

type Action = {
  title: string;
  description: string;
  icon: string;
  links: { actions: { type: string; label: string; href: string }[] };
};

/** Renders the live Action response, exactly what a wallet or X unfurl receives. */
export function WatchAction({ options, initial }: { options: { coin: string; symbol: string }[]; initial: string }) {
  const [coin, setCoin] = useState(initial);
  const [st, setSt] = useState<{ k: "busy" | "ok" | "error"; a?: Action; text?: string }>({ k: "busy" });
  const [origin, setOrigin] = useState("");
  useEffect(() => {
    setOrigin(window.location.origin);
    const c = new URLSearchParams(window.location.search).get("coin");
    if (c && options.some((o) => o.coin === c)) setCoin(c);
  }, [options]);
  useEffect(() => {
    let live = true;
    setSt({ k: "busy" });
    fetch(`/api/actions/watch?token=${encodeURIComponent(coin)}`)
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.message || "The Action did not answer.");
        if (live) setSt({ k: "ok", a: j as Action });
      })
      .catch((e: Error) => live && setSt({ k: "error", text: e.message }));
    return () => {
      live = false;
    };
  }, [coin]);
  const actionUrl = origin ? `${origin}/api/actions/watch?token=${coin}` : "";
  return (
    <div style={{ display: "grid", gap: 14 }}>
      <label className="field" style={{ maxWidth: 460 }}>
        <span>Market</span>
        <select value={coin} onChange={(e) => setCoin(e.target.value)} className="input">
          {options.map((o) => <option key={o.coin} value={o.coin}>{o.symbol}</option>)}
        </select>
      </label>
      <div className="blink" aria-busy={st.k === "busy"} aria-label="Fire Watch Action, rendered from the live endpoint">
        {st.k === "ok" && st.a ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={st.a.icon} alt={st.a.title} width={460} height={460} style={{ width: "100%", height: "auto", display: "block", aspectRatio: "1 / 1", background: "var(--panel2)" }} />
            <div className="blink-b">
              <p>{st.a.title}</p>
              <p>{st.a.description}</p>
              <input className="input" placeholder="Telegram link code from the bot (optional)" disabled aria-label="Telegram link code (the bot is off until its token is set)" />
              {st.a.links.actions.map((l) => (
                <span key={l.label} className={l.type === "transaction" ? "btn primary" : "btn"} aria-hidden="true">{l.label}</span>
              ))}
            </div>
          </>
        ) : st.k === "error" ? (
          <p className="status" data-k="error" style={{ margin: 16 }}>{st.text}</p>
        ) : (
          <div className="skel" style={{ height: 520 }} />
        )}
      </div>
      {actionUrl && <p className="note" style={{ wordBreak: "break-all" }}>Action URL: <code>{actionUrl}</code></p>}
    </div>
  );
}
