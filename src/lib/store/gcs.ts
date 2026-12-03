// Google Cloud Storage behind the Store interface, with no keys anywhere:
//  - on the worker VM: the metadata server's token for the VM's service account;
//  - on Vercel: the function's OIDC token exchanged at Google's STS (workload identity
//    federation, GCS_WIF_AUDIENCE);
//  - on a laptop: the gcloud user login (`gcloud auth print-access-token`).
// Writes can demand a generation (ifGenerationMatch) so two writers never overwrite each other;
// appendLine is a read-modify-write retried on a generation conflict.
import { execSync } from "node:child_process";
import type { Store } from "./types";

let token: { value: string; exp: number } | null = null;

async function vercelOidcToken(): Promise<string | null> {
  try {
    const mod = (await import("@vercel/oidc").catch(() => null)) as { getVercelOidcToken?: () => Promise<string> } | null;
    if (mod?.getVercelOidcToken) return await mod.getVercelOidcToken();
  } catch {
    /* fall through */
  }
  return process.env.VERCEL_OIDC_TOKEN || null;
}

async function accessToken(): Promise<string> {
  if (token && token.exp - 120 > Date.now() / 1000) return token.value;
  if (!process.env.VERCEL) {
    try {
      const r = await fetch("http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token", { headers: { "Metadata-Flavor": "Google" }, signal: AbortSignal.timeout(800) });
      if (r.ok) {
        const j = (await r.json()) as { access_token: string; expires_in: number };
        token = { value: j.access_token, exp: Date.now() / 1000 + j.expires_in };
        return token.value;
      }
    } catch {
      /* not on a GCP VM */
    }
  }
  const aud = process.env.GCS_WIF_AUDIENCE;
  const oidc = aud ? await vercelOidcToken() : null;
  if (aud && oidc) {
    const r = await fetch("https://sts.googleapis.com/v1/token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        grantType: "urn:ietf:params:oauth:grant-type:token-exchange",
        audience: aud,
        scope: "https://www.googleapis.com/auth/devstorage.read_write",
        requestedTokenType: "urn:ietf:params:oauth:token-type:access_token",
        subjectTokenType: "urn:ietf:params:oauth:token-type:jwt",
        subjectToken: oidc,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) throw new Error(`GCS federation: HTTP ${r.status}`);
    const j = (await r.json()) as { access_token: string; expires_in: number };
    token = { value: j.access_token, exp: Date.now() / 1000 + j.expires_in };
    return token.value;
  }
  for (const cmd of ["gcloud auth print-access-token", "gcloud auth application-default print-access-token"]) {
    try {
      const t = execSync(cmd, { stdio: ["ignore", "pipe", "ignore"], timeout: 30_000 }).toString().trim();
      if (t.length > 20) {
        token = { value: t, exp: Date.now() / 1000 + 40 * 60 };
        return t;
      }
    } catch {
      /* next */
    }
  }
  throw new Error("No Google Cloud credentials (metadata server, workload identity and gcloud all unavailable).");
}

export class PreconditionFailed extends Error {
  constructor(name: string) {
    super(`GCS write ${name}: the object changed since it was read`);
  }
}

