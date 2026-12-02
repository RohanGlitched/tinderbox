# Tinderbox — research notes (Dec 2)

**Concept** (research name "Deliverable Depth"): compare each perp market's open interest with the dollars of spot that can actually be bought or sold on Solana within 2% / 5% → the **spark**: how little spot buying triggers how much short liquidation (or how little selling triggers longs). Method: CFTC spot-month position limits = 25% of deliverable supply (cftc.gov/LawRegulation/FederalRegister/finalrules/2020-25332.html), applied to perps vs deliverable Solana spot depth. No standard metric exists (closest: an OI/mcap blog heuristic, hackernoon.com/that-300percent-funding-apr-is-not-free-money-screening-for-squeeze-traps-on-binance-perpetuals).

**Case studies.** Mango Markets 2022 (~$116M; thin MNGO spot let the attacker move the oracle; cointelegraph.com/news/how-low-liquidity-led-to-mango-markets-losing-over-116-million). JELLYJELLY Mar 2025: a trader shorted on Hyperliquid then pumped Solana spot; HLP ~−$13.5M unrealized; market delisted (theblock.co/post/348314). Historical figures must be cited from postmortems (Coingecko has no OI history → the metric is live-only).

**Customers.** Perp venues deciding listings/limits (Drift, Jupiter Perps, Hyperliquid HIP-3 permissionless deployers — keyless `/derivatives` already shows HIP-3 markets such as XYZ:SP500), perp vault depositors (HLP/JLP-style), traders. $1–3k/mo B2B, $29/mo trader tier. Risk vendors (Gauntlet, Chaos Labs) serve big protocols; nothing self-serve.

**Data.** `/derivatives` (OI, funding, volume per contract; full list on paid plan), derivatives exchanges + their tickers, **derivatives underlyings** (Analyst: per-asset OI/funding across venues), `/coins/{id}/tickers?depth=true` (CEX ±2% depth — oracle venues), Solana on-chain pools for the token (reserves, top pools), pool trades/OHLCV for realised impact, OnchainPoolStats WebSocket for live. Drift OI is also readable from its program accounts on Solana. Jupiter quotes (lite-api, ~1 rps free) measure the real spot cost to move price X% → check pool-math estimates and publish the error.

**Solana use ideas.** Spot depth from Solana pools; Drift program reads; Blink alert/subscription; daily danger ratings hash-committed on Solana before outcomes, then verified (did flagged markets see squeezes / liquidation spikes?).

**Feasibility.** Live-only metric; the easiest of the four. Day-1 checks: does Coingecko derivatives cover Hyperliquid long-tail perps (memecoins) with OI; mapping perp symbols → Solana mints; Jupiter quote rate limits.

**Rivals.** ~4 Long Tail "funding monitor" repos (example-idea clones); CoinGlass (OI/funding dashboards, no spot-depth comparison).
