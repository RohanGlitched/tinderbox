// Shared HTTP plumbing for every upstream source: a request gate (concurrency, spacing and a
// per-minute cap), backoff on 429/5xx, an on-disk response cache keyed on the exact request,
// and a call ledger. Server/worker only: it reads secrets from process.env and touches the disk.
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";

if (typeof window !== "undefined") throw new Error("sources/http is server-only");

export type GateOpts = { name: string; maxInFlight: number; minSpacingMs: number; perMinute: number };

export class Gate {
  private inFlight = 0;
  private lastStart = 0;
  private starts: number[] = [];
  private queue: (() => void)[] = [];
  constructor(readonly opts: GateOpts) {}

  async run<T>(fn: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await fn();
    } finally {
      this.inFlight--;
      this.pump();
    }
  }

  private acquire(): Promise<void> {
    return new Promise((resolve) => {
      this.queue.push(resolve);
      this.pump();
    });
  }

  private timer: NodeJS.Timeout | null = null;
  private pump() {
    if (this.timer || !this.queue.length || this.inFlight >= this.opts.maxInFlight) return;
    const now = Date.now();
    this.starts = this.starts.filter((t) => now - t < 60_000);
    const waitSpacing = this.lastStart + this.opts.minSpacingMs - now;
    const waitMinute = this.starts.length >= this.opts.perMinute ? this.starts[0] + 60_000 - now : 0;
    const wait = Math.max(waitSpacing, waitMinute, 0);
    if (wait > 0) {
      this.timer = setTimeout(() => {
        this.timer = null;
        this.pump();
      }, wait);
      return;
    }
    const next = this.queue.shift()!;
    this.inFlight++;
    this.lastStart = now;
    this.starts.push(now);
    next();
    this.pump();
  }
}

const ROOT = process.env.TINDERBOX_ROOT || process.cwd();
const CACHE_DIR = process.env.TINDERBOX_CACHE_DIR || path.join(ROOT, "data", "cache");
const LEDGER_DIR = path.join(ROOT, "data", "store", "ledger");
const memCache = new Map<string, { at: number; body: unknown }>();

function cacheKey(source: string, url: string, body?: string) {
  return createHash("sha256").update(`${source}\n${url}\n${body ?? ""}`).digest("hex").slice(0, 40);
}

async function readCache(key: string, ttlMs: number): Promise<unknown | undefined> {
  const m = memCache.get(key);
  if (m && Date.now() - m.at < ttlMs) return m.body;
  try {
    const raw = JSON.parse(await fs.readFile(path.join(CACHE_DIR, key + ".json"), "utf8"));
    if (Date.now() - raw.at < ttlMs) {
      memCache.set(key, raw);
      return raw.body;
    }
  } catch {
    /* miss */
  }
  return undefined;
}

async function writeCache(key: string, meta: Record<string, unknown>, body: unknown) {
  const rec = { at: Date.now(), ...meta, body };
  memCache.set(key, rec);
  try {
    await fs.mkdir(CACHE_DIR, { recursive: true });
    await fs.writeFile(path.join(CACHE_DIR, key + ".json"), JSON.stringify(rec));
  } catch {
    /* read-only filesystem (serverless): memory cache only */
  }
}