export class GcsStore implements Store {
  private base: string;
  private upload: string;
  private cache = new Map<string, { at: number; text: string | null }>();
  private queue = new Map<string, Promise<void>>();
  constructor(private bucket: string, private opts: { cacheMs?: number } = {}) {
    this.base = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}/o`;
    this.upload = `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(bucket)}/o`;
  }
  private name(key: string) {
    return key.replace(/\\/g, "/").replace(/\.\.+/g, ".").replace(/^\/+/, "");
  }
  private async auth() {
    return { authorization: `Bearer ${await accessToken()}` };
  }

  // No `cache: "no-store"` on reads: in Next it would turn every page that reads the store into a
  // per-request render. Plain fetch is not cached either, so ISR pages re-read on revalidation.
  private async readWithGen(key: string): Promise<{ text: string; gen: string } | null> {
    const n = this.name(key);
    const ttl = this.opts.cacheMs ?? 0;
    const c = this.cache.get(n);
    if (ttl && c && Date.now() - c.at < ttl) return c.text === null ? null : { text: c.text, gen: "0" };
    const r = await fetch(`${this.base}/${encodeURIComponent(n)}?alt=media`, { headers: await this.auth(), signal: AbortSignal.timeout(15_000) });
    if (r.status === 404) {
      if (ttl) this.cache.set(n, { at: Date.now(), text: null });
      return null;
    }
    if (!r.ok) throw new Error(`GCS read ${n}: HTTP ${r.status}`);
    const text = await r.text();
    if (ttl) this.cache.set(n, { at: Date.now(), text });
    return { text, gen: r.headers.get("x-goog-generation") ?? "0" };
  }

  async getText(key: string) {
    return (await this.readWithGen(key))?.text ?? null;
  }
  async getJSON<T>(key: string): Promise<T | null> {
    const t = await this.getText(key);
    if (t === null) return null;
    try {
      if (key.endsWith(".jsonl")) return t.split("\n").filter(Boolean).map((l) => JSON.parse(l)) as T;
      return JSON.parse(t) as T;
    } catch {
      return null;
    }
  }

  private async write(key: string, value: string, ifGen?: string) {
    const n = this.name(key);
    const q = new URLSearchParams({ uploadType: "media", name: n });
    if (ifGen !== undefined) q.set("ifGenerationMatch", ifGen);
    const type = key.endsWith(".json") ? "application/json" : key.endsWith(".jsonl") ? "application/x-ndjson" : "text/plain; charset=utf-8";
    const r = await fetch(`${this.upload}?${q}`, { method: "POST", headers: { ...(await this.auth()), "content-type": type, "cache-control": "no-store" }, body: value, signal: AbortSignal.timeout(30_000) });
    if (r.status === 412) throw new PreconditionFailed(n);
    if (!r.ok) throw new Error(`GCS write ${n}: HTTP ${r.status}`);
    this.cache.delete(n);
  }
  async putText(key: string, value: string) {
    await this.write(key, value);
  }
  async putJSON(key: string, value: unknown) {
    await this.write(key, key.includes("history/") ? JSON.stringify(value) : JSON.stringify(value, null, 1));
  }

  /** Append one line (read, append, write with the read generation; retried on conflict). */
  appendLine(key: string, value: unknown) {
    const n = this.name(key);
    const prev = this.queue.get(n) ?? Promise.resolve();
    const line = JSON.stringify(value).replace(/\n/g, " ");
    const next = prev.then(async () => {
      for (let i = 0; i < 6; i++) {
        this.cache.delete(n);
        const cur = await this.readWithGen(key);
        try {
          await this.write(key, (cur?.text ?? "") + line + "\n", cur?.gen ?? "0");
          return;
        } catch (e) {
          if (!(e instanceof PreconditionFailed)) throw e;
          await new Promise((r) => setTimeout(r, 100 * 2 ** i + Math.random() * 100));
        }
      }
      throw new Error("GCS append " + n + ": too many conflicts");
    });
    this.queue.set(n, next.catch(() => {}));
    return next;
  }

  async list(prefix: string) {
    const p = this.name(prefix).replace(/\/?$/, "/");
    const out: string[] = [];
    let pageToken: string | undefined;
    do {
      const q = new URLSearchParams({ prefix: p, maxResults: "1000", fields: "items(name),nextPageToken" });
      if (pageToken) q.set("pageToken", pageToken);
      const r = await fetch(`${this.base}?${q}`, { headers: await this.auth(), signal: AbortSignal.timeout(15_000) });
      if (!r.ok) throw new Error(`GCS list ${p}: HTTP ${r.status}`);
      const j = (await r.json()) as { items?: { name: string }[]; nextPageToken?: string };
      out.push(...(j.items ?? []).map((i) => i.name));
      pageToken = j.nextPageToken;
    } while (pageToken);
    return out.sort();
  }
}

/** Reads from GCS and falls back to the committed seed files when GCS can't answer. Writes go to GCS. */
/** Set when a read had to fall back to the committed files because the bucket threw: the site then says so (SnapshotBanner). Per server instance. */
export const fallbackState = { usedAt: 0 };

export class FallbackStore implements Store {
  constructor(private primary: GcsStore, private local: Store) {}
  private warned = false;
  private async tryRead<T>(fn: (s: Store) => Promise<T | null>): Promise<T | null> {
    try {
      const v = await fn(this.primary);
      if (v !== null) return v;
    } catch (e) {
      fallbackState.usedAt = Date.now();
      if (!this.warned) {
        this.warned = true;
        console.warn("[store] GCS unavailable, reading committed files:", (e as Error).message);
      }
    }
    return fn(this.local);
  }
  getJSON<T>(key: string) {
    return this.tryRead((s) => s.getJSON<T>(key));
  }
  getText(key: string) {
    return this.tryRead((s) => s.getText(key));
  }
  putJSON(key: string, value: unknown) {
    return this.primary.putJSON(key, value);
  }
  putText(key: string, value: string) {
    return this.primary.putText(key, value);
  }
  appendLine(key: string, value: unknown) {
    return this.primary.appendLine(key, value);
  }
  async list(prefix: string) {
    try {
      const l = await this.primary.list(prefix);
      if (l.length) return l;
    } catch {
      /* fall back */
    }
    return this.local.list(prefix);
  }
}
