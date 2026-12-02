// One storage interface for every stored JSON (board, markets, curves, record, ledger).
// Local files now (data/store); a GCS adapter with generation-checked writes replaces it on deploy
// (STORE=gcs) without touching callers.
import { promises as fs } from "node:fs";
import path from "node:path";

export interface Store {
  getJSON<T>(key: string): Promise<T | null>;
  putJSON(key: string, value: unknown): Promise<void>;
  list(prefix: string): Promise<string[]>;
  appendLine(key: string, value: unknown): Promise<void>;
}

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

class GcsStore implements Store {
  // Placeholder wired on deploy day (keyless WIF from Vercel, PLAYBOOK N12). Kept explicit so a
  // misconfigured deploy fails loudly instead of silently serving nothing.
  private fail(): never {
    throw new Error("STORE=gcs is not configured in this build yet; use STORE=local");
  }
  getJSON<T>(): Promise<T | null> { return this.fail(); }
  putJSON(): Promise<void> { return this.fail(); }
  list(): Promise<string[]> { return this.fail(); }
  appendLine(): Promise<void> { return this.fail(); }
}

let store: Store | null = null;
export function getStore(): Store {
  if (!store) {
    const root = process.env.TINDERBOX_ROOT || process.cwd();
    store = process.env.STORE === "gcs" ? new GcsStore() : new LocalStore(path.join(root, "data", "store"));
  }
  return store;
}
