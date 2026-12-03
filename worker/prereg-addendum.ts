// Freeze a pre-registration addendum: hash docs/PREREGISTRATION-ADDENDUM-<n>.md (LF-normalised), write it in a devnet SPL Memo
// `tinderbox:prereg:<version>:<sha256>`, store record/prereg-addendum[-n].json. Refuses to run twice.
// Usage: npx tsx worker/prereg-addendum.ts 1 v1.2   |   npx tsx worker/prereg-addendum.ts 2 v1.3
import { log, ROOT } from "./env";
import { cluster, explorerTx } from "../src/lib/solana-actions";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { getStore } from "../src/lib/store";
import { memoOnly } from "./commit";

async function main() {
  const store = getStore();
  const num = process.argv[2] || "1", version = process.argv[3] || "v1.2";
  const key = num === "1" ? "record/prereg-addendum.json" : `record/prereg-addendum-${num}.json`;
  if (await store.getJSON(key)) throw new Error("already frozen; a change is a new addendum");
  const file = `docs/PREREGISTRATION-ADDENDUM-${num}.md`;
  const text = readFileSync(path.join(ROOT, file), "utf8").replace(/\r\n/g, "\n");
  const sha256 = createHash("sha256").update(text).digest("hex");
  const memo = `tinderbox:prereg:${version}:${sha256}`;
  const { signature, slot } = await memoOnly(memo);
  await store.putJSON(key, { version, sha256, file, frozenAt: Date.now(), memoSignature: signature, memo, cluster: cluster(), slot });
  log(`frozen ${sha256}\n  memo ${signature}\n  ${explorerTx(signature)}`);
}
main().catch((e) => { console.error(e.message); process.exit(1); });
