// Freeze the pre-registration: hash docs/PREREGISTRATION.md (LF-normalised), write the hash in a devnet SPL
// Memo `tinderbox:prereg:v1:<sha256>`, and store record/prereg.json. Refuses to run twice.
// Usage: npx tsx worker/prereg.ts
import { log } from "./env";
import { cluster, explorerTx } from "../src/lib/solana-actions";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { getStore } from "../src/lib/store";
import { memoOnly } from "./commit";
import { ROOT } from "./env";
import type { Prereg } from "../src/lib/data";

async function main() {
  const store = getStore();
  if (await store.getJSON("record/prereg.json")) throw new Error("already frozen; a change is a new version, not an overwrite");
  const text = readFileSync(path.join(ROOT, "docs", "PREREGISTRATION.md"), "utf8").replace(/\r\n/g, "\n");
  const sha256 = createHash("sha256").update(text).digest("hex");
  const memo = `tinderbox:prereg:v1:${sha256}`;
  const { signature, slot } = await memoOnly(memo);
  const rec: Prereg = { version: "v1", sha256, file: "docs/PREREGISTRATION.md", frozenAt: Date.now(), memoSignature: signature, memo, cluster: cluster(), slot };
  await store.putJSON("record/prereg.json", rec);
  log(`frozen ${sha256}\n  memo ${signature}\n  ${explorerTx(signature)}`);
}
main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
