// Loads .env.local for worker scripts (Next.js loads it for the web app itself).
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(__dirname, "..");
process.env.TINDERBOX_ROOT ||= root;
for (const f of [".env.local", ".env"]) {
  try {
    for (const line of readFileSync(path.join(root, f), "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^"|"$/g, "");
    }
  } catch {
    /* optional */
  }
}

export const ROOT = root;
export const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
