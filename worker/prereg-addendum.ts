// Freeze pre-registration addendum 1 (model v1.2): hash docs/PREREGISTRATION-ADDENDUM-1.md (LF-normalised), write
// it in a devnet SPL Memo `tinderbox:prereg:v1.2:<sha256>`, store record/prereg-addendum.json. Refuses to run twice.
import { log, ROOT } from "./env";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { getStore } from "../src/lib/store";
import { memoOnly } from "./commit";

async function main() {
  const store = getStore();
  if (await store.getJSON("record/prereg-addendum.json")) throw new Error("already frozen; a change is a new addendum");
  const file = "docs/PREREGISTRATION-ADDENDUM-1.md";
  const text = readFileSync(path.join(ROOT, file), "utf8").replace(/\r\n/g, "\n");
  const sha256 = createHash("sha256").update(text).digest("hex");
  const memo = `tinderbox:prereg:v1.2:${sha256}`;
  const { signature, slot } = await memoOnly(memo);
  await store.putJSON("record/prereg-addendum.json", { version: "v1.2", sha256, file, frozenAt: Date.now(), memoSignature: signature, memo, cluster: "devnet", slot });
  log(`frozen ${sha256}\n  memo ${signature}\n  https://explorer.solana.com/tx/${signature}?cluster=devnet`);
}
main().catch((e) => { console.error(e.message); process.exit(1); });
