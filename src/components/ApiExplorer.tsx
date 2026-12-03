"use client";
import { useId, useState } from "react";

type Param = { name: string; in: "path" | "query"; label: string; kind: "market" | "text" | "number" | "select"; options?: string[]; def?: string; required?: boolean; help: string };
export type Endpoint = { id: string; path: string; title: string; desc: string; params: Param[]; notes?: string[]; live?: boolean };

export function buildUrl(e: Endpoint, v: Record<string, string>) {
  let p = e.path;
  const q = new URLSearchParams();
  for (const pr of e.params) {
    const val = (v[pr.name] ?? pr.def ?? "").trim();
    if (pr.in === "path") p = p.replace(`{${pr.name}}`, encodeURIComponent(val || pr.def || ""));
    else if (val) q.set(pr.name, val);
  }
  const qs = q.toString();
  return p + (qs ? `?${qs}` : "");
}

type Res = { state: "idle" | "busy" | "ok" | "error"; status?: number; ms?: number; body?: string; size?: number };

function TryPanel({ e, markets, vals, setVals, res, send, uid }: { e: Endpoint; markets: { coin: string; symbol: string }[]; vals: Record<string, string>; setVals: (v: Record<string, string>) => void; res: Res; send: () => void; uid: string }) {
  const url = buildUrl(e, vals);
  const curl = `curl "${typeof window !== "undefined" ? window.location.origin : ""}${url}"`;
  return (
    <div className="try">
      <div className="try-h"><span><b>TRY IT</b> · {e.title}</span><span className="try-s" data-k={res.state === "ok" ? "ok" : res.state === "error" ? "error" : undefined}>{res.state === "busy" ? "Sending…" : res.status ? `${res.status} · ${res.ms} ms` : ""}</span></div>
      <div className="try-b">
        {e.params.length === 0 && <p className="note">This endpoint takes no parameters.</p>}
        {e.params.map((p) => {
          const id = `${uid}-${e.id}-${p.name}`;
          const val = vals[p.name] ?? p.def ?? "";
          return (
            <label key={p.name} className="field" htmlFor={id}>
              {p.label}
              {p.kind === "market" || p.kind === "select" ? (
                <select id={id} className="input" value={val} onChange={(ev) => setVals({ ...vals, [p.name]: ev.target.value })}>
                  {p.kind === "market" ? markets.map((m) => <option key={m.coin} value={m.coin}>{m.symbol} ({m.coin})</option>) : p.options!.map((o) => <option key={o} value={o}>{o || "(none)"}</option>)}
                </select>
              ) : (
                <input id={id} className="input" inputMode={p.kind === "number" ? "numeric" : undefined} value={val} placeholder={p.help} onChange={(ev) => setVals({ ...vals, [p.name]: ev.target.value })} autoComplete="off" spellCheck={false} />
              )}
            </label>
          );
        })}
        <div className="try-url" aria-label="Request URL">GET {url}</div>
        <div className="row">
          <button type="button" className="btn primary" onClick={send} disabled={res.state === "busy"}>{res.state === "busy" ? "Sending…" : "Send request"}</button>
          <button type="button" className="btn" onClick={() => navigator.clipboard?.writeText(curl).catch(() => {})}>Copy curl</button>
        </div>
        {e.live && <p className="note">This one asks Jupiter for live quotes, so it is rate-limited and cached for 60 seconds.</p>}
        {res.state === "idle" && <p className="note">Responses come from the live endpoint on this site.</p>}
        {(res.state === "ok" || res.state === "error") && res.body != null && (
          <>
            <pre className="code out" tabIndex={0} aria-label="Response body">{res.body}</pre>
            {res.size != null && res.size > res.body.length && <p className="note">Showing the first {res.body.length.toLocaleString("en-US")} of {res.size.toLocaleString("en-US")} characters.</p>}
          </>
        )}
      </div>
    </div>
  );
}

export function ApiExplorer({ endpoints, markets, defaultCoin }: { endpoints: Endpoint[]; markets: { coin: string; symbol: string }[]; defaultCoin: string }) {
  const uid = useId();
  const [active, setActive] = useState(endpoints[0].id);
  const [vals, setVals] = useState<Record<string, Record<string, string>>>({});
  const [res, setRes] = useState<Record<string, Res>>({});
  const ep = endpoints.find((x) => x.id === active)!;
  const base = (e: Endpoint) => {
    const d: Record<string, string> = {};
    for (const p of e.params) if (p.kind === "market") d[p.name] = defaultCoin;
    return { ...d, ...(vals[e.id] ?? {}) };
  };
  const send = async (e: Endpoint) => {
    const url = buildUrl(e, base(e));
    setRes((r) => ({ ...r, [e.id]: { state: "busy" } }));
    const t0 = performance.now();
    try {
      const r = await fetch(url);
      const text = await r.text();
      let body = text;
      try { body = JSON.stringify(JSON.parse(text), null, 2); } catch { /* keep raw */ }
      const cut = body.length > 24000 ? body.slice(0, 24000) : body;
      setRes((x) => ({ ...x, [e.id]: { state: r.ok ? "ok" : "error", status: r.status, ms: Math.round(performance.now() - t0), body: cut, size: body.length } }));
    } catch (err) {
      setRes((x) => ({ ...x, [e.id]: { state: "error", status: 0, ms: Math.round(performance.now() - t0), body: (err as Error).message, size: 0 } }));
    }
  };
  const panel = (e: Endpoint) => (
    <TryPanel e={e} markets={markets} vals={base(e)} setVals={(v) => setVals((x) => ({ ...x, [e.id]: v }))} res={res[e.id] ?? { state: "idle" }} send={() => send(e)} uid={uid} />
  );
  return (
    <div className="apx">
      <div>
        {endpoints.map((e) => (
          <section key={e.id} id={e.id} className={`ep${e.id === active ? " on" : ""}`}>
            <div className="ep-h">
              <span className="verb">GET</span>
              <code>{e.path}</code>
              <button type="button" className="btn sm" aria-pressed={e.id === active} onClick={() => setActive(e.id)}>{e.id === active ? "Selected" : "Try it"}</button>
            </div>
            <div className="ep-b">
              <p>{e.desc}</p>
              {e.params.length > 0 && (
                <div className="tbl-wrap" style={{ borderRadius: 8 }}>
                  <table className="tbl">
                    <thead><tr><th>Parameter</th><th>In</th><th>Meaning</th></tr></thead>
                    <tbody>{e.params.map((p) => <tr key={p.name}><td><code>{p.name}</code>{p.required ? <span className="muted"> *</span> : null}</td><td>{p.in}</td><td>{p.help}</td></tr>)}</tbody>
                  </table>
                </div>
              )}
              {e.notes?.map((n) => <p key={n} className="note">{n}</p>)}
              <div className="apx-inline">{e.id === active && panel(e)}</div>
            </div>
          </section>
        ))}
      </div>
      <div className="apx-side">{panel(ep)}</div>
    </div>
  );
}
