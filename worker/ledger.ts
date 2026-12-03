// The call ledger, per UTC day, across every host that makes calls (the worker VM and any laptop run):
// each host keeps its own local file and uploads it as ledger/<day>.<host>.jsonl, and readers add up all
// the files of a day. (One shared file would be overwritten by whichever host synced last.)
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { ROOT } from "./env";
import { flushLedger } from "../src/lib/sources/http";
import { getStore } from "../src/lib/store";

export const hostLabel = () => (process.env.TB_HOST || os.hostname() || "host").replace(/[^A-Za-z0-9-]/g, "");

/** Upload this host's ledger for today (and yesterday, around midnight). A no-op on local-file stores. */
export async function syncLedger() {
  if (process.env.STORE !== "gcs") return;
  await flushLedger();
  const store = getStore();
  for (const d of [new Date(), new Date(Date.now() - 86_400_000)]) {
    const day = d.toISOString().slice(0, 10);
    try {
      const text = await fs.readFile(path.join(ROOT, "data", "store", "ledger", `${day}.jsonl`), "utf8");
      await store.putText(`ledger/${day}.${hostLabel()}.jsonl`, text);
    } catch {
      /* nothing for that day */
    }
  }
}

/** Calls per source for one UTC day, summed over all hosts. */
export async function callsOn(day: string) {
  const store = getStore();
  const keys = (await store.list("ledger")).filter((k) => k.startsWith(`ledger/${day}`) && k.endsWith(".jsonl"));
  const out: Record<string, number> = {};
  for (const k of keys) for (const r of (await store.getJSON<{ source: string }[]>(k)) ?? []) out[r.source] = (out[r.source] ?? 0) + 1;
  return out;
}