// Ledger: one line per network call (never cache hits), grouped by UTC day and source.
const ledgerBuf: { t: string; source: string; path: string; status: number }[] = [];
let ledgerTimer: NodeJS.Timeout | null = null;
export async function flushLedger() {
  if (!ledgerBuf.length) return;
  const rows = ledgerBuf.splice(0);
  try {
    await fs.mkdir(LEDGER_DIR, { recursive: true });
    const byDay = new Map<string, typeof rows>();
    for (const r of rows) {
      const d = r.t.slice(0, 10);
      byDay.set(d, [...(byDay.get(d) ?? []), r]);
    }
    for (const [day, rs] of byDay) {
      await fs.appendFile(path.join(LEDGER_DIR, `${day}.jsonl`), rs.map((r) => JSON.stringify(r)).join("\n") + "\n");
    }
  } catch {
    /* ignore on read-only fs */
  }
}
// Per-day, per-source count of network calls (every attempt, never cache hits). Primed from today's
// ledger file on first use so a restarted worker keeps counting where it left off.
const dayCounts = new Map<string, number>();
let primed = false;
async function primeCounts() {
  if (primed) return;
  primed = true;
  try {
    const day = new Date().toISOString().slice(0, 10);
    const raw = await fs.readFile(path.join(LEDGER_DIR, `${day}.jsonl`), "utf8");
    for (const l of raw.split('\n')) {
      const m = l.match(/"source":"([^"]+)"/);
      if (m) dayCounts.set(`${day}|${m[1]}`, (dayCounts.get(`${day}|${m[1]}`) ?? 0) + 1);
    }
  } catch {
    /* no ledger yet */
  }
}
/** Network calls made today (UTC) to a source, by this install's ledger. */
export function callsToday(source: string) {
  return dayCounts.get(`${new Date().toISOString().slice(0, 10)}|${source}`) ?? 0;
}
export class BudgetExceeded extends Error {
  constructor(readonly source: string, readonly cap: number) {
    super(`${source}: today's cap of ${cap} calls is used up`);
  }
}
function ledger(source: string, p: string, status: number) {
  const dk = `${new Date().toISOString().slice(0, 10)}|${source}`;
  dayCounts.set(dk, (dayCounts.get(dk) ?? 0) + 1);
  ledgerBuf.push({ t: new Date().toISOString(), source, path: p, status });
  if (!ledgerTimer) ledgerTimer = setTimeout(() => { ledgerTimer = null; void flushLedger(); }, 2000);
}

export class HttpError extends Error {
  constructor(readonly status: number, readonly url: string, msg: string) {
    super(msg);
  }
}

export type FetchOpts = {
  source: string;
  gate: Gate;
  url: string;
  /** path written to the ledger (no secrets, no host) */
  logPath: string;
  headers?: Record<string, string>;
  method?: "GET" | "POST";
  body?: string;
  ttlMs: number;
  retries?: number;
  timeoutMs?: number;
  /** refuse to call when this many calls to `source` were already made today (UTC) */
  dailyCap?: number;
};

export async function fetchJSON<T>(o: FetchOpts): Promise<{ data: T; fetchedAt: number; cached: boolean }> {
  const key = cacheKey(o.source, o.url, o.body);
  if (o.ttlMs > 0) {
    const hit = await readCache(key, o.ttlMs);
    if (hit !== undefined) {
      const rec = memCache.get(key)!;
      return { data: hit as T, fetchedAt: rec.at, cached: true };
    }
  }
  const retries = o.retries ?? 4;
  let lastErr: unknown;
  await primeCounts();
  for (let i = 0; i <= retries; i++) {
    if (o.dailyCap && callsToday(o.source) >= o.dailyCap) throw new BudgetExceeded(o.source, o.dailyCap);
    try {
      const res = await o.gate.run(async () => {
        const ctl = new AbortController();
        const t = setTimeout(() => ctl.abort(), o.timeoutMs ?? 45_000);
        try {
          return await fetch(o.url, {
            method: o.method ?? "GET",
            headers: { accept: "application/json", "user-agent": "tinderbox/0.1", ...(o.body ? { "content-type": "application/json" } : {}), ...o.headers },
            body: o.body,
            signal: ctl.signal,
          });
        } finally {
          clearTimeout(t);
        }
      });
      ledger(o.source, o.logPath, res.status);
      if (res.status === 429 || res.status >= 500) {
        const ra = Number(res.headers.get("retry-after"));
        const wait = Number.isFinite(ra) && ra > 0 ? ra * 1000 : 4000 * 2 ** i;
        lastErr = new HttpError(res.status, o.logPath, `${o.source} ${res.status}`);
        await new Promise((r) => setTimeout(r, Math.min(wait, 60_000)));
        continue;
      }
      if (!res.ok) throw new HttpError(res.status, o.logPath, `${o.source} ${res.status} ${o.logPath}`);
      const data = (await res.json()) as T;
      if (o.ttlMs > 0) await writeCache(key, { source: o.source, path: o.logPath }, data);
      return { data, fetchedAt: Date.now(), cached: false };
    } catch (e) {
      if (e instanceof BudgetExceeded || (e instanceof HttpError && e.status < 500 && e.status !== 429)) throw e;
      lastErr = e;
      await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}
