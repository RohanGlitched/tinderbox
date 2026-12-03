// Search index for the docs and the command palette. One row per heading.
export type DocEntry = { tab: string; anchor: string; title: string; text: string };

export const DOC_TABS = [
  { slug: "", label: "Reading a rating", blurb: "What the five classes mean and how to read a market" },
  { slug: "model", label: "The model", blurb: "Fuel, firebreak, spark and the cascade, with a worked example" },
  { slug: "data", label: "Data sources", blurb: "Every call behind every number, and how often it runs" },
  { slug: "api", label: "API", blurb: "Endpoints you can call without a key, with a try-it panel" },
  { slug: "audit", label: "Numbers audit", blurb: "How we re-checked the headline numbers against the exchanges, and what it changed" },
  { slug: "limits", label: "Limits and changelog", blurb: "What the model cannot see, and what changed when" },
] as const;

export const DOC_INDEX: DocEntry[] = [
  { tab: "", anchor: "classes", title: "The five classes", text: "low moderate high very high extreme ignition k thresholds 0.5 1.5 4 10" },
  { tab: "", anchor: "glossary", title: "Glossary", text: "fuel load firebreak spark ignition spread wind range bar squeeze cascade" },
  { tab: "", anchor: "greyed", title: "Greyed ratings", text: "stale input older than two hours missing Jupiter ladder" },
  { tab: "", anchor: "danger-today", title: "Danger today", text: "worst class markets with at least 5M leveraged open interest" },
  { tab: "", anchor: "cannot-rate", title: "Cannot rate and warnings", text: "sanity gate block warn flag unrated no open interest thin depth price mismatch unscanned stale" },
  { tab: "model", anchor: "fuel", title: "Fuel, L(x)", text: "leveraged open interest liquidation price entry window leverage mix maintenance margin hedged share" },
  { tab: "model", anchor: "firebreak", title: "Firebreak, F(x)", text: "cost to move 2% oracle venues Solana Jupiter ladder marginal price depth exponent" },
  { tab: "model", anchor: "spark", title: "Spark, ignition, spread", text: "Q ten percent k suggested OI cap cascade fixed point alpha resilience" },
  { tab: "model", anchor: "example", title: "Worked example", text: "aggregate OI leveraged OI Q CEX leg Solana leg" },
  { tab: "model", anchor: "scenarios", title: "Scenarios", text: "cautious central hot hedged share leverage mix entry window depth exponent" },
  { tab: "model", anchor: "prototype", title: "What the first prototype got wrong", text: "version 0.1 full cascade brink floor" },
  { tab: "data", anchor: "coingecko", title: "Coingecko calls", text: "derivatives underlyings exchanges tickers depth onchain pools market chart coins list" },
  { tab: "data", anchor: "jupiter", title: "Jupiter quote ladders", text: "swap quote USDC rung 100 1k 10k 25k 50k 100k 250k 1M slippage" },
  { tab: "data", anchor: "hyperliquid", title: "Hyperliquid", text: "metaAndAssetCtxs l2Book candleSnapshot maxLeverage" },
  { tab: "data", anchor: "solana", title: "Solana RPC", text: "getAccountInfo mint authority memo devnet commit" },
  { tab: "data", anchor: "mapping", title: "Mapping tokens to mints", text: "underlyings coin id fold 1000BONK kBONK native bridged" },
  { tab: "data", anchor: "calls", title: "Today's calls", text: "ledger calls per source" },
  { tab: "api", anchor: "board", title: "GET /api/v1/board", text: "board danger counts slats merkle root" },
  { tab: "api", anchor: "market", title: "GET /api/v1/market/{coin}", text: "market inputs venues ladder ablations OI cap calibration" },
  { tab: "api", anchor: "spark", title: "GET /api/v1/spark", text: "spark calculator spend cascade scenario solana_only" },
  { tab: "api", anchor: "jupcheck", title: "GET /api/jupcheck", text: "live Jupiter check rate limit" },
  { tab: "api", anchor: "record", title: "GET /api/v1/record", text: "committed roots signatures archive leaves" },
  { tab: "api", anchor: "watch", title: "GET /api/v1/watch", text: "subscriptions Fire Watch lookup wallet payer" },
  { tab: "api", anchor: "actions", title: "Solana Action /api/actions/watch", text: "blink Solana Action transaction memo USDC" },
  { tab: "audit", anchor: "verdict", title: "Audit verdict", text: "no number invented SOON depth Hyperliquid reference venues Gate KuCoin MEXC binance no spot model v1.2" },
  { tab: "audit", anchor: "depth", title: "Depth against exchange books", text: "Coingecko cost to move order book Bitget MEXC KuCoin Gate Bybit" },
  { tab: "audit", anchor: "depth-and-oi-per-market", title: "Depth and OI per market", text: "usable spot books listed binance spot oracle set only" },
  { tab: "audit", anchor: "open-interest", title: "Open interest against exchange APIs", text: "Bybit Bitget twice Coingecko Binance OKX convention" },
  { tab: "audit", anchor: "jupiter", title: "Jupiter fresh quotes", text: "route price gap Solana leg exhausted" },
  { tab: "audit", anchor: "what-the-audit-changed", title: "What the audit changed", text: "model v1.2 sanity gate STONK 2Z cannot rate call counter" },
  { tab: "limits", anchor: "limits", title: "Limits", text: "fuel modelled hedged share CEX depth oracle set arbitrage lag Hyperliquid open interest convention reserve math" },
  { tab: "limits", anchor: "changelog", title: "Changelog", text: "model v1 first live scan extreme override narrowed Jupiter no route" },
];

export const docHref = (e: Pick<DocEntry, "tab" | "anchor">) => `/docs${e.tab ? "/" + e.tab : ""}#${e.anchor}`;
