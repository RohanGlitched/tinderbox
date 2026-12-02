// One-off probes for uncertain endpoint behaviour (kept for reproducibility of decisions in PROGRESS.md).
import "./env";
import { cgApi } from "../src/lib/sources/cg";
import { jupQuote, USDC_MINT } from "../src/lib/sources/jup";
import { flushLedger } from "../src/lib/sources/http";

async function main() {
  const t = await cgApi.depthTickers("dogwifcoin", ["binance", "okex", "bybit_spot", "kraken", "kucoin", "gate", "mxc", "hyperliquid-spot"]);
  const ids = [...new Set(t.data.tickers.map((x) => x.market.identifier))];
  console.log("depth tickers", t.data.tickers.length, ids.join(","));
  const q = await jupQuote(USDC_MINT, "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", 100e6, 0);
  console.log("jup", q.data.outAmount, q.data.routePlan.map((r) => r.swapInfo.label).join(">"));
  const k = await cgApi.key();
  console.log("key", JSON.stringify(k.data));
  await flushLedger();
}
main().catch((e) => { console.error(e); process.exit(1); });
