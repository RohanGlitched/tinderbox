// Canonical JSON (RFC 8785 subset: sorted keys, ES number serialisation, no whitespace) and a
// sha256 Merkle tree over one leaf per market. Hashing is injected so the browser can verify
// with WebCrypto and the worker with node:crypto, using the same code.

export function canonical(v: unknown): string {
  if (v === null || typeof v !== "object") {
    if (typeof v === "number" && !Number.isFinite(v)) return "null";
    return JSON.stringify(v);
  }
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  const o = v as Record<string, unknown>;
  return "{" + Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => JSON.stringify(k) + ":" + canonical(o[k])).join(",") + "}";
}

export type Hash = (data: Uint8Array) => Promise<Uint8Array>;

export const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const enc = new TextEncoder();

export async function merkleRoot(leaves: unknown[], hash: Hash): Promise<{ root: string; leaves: string[] }> {
  let level = await Promise.all(leaves.map((l) => hash(enc.encode(canonical(l)))));
  const leafHex = level.map(toHex);
  if (!level.length) return { root: toHex(await hash(new Uint8Array())), leaves: [] };
  while (level.length > 1) {
    const next: Uint8Array[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const a = level[i];
      const b = level[i + 1] ?? level[i];
      const cat = new Uint8Array(a.length + b.length);
      cat.set(a);
      cat.set(b, a.length);
      next.push(await hash(cat));
    }
    level = next;
  }
  return { root: toHex(level[0]), leaves: leafHex };
}

export const webHash: Hash = async (d) => new Uint8Array(await crypto.subtle.digest("SHA-256", d as BufferSource));
