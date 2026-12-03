// Data terms carried by every Tinderbox API response that holds Coingecko-derived numbers.
export const ATTRIBUTION = "Data provided by Coingecko (https://www.coingecko.com/en/api). On-chain data provided by GeckoTerminal (https://www.geckoterminal.com).";
export const DATA_TERMS = {
  source: "Coingecko API (derivatives, tickers with order-book depth, onchain pools, market data) and GeckoTerminal; exchange public APIs for perp books and index constituents; Jupiter for Solana quotes; Solana RPC for Jupiter Perps accounts.",
  redistribution: "Tinderbox serves its own ratings and the inputs needed to recompute them, with attribution, and does not mirror Coingecko endpoints. The per-venue open-interest and depth tables in /api/v1/market are inputs to a rating, not a market-data feed: do not resell or re-serve them as one. For raw Coingecko data use the Coingecko API under your own plan.",
  attribution: "Show \"Data provided by Coingecko\" with a link to https://www.coingecko.com/en/api wherever you display these figures.",
  caching: "Responses are CDN-cached for about a minute; there is no key and no per-address quota, please be kind.",
  quota: "Responses are cached at the edge; there is no per-key quota and no key. Be reasonable: cache on your side for at least the s-maxage.",
  rateLimit: "Soft limit, advisory: every response carries RateLimit-Policy 60;w=60 (please stay under 60 requests a minute). The routes that reach origin (position, spark, tick, watch/webhook GET) also keep a best-effort in-memory counter per server instance and per IP and answer 429 with Retry-After above 120 requests a minute. It is per instance, resets on a cold start and never sees edge-cached responses: it is not a global limit and not a guarantee.",
};
