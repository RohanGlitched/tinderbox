// One storage interface for every stored JSON (board, markets, curves, record, ledger).
// Local files now (data/store); a GCS adapter with generation-checked writes replaces it on deploy
// (STORE=gcs) without touching callers.
import { promises as fs } from "node:fs";
import path from "node:path";

import type { Store } from "./types";
import { FallbackStore, GcsStore, fallbackState } from "./gcs";
export type { Store } from "./types";

class LocalStore implements Store {
  constructor(private root: string) {}
  private p(key: string) {
    const clean = key.replace(/\\/g, "/").replace(/\.\.+/g, ".");
    return path.join(this.root, clean);
  }
  async getJSON<T>(key: string): Promise<T | null> {
    try {
      const raw = await fs.readFile(this.p(key), "utf8");
      if (key.endsWith(".jsonl")) return raw.split("\n").filter(Boolean).map((l) => JSON.parse(l)) as T;
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }
  async putJSON(key: string, value: unknown) {
    const f = this.p(key);
    await fs.mkdir(path.dirname(f), { recursive: true });
    const tmp = f + ".tmp";
    await fs.writeFile(tmp, JSON.stringify(value, null, key.includes("history/") ? 0 : 1));
    await fs.rename(tmp, f);
  }
  async getText(key: string) {
    try {
      return await fs.readFile(this.p(key), "utf8");
    } catch {
      return null;
    }
  }
  async putText(key: string, value: string) {
    const f = this.p(key);
    await fs.mkdir(path.dirname(f), { recursive: true });
    await fs.writeFile(f, value);
  }
  async appendLine(key: string, value: unknown) {
    const f = this.p(key);
    await fs.mkdir(path.dirname(f), { recursive: true });
    await fs.appendFile(f, JSON.stringify(value) + "\n");
  }
  async list(prefix: string) {
    const dir = this.p(prefix);
    try {
      const out: string[] = [];
      const walk = async (d: string, rel: string) => {
        for (const e of await fs.readdir(d, { withFileTypes: true })) {
          if (e.isDirectory()) await walk(path.join(d, e.name), rel + e.name + "/");
          else out.push(prefix.replace(/\/?$/, "/") + rel + e.name);
        }
      };
      await walk(dir, "");
      return out.sort();
    } catch {
      return [];
    }
  }
}

let store: Store | null = null;
/**
 * Local files by default. `STORE=gcs` (the worker VM) or a Vercel deploy with GCS_BUCKET set uses
 * the bucket; on Vercel reads fall back to the seed files shipped with the build if GCS is down.
 */
export function getStore(): Store {
  if (!store) {
    const root = process.env.TINDERBOX_ROOT || process.cwd();
    const local = new LocalStore(path.join(root, "data", "store"));
    const bucket = process.env.GCS_BUCKET;
    const useGcs = process.env.STORE === "gcs" || (process.env.STORE !== "local" && Boolean(process.env.VERCEL) && Boolean(bucket));
    if (useGcs) {
      if (!bucket) throw new Error("STORE=gcs needs GCS_BUCKET");
      const gcs = new GcsStore(bucket, { cacheMs: process.env.VERCEL ? 20_000 : 0 });
      store = process.env.VERCEL ? new FallbackStore(gcs, local) : gcs;
    } else store = local;
  }
  return store;
}

/** True when the bucket failed within the last 10 minutes and reads were served from the committed files. */
export function usedFallbackRecently() {
  return Date.now() - fallbackState.usedAt < 10 * 60_000;
}

/** True when this process reads the local files in data/store (the sealed snapshot shipped in the repository), not the live bucket. */
export function isSealedSnapshot() {
  getStore();
  const useGcs = process.env.STORE === "gcs" || (process.env.STORE !== "local" && Boolean(process.env.VERCEL) && Boolean(process.env.GCS_BUCKET));
  return !useGcs;
}
