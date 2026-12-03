// Per-field provenance: where each board / market-file field comes from. Written from the code that fills it
// (src/lib/build.ts StoredInputs, worker/pipeline.ts, worker/micro.ts, worker/jupperps.ts, worker/ladders.ts, src/lib/sources/*).
// If a pipeline job changes its source, change the row here and in the test.
export type Origin = "coingecko" | "exchange-public-api" | "solana-rpc" | "jupiter" | "hyperliquid" | "tinderbox";
export type FieldRow = { field: string; origin: Origin; source: string; refreshMin?: number; note?: string };

const CG = "coingecko";
const EX = "exchange-public-api";
export const PROVENANCE_FIELDS: FieldRow[] = [
  // ---- Coingecko ----
  { field: "underlying.oi", origin: CG, source: "GET /derivatives/underlyings", refreshMin: 5, note: "aggregate open interest across every venue Coingecko tracks (context; the rating uses the traced OI of readable venues)" },
  { field: "underlying.oiCh1h / oiCh24h / funding / volume / price", origin: CG, source: "GET /derivatives/underlyings", refreshMin: 5 },
  { field: "underlying.parts[]", origin: CG, source: "GET /derivatives/underlyings", refreshMin: 5, note: "folded underlyings (1000BONK into BONK) with their multiplier" },
  { field: "venues[].oi / funding / symbols", origin: CG, source: "GET /derivatives/exchanges/{id}?include_tickers=all", refreshMin: 15 },
  { field: "venues[].px / idx", origin: CG, source: "GET /derivatives/exchanges/{id}?include_tickers=all", refreshMin: 15, note: "the venue's last and index price; not set for folded underlyings quoted per 1000" },
  { field: "depth.venues[] (up, down, volumeUsd, spreadPct, pair, trust)", origin: CG, source: "GET /coins/{id}/tickers?depth=true (cost_to_move_up_usd / cost_to_move_down_usd at +-2%); trust from GET /exchanges", refreshMin: 120 },
  { field: "inputs.cex (up, down)", origin: CG, source: "GET /coins/{id}/tickers?depth=true", refreshMin: 120, note: "deduplicated, trust-weighted sum of the +-2% books; the dedup and weights are Tinderbox's" },
  { field: "pools[]", origin: CG, source: "GET /onchain/networks/solana/tokens/{mint}/pools (GeckoTerminal data)", refreshMin: 120 },
  { field: "inputs.dexLegs / indexPath legs of kind dex", origin: CG, source: "GET /onchain/networks/{network}/tokens/{address}/pools", refreshMin: 120, note: "off-Solana DEX pools that are index constituents, priced as constant product by Tinderbox" },
  { field: "float.marketCap / fdv / circulating / volume24h", origin: CG, source: "GET /coins/{id}?market_data=true", refreshMin: 120 },
  { field: "inputs.entry (14-day hourly price and volume)", origin: CG, source: "GET /coins/{id}/market_chart?days=14", refreshMin: 120 },
  { field: "name, image, symbol, mint (identity)", origin: CG, source: "GET /coins/list?include_platform=true and GET /coins/{id}", refreshMin: 1440 },
  // ---- exchange public APIs ----
  { field: "perp.venues[] / inputs.perp (perp order books, +-2% and the curve)", origin: EX, source: "Gate futures order_book, Bitget mix merge-depth, Binance fapi depth, Bybit v5 orderbook (public, keyless)", refreshMin: 120, note: "Binance and Bybit are read from a job in a region those exchanges serve (the Mumbai job) and merged in; Gate and Bitget are read directly" },
  { field: "ls (long/short: topPositionsLong, accountsLong)", origin: EX, source: "Binance futures data topLongShortPositionRatio and globalLongShortAccountRatio; Gate contract_stats; Bybit v5 account-ratio", refreshMin: 120 },
  { field: "index[] / indexPath[] constituents and weights", origin: EX, source: "Binance fapi /constituents; Bybit v5 index-price-components", refreshMin: 360 },
  { field: "venues[].maxLev (where maxLevSource is an exchange)", origin: EX, source: "Gate futures contracts, KuCoin Futures contracts, MEXC contract detail, Bitget mix contracts; Binance and Bybit contract specs through the Mumbai job", refreshMin: 360, note: "null means assumed 20x (e.g. Aster)" },
  { field: "depth.venues[].own, cgUp, cgDown, checked (the exchange's own spot book)", origin: EX, source: "Gate spot order_book, KuCoin level2_100, Bitget spot orderbook, MEXC depth, OKX books, Coinbase Exchange book level 3 (public, keyless; Binance and Bybit refuse the worker)", refreshMin: 120, note: "where read, replaces Coingecko's +-2% figure for that exchange (v1.6)" },
  { field: "forward test: measured liquidations (long_liq_usd, short_liq_usd)", origin: EX, source: "Gate futures contract_stats (hourly), read by worker/forward.ts", refreshMin: 30 },
  // ---- Hyperliquid ----
  { field: "hl.* (coin, maxLev, oiApiUsd, markPx, oraclePx, funding)", origin: "hyperliquid", source: "POST api.hyperliquid.xyz/info metaAndAssetCtxs", refreshMin: 15 },
  { field: "inputs.book / slat.book (Hyperliquid perp book)", origin: "hyperliquid", source: "POST api.hyperliquid.xyz/info l2Book", refreshMin: 120 },
  { field: "/api/v1/position for a 0x address", origin: "hyperliquid", source: "POST api.hyperliquid.xyz/info clearinghouseState (read-only, per request)" },
  { field: "/api/v1/tick prices (second source)", origin: "hyperliquid", source: "POST api.hyperliquid.xyz/info allMids", refreshMin: 0.25 },
  // ---- Jupiter ----
  { field: "ladder.buy / ladder.sell, inputs.dex (Solana DEX curve)", origin: "jupiter", source: "Jupiter swap quote API (api.jup.ag/swap/v1/quote): $100 to $1M rungs, both directions", refreshMin: 120 },
  { field: "calibration (model vs Jupiter impact)", origin: "jupiter", source: "the same Jupiter quotes compared with the model's constant-product prediction (error is computed by Tinderbox)", refreshMin: 120 },
  { field: "/api/v1/tick prices (first source)", origin: "jupiter", source: "Jupiter price API v3", refreshMin: 0.33 },
  // ---- Solana RPC ----
  { field: "jupiterPerps (longOi, shortOi)", origin: "solana-rpc", source: "Jupiter Perpetuals program accounts on Solana mainnet (getAccountInfo / getProgramAccounts, read-only)", refreshMin: 120 },
  { field: "mintInfo (decimals, mintAuthority, freezeAuthority, supply, program)", origin: "solana-rpc", source: "Solana mainnet getAccountInfo (jsonParsed) on the mint", refreshMin: 360 },
  { field: "/api/v1/position for a base58 wallet", origin: "solana-rpc", source: "Solana mainnet getProgramAccounts on the Jupiter Perpetuals program plus the pool's custody accounts (read-only, per request)" },
  { field: "record/commits (the daily board root)", origin: "solana-rpc", source: "Solana DEVNET memo transaction written by Tinderbox's worker; verifiable against the published root" },
  // ---- Tinderbox-computed ----
  { field: "slat.worst / up / down (k, spark, q, moveQ, class, path, kSpot, kPerp, kIndex)", origin: "tinderbox", source: "model v1.6 (src/lib/model) on the stored inputs" },
  { field: "slat.sentence, slat.range, slat.liquid, slat.coverage, slat.flags, slat.cannotRate", origin: "tinderbox", source: "model and gate (src/lib/build.ts, src/lib/gate.ts)" },
  { field: "slat.v16 (hero, classStability, capView, solanaFuel, footnotes), board.baselineCheck, board.liqCheck", origin: "tinderbox", source: "src/lib/v16.ts on the rated market; liqCheck from scripts/liq-check.ts over Gate's public hourly liquidations (record/liq-check.json)" },
  { field: "oiCap (cap, band, perVenue)", origin: "tinderbox", source: "model: OI x target k / k", note: "perVenue is a share of traced OI, not a tier" },
  { field: "inputs.oi, inputs.venues (OI convention adjustments)", origin: "tinderbox", source: "src/lib/oi.ts convention table applied to venue OI read from Coingecko / Hyperliquid" },
  { field: "reference (price, lo, hi, n, parts[])", origin: "tinderbox", source: "median across the venues' last, index and mark prices, Hyperliquid mark and Coingecko's price (src/lib/refprice.ts)" },
  { field: "inputs.price", origin: "tinderbox", source: "the reference price above, stored with the inputs; the model runs on it" },
  { field: "sensitivity[], ablations[], fuelBands, hygiene, float.hedgeCap, float.oiToMcap", origin: "tinderbox", source: "model re-runs and ratios on the inputs above" },
  { field: "board merkle root and leaves", origin: "tinderbox", source: "src/lib/model/merkle.ts over the ratings" },
  { field: "/api/v1/spark, /api/v1/forward base rates", origin: "tinderbox", source: "the model on stored inputs; forward base rates from the logged board and Gate's measured liquidations" },
];

