// One /key call: the account's monthly Coingecko usage (shared by every entry on the key).
import "../worker/env";
import { cgApi } from "../src/lib/sources/cg";
import { flushLedger } from "../src/lib/sources/http";

async function main() {
  const r = (await cgApi.key()) as Record<string, unknown>;
  const k = ((r.data as Record<string, unknown>) ?? r) as Record<string, unknown>;
const keep = ["plan", "rate_limit_request_per_minute", "monthly_call_credit", "current_total_monthly_calls", "current_remaining_monthly_calls"];
  const pick = Object.fromEntries(Object.entries(k).filter(([n]) => keep.includes(n)));
  console.log(JSON.stringify(Object.keys(pick).length ? pick : k));
  await flushLedger();
}
main();