export const PROVENANCE_SOURCES: Record<Origin, { label: string; endpoints: string[]; attribution?: string }> = {
  coingecko: { label: "Coingecko API (Pro)", endpoints: ["/derivatives/underlyings", "/derivatives/exchanges/{id}?include_tickers=all", "/coins/{id}/tickers?depth=true", "/coins/{id}?market_data=true", "/coins/{id}/market_chart", "/coins/list", "/exchanges", "/onchain/networks/{network}/tokens/{address}/pools"], attribution: "Data provided by Coingecko (https://www.coingecko.com/en/api); on-chain pool data by GeckoTerminal" },
  "exchange-public-api": { label: "Exchange public APIs (no key)", endpoints: ["Binance fapi", "Bybit v5", "Gate futures v4", "Bitget mix v2", "KuCoin Futures", "MEXC contract"] },
  hyperliquid: { label: "Hyperliquid public info API", endpoints: ["POST https://api.hyperliquid.xyz/info (metaAndAssetCtxs, l2Book, allMids, clearinghouseState)"] },
  jupiter: { label: "Jupiter", endpoints: ["https://api.jup.ag/swap/v1/quote", "https://api.jup.ag/price/v3"] },
  "solana-rpc": { label: "Solana RPC", endpoints: ["mainnet-beta (reads only)", "devnet (memo transactions that commit the board root)"] },
  tinderbox: { label: "Computed by Tinderbox", endpoints: ["model v1.5 on the stored inputs"] },
};
