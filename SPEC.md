# Tinderbox — product + design spec (Dec 2 2026)

Track: **Trading & Financial Markets**, Long Tail (Coingecko API x Superteam, Solana). Deadline **Dec 15 23:59 UTC = Dec 16 05:29 IST**; we aim to submit **Dec 15 18:00 IST** (11.5 h margin). Results Dec 22.
Lens to win: *"are the numbers right, and is the risk handled?"*

**One line.** Tinderbox is a fire-danger rating service for perpetual futures on Solana tokens. It weighs each market's **fuel** (open interest that can be force-closed) against its **firebreak** (spot that can actually be bought or sold on Solana and on the oracle's venues) and publishes the **spark**: the dollars of spot buying or selling that would trigger a given amount of liquidations.

**Named buyer.** The risk lead at a perp venue or a Hyperliquid HIP-3 deployer, deciding whether to list a Solana token and what OI cap to set. Second: an HLP/JLP-style vault depositor checking what the vault is exposed to. Third: a trader who wants to know which markets can be squeezed by one wallet.

Everything below comes from spikes run on Dec 2, 08:13–09:30 UTC. Raw outputs are in `tinderbox/spikes/raw/`, scripts in `tinderbox/spikes/`. Any number marked *(prototype)* is from `spikes/model_proto2.py` on that one snapshot. It is not a published rating.

---

## 0. Decisions in one table

| Question | Decision | Why (evidence) |
|---|---|---|
| Universe | Perps whose underlying has a **Solana-native** mint, OI ≥ $1M aggregated, a Solana pool ≥ $50k reserve | 56 of the top-250 `/derivatives/underlyings` have a Solana mint (spike); we filter out bridged assets (LINK, AAVE, PAXG…) whose spot is not on Solana |
| Fuel source | `/derivatives/underlyings` (aggregate OI per coin) + `/derivatives/exchanges/{id}?include_tickers=all` (per venue) | Underlyings gives WIF $44.7M across all venues vs $1–2M on Hyperliquid alone; one batched call covers the universe |
| Firebreak source | Jupiter quote ladders (Solana, measured) + `/coins/{id}/tickers?depth=true` ±2% depth on **Hyperliquid-oracle venues only** + Hyperliquid `l2Book` (perp's own book) | HL oracle = weighted median of Binance 3, OKX 2, Bybit 2, Kraken/KuCoin/Gate/MEXC/HL 1 (HL docs). The raw ±2% sum is inflated by low-trust venues (btcc alone = $3.0M of WIF's $6.5M) |
| Headline metric | **Spark@Q**: $ of spot needed to trigger Q $ of liquidations (Q = 10% of leveraged OI); **ignition k = Q ÷ Spark** | Matches the job ("how little spot ignites how much leverage"). A full-cascade fixed point blew up to "burn all OI" in v0.1 (see §2.6), so it is shown as a secondary *spread* estimate only |
| Rating | 5 NFDRS adjective classes on k: Low < 0.5 ≤ Moderate < 1.5 ≤ High < 4 ≤ Very High < 10 ≤ Extreme | Gives a real spread today (prototype: Low → Very High), POPCAT/FARTCOIN/PYTH up-side Very High |
| Two firebreaks | **Spot spark** (oracle + Solana) and **book spark** (Hyperliquid l2Book) | Case files: JELLYJELLY was spot-driven (+360% aggregate spot in 1 h); POPCAT and FARTCOIN were book-driven (HL perp printed $0.2208 / $0.2562 while aggregate spot peaked $0.1840 / $0.2216) |
| Solana use | (1) Solana spot depth as the measured firebreak; (2) **Fire Watch** Blink: 1 USDC / 30 days subscription paid on mainnet, verified on-chain, alerts by Telegram; (3) daily board Merkle root in an SPL Memo before outcomes, scored on `/record` | Real payments + Actions + on-chain data; the memo is a means (scored track record), not the headline, because "hash receipts" is saturated (12 rival repos) |
| Rejected | One-tap hedge Blink; Velocity (ex-Drift) program reads as a core source; tokenized-stock perps | Hedge = trading for users (risk, out of scope). Velocity is tiny after the Apr 2026 $285M Drift exploit (~$1.5M 30-day volume, DefiLlama); `data.api.drift.trade` and `dlob.drift.trade` don't resolve. Stock perps' firebreak is Nasdaq, not Solana, and the area overlaps the Builder Kit "tokenized stocks" recipe |
| Stack | Next.js 15 App Router (TS) on Vercel Hobby · Node 22 scanner on a GCP **e2-micro** (free tier, us-central1) · GCS bucket read keylessly from Vercel (workload identity, PLAYBOOK N12) | No shared monthly cap (Blob lesson); the Jupiter 1 rps loop needs an always-on worker, which Cloud Run Jobs free tier can't hold (≈390k vCPU-s/mo needed vs 180k free) |

---

## 1. Research findings

### 1.1 Coverage (spike, Dec 2)

| Endpoint | Keyless | Analyst | Finding |
|---|---|---|---|
| `GET /derivatives` | top 100 by OI only | **paginated, 100/page** (`?page=2` works) | Page 1 is BTC/ETH/SOL/HYPE plus pre-IPO and stock perps (SPCX, ANT, NVDA, SOXL); **no memecoins in the top 100** |
| `GET /derivatives/exchanges` | ✓ (100) | ✓ | 223 venues in `/derivatives/exchanges/list`. Solana venues present: `pacifica`, `phoenix`, `backpack-futures`, `drift_protocol` (404 on tickers, dead), `flash-trade` (404). **Jupiter Perps is not listed.** |
| `GET /derivatives/exchanges/{id}?include_tickers=all` | ✓ | ✓ | Full ticker lists with `coin_id`, `open_interest_usd`, `funding_rate`, `index`, `bid_ask_spread`: Hyperliquid 350, Binance 846, Bybit 979, OKX 568, Pacifica 80, Phoenix 115, Backpack 92 |
| `GET /derivatives/underlyings?coin_ids=…` | ✗ | ✓ | Aggregate per coin: `open_interest`, `open_interest_change_percentage_1h/24h`, `funding_rate`, `total_volume`. ≤250 ids per call: **one call covers the whole universe.** No venue split |
| `GET /coins/{id}/tickers?depth=true` | ✓ | ✓ | `cost_to_move_up_usd` / `cost_to_move_down_usd` (±2%) per venue pair. **`trust_score` is null on every ticker today**, so we filter by an explicit oracle-venue list |
| `GET /coins/list?include_platform=true` | ✓ | ✓ | 21,128 coins, 7,042 with a `solana` platform: one call maps coin id → mint for everything |
| `GET /onchain/networks/solana/tokens/{mint}/pools` | GT public | ✓ | Reserves, 24 h volume, dex id (raydium, raydium-clmm, orca, meteora, pumpswap, zerofi) |
| `GET /coins/{id}/market_chart/range` | 365 d | ✓ | Hourly prices, market caps and volumes for back-tests (JELLYJELLY, POPCAT, FARTCOIN windows pulled) |

Per-venue fuel for the probe set (USD OI, Dec 2 ~08:50 UTC; one-sided where the venue reports one-sided):

| Token | Underlyings (all venues) | Binance | Bybit | OKX | Hyperliquid (CG) | Hyperliquid (HL API) | Solana venues (Pacifica / Phoenix / Backpack) | HL max lev |
|---|---|---|---|---|---|---|---|---|
| WIF | 44.7M | 10.5M | 3.97M | 3.46M | 1.03M | 2.02M | 6k / – / 54k | 5x |
| BONK | 16.1M + **22.7M as `1000bonk`** | 10.4M (1000BONK) | 1.95M | 1.11M | 2.48M (`KBONK`, `coin_id` null) | 4.96M | 6k / 46k / 19k | 10x |
| POPCAT | 8.8M | 1.51M | 1.64M | 0.23M | 0.54M | 1.07M | – | 3x |
| FARTCOIN | 58.4M | 9.67M | 4.23M | 1.81M | 5.25M | 10.44M | 41k / 13k / 28k | 10x |
| PENGU | 75.3M | 18.8M | 4.80M | 4.64M | 1.36M | 2.71M | 8k / – / 26k | 5x |
| TRUMP | 164.6M | 33.9M | 10.3M | 15.3M | 6.72M | 13.30M | 40k / – / 57k | 10x |
| JUP | 55.6M | 12.8M | 3.42M | 3.77M | 3.45M | 6.86M | 25k / 107k / 226k | 10x |
| JELLYJELLY | 11.3M | 3.93M | 0.53M | 0.91M | delisted | delisted | – | – |

Findings that change the build:
1. **The Hyperliquid OI factor of 2.** Coingecko's Hyperliquid `open_interest_usd` is 0.50× the HL API's `openInterest × markPx` on every market checked (BTC 1.051B vs 2.088B, WIF, FARTCOIN). One side counts each contract once, the other may count both legs. **Settled Dec 3 (docs/HL-OI-CONVENTION.md):** the HL API counts both sides; four of four isolated trades moved its `openInterest` by exactly 2x the one-sided change, so Coingecko's figure is the one-sided one and is used everywhere. (Original day-1 check: compare with the HL trade UI's "Open Interest" and with `clearinghouseState` sums for one small market. Pick one convention (one-sided: longs = shorts = OI), apply it everywhere, and state it in the docs.
2. **Symbol traps.** `1000bonk` is its own Coingecko underlying ($22.7M, more than `bonk`); Hyperliquid `kBONK`/`KBONK` and `kPEPE` carry a 1000× contract and `coin_id: null`. The mapper folds `1000x`/`k` prefixes into the parent coin with a multiplier and logs every fold.
3. **JELLYJELLY is still listed** on Binance ($3.9M OI), OKX and Bybit, 20 months after Hyperliquid delisted it. It gets a live market page next to its case file.
4. **Jupiter Perps is missing from Coingecko**, and it only lists SOL/ETH/BTC anyway. JLP appears only through the SOL market. Solana-native long-tail perp OI (Pacifica, Phoenix, Backpack) is small: tens to hundreds of $k per market.
5. **Drift is gone as a data source.** It was exploited for ~$285M in Apr 2026 (FARTCOIN lost $4.1M in it, per CoinDesk) and relaunched as Velocity in Sep 2026. Its public data hosts don't resolve from here. We don't depend on it.
6. **Hyperliquid OI caps are public.** `perpDexs` returns each HIP-3 deployer's `assetToStreamingOiCap` (e.g. `xyz:AAPL` 200M, `xyz:CL` 1B). That is the number our "suggested OI cap" feature speaks to.

### 1.2 Mapping: derivatives ticker → coin → mint → pools

```
/derivatives/underlyings (coin ids)  ─┐
/derivatives/exchanges/{id} tickers  ─┼─ coin_id (fold 1000x / k prefixes; null → symbol table)
                                      ▼
/coins/list?include_platform=true → platforms.solana = mint      (1 call/day)
/coins/{id} → asset_platform_id == "solana" ? native : bridged  (1 call/coin/week)
                                      ▼
/onchain/networks/solana/tokens/{mint}/pools → top pools by reserve (dex, type)
Jupiter /swap/v1/quote USDC↔mint ladder → measured price-impact curve
```
Native vs bridged matters. Chainlink, AAVE, ENA and PAXG have Solana mints, but their spot is elsewhere, so they go under "Other" with a note. Tokenized stocks (`nvidia-xstock` $10.8M OI, `nvidia-ondo-tokenized-stock` $28.0M) are out of scope for v1 (see §0).

### 1.3 The firebreak, measured

Jupiter `lite-api` ladders (buy = USDC→token, sell = token→USDC; average execution vs a $100 quote; `jup_depth.json`):

| Token | Buy $10k | $50k | $250k | $1M | Sell $10k | $50k | $250k | $1M |
|---|---|---|---|---|---|---|---|---|
| WIF | 0.77% | 2.67% | 12.9% | 50.6% | 0.47% | 2.45% | 11.1% | 33.4% |
| BONK | 0.45% | 1.67% | 29.5% | (route breaks) | 0.44% | 1.38% | 51.4% | 87.0% |
| POPCAT | 0.77% | 3.61% | 17.8% | 70.9% | 0.80% | 3.50% | 15.1% | 41.5% |
| FARTCOIN | 0.39% | 1.00% | 7.36% | 30.1% | 0.37% | 1.03% | 6.95% | 29.5% |
| PENGU | 0.14% | 0.52% | 5.08% | 23.8% | 0.04% | 0.19% | 5.87% | 33.8% |
| TRUMP | 0.15% | 0.65% | 9.58% | 42.0% | 0.02% | 0.27% | 7.18% | 65.7% |
| JUP | 0.25% | 0.95% | 2.59% | 17.1% | 0.09% | 0.25% | 1.97% | 15.8% |
| JTO | 0.90% | 4.32% | 20.6% | (route breaks) | 0.97% | 4.94% | 27.7% | 76.5% |
| PYTH | 0.61% | 2.94% | 48.7% | (route breaks) | 0.82% | 3.56% | 39.7% | 85.1% |
| RAY | 0.17% | 0.65% | 2.84% | 14.1% | 0.13% | 0.55% | 2.48% | 9.95% |

**Pool math vs Jupiter (calibration seed).** WIF's main pool is Raydium constant-product WIF/SOL with $3.99M in reserves, so about $2.0M a side. Constant-product average impact is Δ/R plus the 0.25% fee: $10k → 0.75% predicted vs 0.77% quoted; $50k → 2.75% vs 2.67%; $250k → 12.77% vs 12.90%. That is within 0.13 percentage points. Where CLMM or DLMM pools dominate (FARTCOIN on Orca, TRUMP on Meteora), reserve math *underestimates* depth (FARTCOIN $10k: 0.61% predicted vs 0.39% quoted). **Rule: Jupiter quotes are the measurement, pool reserves are the fallback and the cross-check, and the error is published per token.**

**CEX ±2% depth on oracle venues vs Solana** (`/coins/{id}/tickers?depth=true`, HL-oracle venues, all quote currencies):

| Token | Oracle venues +2% | −2% | Solana +2% (Jupiter, marginal) | Solana share of firebreak at Spark@Q (prototype) |
|---|---|---|---|---|
| WIF | $675k | $659k | $31k | 7% |
| POPCAT | $47k | $64k | $24k | 37–44% |
| FARTCOIN | $459k | $513k | $71k | 14–19% |
| TRUMP | $1.39M | $2.46M | $72k | 4–5% |
| JUP | $1.01M | $1.14M | $143k | 16–17% |
| RAY | $261k | $408k | $143k | 39–44% |

The pitch line follows from this: for the long tail, Solana is a real share of the firebreak, and for DEX-only tokens it is *all* of it. JELLYJELLY had no CEX spot when it was squeezed.

**Perp book (book firebreak).** HL `l2Book` returns 20 levels a side; `nSigFigs: 3` widens the span. WIF: asks $342k within +2% and $479k within +5%; bids $391k within −2% and $600k within −5%. Book depth grows sub-linearly with distance (×1.4 for ×2.5 distance), which supports a √ extrapolation of CEX depth beyond ±2% (§2.3).

### 1.4 Case files (back-test material)

| Case | Date | Type | Cited figures (sources) | What our spike shows |
|---|---|---|---|---|
| **JELLYJELLY** (Solana, pump.fun) | 2025-03-26 | Spot-driven short squeeze | Short reported as $4.08M (430M tokens) / $6M / $8M depending on source; HLP unrealized loss ~$12M at peak (The Block via Lookonchain); settled at $0.0095, the short's entry, after the validator vote; Binance and OKX listed perps within about an hour (The Block) | Coingecko hourly aggregate spot $0.00904 at 13:00 UTC → **$0.04156 at 14:00 (+360%)**, mcap $9.2M → $38.0M; 24 h volume $17.6M → $280M by the next day |
| **POPCAT** (Solana) | 2025-11-12 | Book-driven long trap | $3M USDC from OKX split over 19 wallets; ~$20M bid wall near $0.21 pulled; $25.5M of positions liquidated; HLP −$4.9M (Cointelegraph, Arkham via Yahoo Finance) | HL perp 4 h candle 12:00 UTC **high $0.2208**, next candle low $0.1147; aggregate spot hourly **max $0.1840** (14:00), low $0.1161 (Nov 13) → the perp ran ~20% above spot at the top |
| **FARTCOIN** (Solana, pump.fun) | 2026-04-08/09 | Book-driven long cascade + ADL | Crash "$0.2519 to $0.1244" in one hourly candle on HL; ~$3M trader loss; ADL at $0.1929 (CoinDesk) | HL 4 h candle Apr 8 20:00 UTC **high $0.25624**, low $0.1856; aggregate spot hourly **max $0.2216** (22:00), next-day low $0.1741 (−21% peak to trough vs ~−50% on the perp) |
| **Mango Markets** (Solana) | 2022-10-11 | Oracle manipulation via thin spot | ~$116M drained after the attacker moved thin MNGO spot (Cointelegraph, in RESEARCH.md) | Pre-dates Coingecko pool OHLCV coverage for MNGO pools (check; Analyst history starts Sep 2021) |

**Case-file conflicts are shown, not resolved by us.** JELLYJELLY's short size appears as $4.08M, $6M and $8M. The case page shows all three with links and runs the model at each.

---

## 2. The model (v1)

### 2.1 Vocabulary (fire science → market)

| Fire term | Market meaning | Shown as |
|---|---|---|
| **Fuel load** | Leveraged open interest that a price move can force-close, per side | $ and a fuel map (liquidations per 1% band) |
| **Firebreak** | Spot that must be bought (or sold) to move the reference price x%: oracle CEX venues + Solana DEX (arbitrage-connected) | $ curve F(x) |
| **Spark** | Spark@Q = F(x_Q), where x_Q is the move that liquidates Q | $ |
| **Ignition** | k = Q ÷ Spark@Q: liquidations triggered per $1 of spot | "Each $1 ignites $k" |
| **Spread** | Cascade fixed point: forced flow pushes the price further (secondary, wide range) | final move %, burn $ |
| **Danger rating** | NFDRS adjective class from k (worse side) | Low · Moderate · High · Very High · Extreme |
| **Wind** | Funding rate and 1 h OI change (`underlyings`) | Context only, never in the rating v1 |

### 2.2 Fuel: the liquidation map L(x)

Known (published per market with timestamp): aggregate OI (`underlyings`), per-venue OI (exchange tickers), funding, OI change 1 h/24 h, HL max leverage (`meta.universe[].maxLeverage`: WIF 5x, POPCAT 3x, FARTCOIN 10x…), hourly price and volume for the last 7 days (`/coins/{id}/market_chart?days=7`), HL `impactPxs`.

Assumed (published as three named scenarios, Cautious / **Central** / Hot):

| Assumption | Cautious | Central | Hot | Basis / how we test it |
|---|---|---|---|---|
| Hedged share h (basis/MM/delta-neutral OI that won't liquidate at these moves) | 0.7 | **0.5** | 0.3 | Industry practice; reported per case file; sensitivity shown |
| Leverage mix π (share of leveraged OI by effective leverage, truncated at the venue cap) | 2x .45 · 3x .25 · 5x .18 · 10x .09 · 20x .03 | **2x .35 · 3x .25 · 5x .20 · 10x .12 · 20x .08** | 2x .20 · 3x .20 · 5x .25 · 10x .20 · 20x .15 | Calibrated on case files; Binance `topLongShortPositionRatio` (public) as a skew check |
| Entry window | 14 d | **7 d**, volume-weighted hourly | 3 d | Positions opened in proportion to hourly volume |
| Maintenance margin | ½ of initial at max leverage (HL rule, from docs) | same | same | Liquidation distance d_L = 1/L − 1/(2L) |
| Brink floor | positions < 1% from liquidation assumed topped up or already closed | same | same | Stops a spurious "zero-cost spark" (v0.1 failure) |
| CEX cap for aggregate OI | 20x | 20x | 20x | Venue tables loaded in the build (Binance/Bybit/OKX brackets) |

Construction: for each entry hour h (weight w_h ∝ volume_h) and leverage L, a short opened at p_h liquidates at p_h(1+d_L). Positions whose liquidation price is already crossed are dropped and the rest renormalised to today's leveraged OI = OI × (1−h). L_up(x) = cumulative $ whose liquidation lies within +x of the current price, and mirrored for longs. Long/short skew enters v1 only as a tilt of π per side from the Binance account ratio; it is off by default and shown as a toggle.

### 2.3 Firebreak: F(x)

F(x) = Σ_oracle venues D2_v · (x/2%)^e + J(x) + (optional) B_HL(x)

- D2_v: `cost_to_move_up_usd` / `cost_to_move_down_usd` on the HL oracle venue set {binance 3, okex 2, bybit_spot 2, kraken, kucoin, gate, mxc, hyperliquid-spot}. We sum depth (arbitrage links the venues); the weights matter for the *price* median, not for depth. A median-aware variant is in the docs.
- e: depth exponent beyond ±2%: Central 0.5 (√, supported by the HL book shape), Cautious 0.8, Hot 0.3.
- J(x): **Solana leg from Jupiter**, as a *marginal* price curve. Between ladder rungs S_{i−1}→S_i, the marginal price is (S_i−S_{i−1})/(Q_i−Q_{i−1}), and the move is that price ÷ the $100 reference − 1. Rungs: $100 (ref), $1k, $10k, $25k, $50k, $100k, $250k, $1M, per side.
- B_HL(x): Hyperliquid book depth from `l2Book`, used for the **book spark** on HL markets only.
- **Solana-only mode**: F(x) = J(x), the right reading for DEX-only tokens (JELLYJELLY-type) and a stress view for everything else.

### 2.4 Spark, ignition, spread

- Q = 10% of leveraged OI per side (the user can set any Q in the calculator).
- x_Q = min x such that L(x) ≥ Q; **Spark@Q = F(x_Q)**; **k = Q / Spark@Q**.
- Spread (secondary): x_{n+1} = F_R⁻¹(S + α·L(x_n)), with pass-through α (Cautious 0.4 / Central 0.6 / Hot 0.9) and depth resilience R (forced flow meets refilled books, R = 2 central). It is reported as "final move" and "burn" with the scenario range, never as a single number.
- **Fuel ratio** (CFTC analogy): OI ÷ F(5%). CFTC spot-month limits are 25% of deliverable supply (Federal Register 2020-25332), so a ratio above 4 means open interest is more than four times what a 5% move can deliver. Prototype: WIF 39×, POPCAT 67×, RAY 18×. Every market breaches the analogy, so it is shown as context and is not the rating.

### 2.5 Danger rating (frozen Dec 5 before scoring starts)

| Class | NFDRS colour | k (worse side, Central) | Plain meaning on the board |
|---|---|---|---|
| Low | green | < 0.5 | Spot spark costs more than twice the liquidations it starts |
| Moderate | blue | 0.5 – 1.5 | About $1 of liquidations per $1 of spot |
| High | yellow | 1.5 – 4 | Spot buys liquidations at a discount |
| Very High | orange | 4 – 10 | One wallet can start a fire |
| Extreme | red | ≥ 10 **or** Solana-only spark < $100k with Q ≥ $1M | A squeeze pays for itself many times over |

The board's "Danger today" is the highest class among markets with leveraged OI ≥ $5M, the way a fire district posts its worst zone. Below it, a count per class.

Each rating shows: Central class, the Cautious ↔ Hot range as a bar ("High, could be Moderate to Very High"), the side (▲ short squeeze / ▼ long cascade), inputs with their timestamps, and the age of each input. If any input is older than 2 h, the rating is greyed and says why.

### 2.6 What the prototype taught (kept in the docs, R5 "publish the first run")

- **v0.1** (full cascade, no hedged share, no brink floor) rated almost everything Extreme. It "burned" 100% of OI to +300% from sparks of $6k–$1.4M, because 20x positions near the current price liquidate at a 0.0% move. That is not credible. It is kept as `raw/model_proto_v01_console.txt` and shown in the docs as the failure that set the floor and the Spark@Q headline.
- **v0.2 Central**, Dec 2 08:50 UTC snapshot *(prototype)*:

| Token | Side | Leveraged OI | Q | Move to Q | Spark@Q | k | Class (Cautious – Hot) |
|---|---|---|---|---|---|---|---|
| POPCAT | ▲ | $4.4M | $0.44M | +2.8% | $88k | 5.0 | **Very High** (High – Very High) |
| PYTH | ▲ | $15.5M | $1.55M | +2.0% | $289k | 5.4 | **Very High** (High – Very High) |
| FARTCOIN | ▲ | $29.2M | $2.92M | +2.9% | $642k | 4.5 | **Very High** (High – Very High) |
| TRUMP | ▲ | $82.3M | $8.23M | +4.1% | $2.10M | 3.9 | High (High – Very High) |
| PENGU | ▲ | $37.6M | $3.76M | +3.6% | $1.59M | 2.4 | High (Moderate – Very High) |
| WIF | ▼ | $22.4M | $2.24M | −3.9% | $990k | 2.3 | High (Moderate – Very High) |
| BONK | ▲ | $19.4M | $1.94M | +3.7% | $1.15M | 1.7 | High (Moderate – High) |
| JUP | ▲ | $27.8M | $2.78M | +4.3% | $1.77M | 1.6 | High (Moderate – High) |
| RAY | ▲ | $6.5M | $0.65M | +2.7% | $496k | 1.3 | Moderate (Moderate – High) |
| JTO | ▲ | $9.6M | $0.96M | +4.6% | $903k | 1.1 | Moderate (Low – High) |

Face validity: the two tokens with documented Hyperliquid manipulations (POPCAT, FARTCOIN) both land in Very High. This is one snapshot and not evidence. The forward record (§2.8) is the evidence.

### 2.7 Back-test protocol (case files)

For each case, reconstruct the inputs at T−24 h and run the frozen model. Every input is either measured from Coingecko history or cited, and the page says which:
1. **Solana firebreak then**: realised impact from `/onchain/networks/solana/pools/{pool}/ohlcv/minute` over the 24 h before. Kyle's λ = median |Δln p| ÷ $volume per minute bar, giving J(x) ≈ x/λ, cross-checked with that day's pool reserves where Coingecko has them (dead pools are included in Analyst history).
2. **CEX firebreak then**: listing status from citations (JELLYJELLY: none; POPCAT/FARTCOIN: listed). Historical ±2% depth doesn't exist in Coingecko, so today's ratio of depth to 24 h volume, scaled by `/coins/{id}/market_chart/range` volume at T−24 h, is used as a labelled estimate.
3. **Fuel then**: the cited positions (short sizes, the $25.5M liquidated, 72M tokens) plus aggregate OI where any source states it. Coingecko has no OI history; that is said on the page.
4. **Outcome**: Coingecko hourly aggregate spot (spot spark) vs HL `candleSnapshot` 4 h (book spark), already pulled.
5. **Score**: did the frozen model's Spark@Q fall within the attacker's reported capital ($3M for POPCAT), and which firebreak (spot or book) did the event go through? Book-driven cases count as *outside the spot model* and are scored against the book spark.

### 2.8 Live calibration and the forward record

- **Loop A, Solana leg**: each ladder sweep, predict impact from pool reserves (CPMM pools exactly; CLMM/DLMM flagged), compare with the Jupiter quote, and publish the MAE per token and pool type on `/record`. Seed result: WIF CPMM within 0.13 pp up to $250k.
- **Loop B, freshness**: predict the next sweep's Solana spark from the last one and publish the drift. This tells a venue how often a rating needs refreshing.
- **Loop C, forward test, pre-registered Dec 5 00:00 UTC** (text committed to the repo and to a Solana memo before any scoring). A *flare-up* = a 1 h move ≥ 8% (Coingecko hourly) **and** an aggregate OI 1 h change ≤ −8% (`underlyings.open_interest_change_percentage_1h`, sampled every 5 min), within 72 h of a rating. H1: flare-up frequency for Very High/Extreme > High > Moderate/Low. Report counts, base rates and the Brier score of a logistic map from k, and **publish a null result as prominently as a hit**. Power is low over 10 days; the page says so.
- **On-chain commitment**: at 00:05 UTC daily, canonicalise the board JSON (RFC 8785), hash a leaf per market (sha256), build a Merkle root, and post an SPL Memo `tinderbox:v1:{date}:{root}:{gcsGeneration}` from the lookout key. `/record/{date}` recomputes the root in the browser from the archived JSON and links the transaction on Solana Explorer.

---

## 3. Solana integration

| Piece | What it does | Accounts / programs | Mainnet cost |
|---|---|---|---|
| Solana firebreak | Jupiter quote ladders USDC↔mint; pool reserves via Coingecko on-chain; optional direct RPC read of the main pool's vault balances | Jupiter router; Raydium/Orca/Meteora pool vaults (read only) | $0 (free Jupiter key 1 rps; Helius free RPC) |
| **Fire Watch Blink** | `GET /api/actions/watch?token=WIF` returns the live rating card (OG image), title "WIF fire danger: High", the spark sentence, buttons **"Watch WIF for 30 days — 1 USDC"** and "Open the board". POST builds a tx: USDC `transferChecked` to the treasury ATA + Memo `tbx:watch:{token}:{code}`, where the code links the user's Telegram chat (from `/start` with the bot) | SPL Token, Memo v2, `actions.json` at root, registered with the Dialect Blinks registry for X unfurl | Subscriber pays 1 USDC + ~0.000005 SOL fee |
| Payment check | Worker polls `getSignaturesForAddress` on the treasury USDC ATA each minute, parses memo + amount, writes `subscriptions.json` (GCS); a subscription starts only after `finalized` | RPC only | $0 |
| Daily commitment | SPL Memo with the board Merkle root | Memo v2 | 5,000 lamports + ≤5,000 priority ≈ 0.00001 SOL ≈ **$0.0007/day** at SOL $73 |
| Solana perp venues | Pacifica, Phoenix and Backpack OI via Coingecko tickers, shown in the venue table so Solana-native perps are counted in the fuel | — | $0 |
| Stretch (P2) | x402 pay-per-call on `/api/v1/spark` beyond the free 100/day (USDC on Solana, Coingecko's own x402 rails as precedent) | x402 facilitator with Solana support | $0.005/call paid by the caller |

Total mainnet budget: lookout key **0.03 SOL (~$2.20)** for ~30 days of memos with margin, a treasury USDC ATA if missing (0.00204 SOL ≈ $0.15), and one 1 USDC test subscription (paid from the user's wallet to the user's own treasury, net $0). The user signs every transaction; no code of ours signs with the user's wallet.

---

## 4. Business

| Tier | Who | Price | What they get | Why they pay |
|---|---|---|---|---|
| Free | Traders, judges, researchers | $0 | Board, market pages, spark calculator, case files, record, 100 API calls/day | Distribution; ratings get cited when something blows up |
| **Fire Watch** | Active traders | **1 USDC / 30 days** (hackathon price; list price 5 USDC) via Blink | Telegram alert when a watched market rises a class or Spark@Q falls below their threshold | Cheaper than one bad squeeze |
| **Vault desk** | HLP/JLP-style depositors, HIP-3 deployer vaults, market makers | **$299/mo** | Exposure overlay: the HLP vault's public positions (HL `vaultDetails`) mapped to ratings; daily PDF; webhooks; 90-day history | HLP lost ~$12M unrealized (JELLYJELLY) and $4.9M (POPCAT) to exactly these markets |
| **Venue desk** | Risk leads at perp venues and HIP-3 deployers (Hyperliquid `perpDexs` lists deployers with public OI caps) | **$1,500–3,000/mo** | Pre-listing spark report for any Solana mint, **suggested OI cap** (the largest leveraged OI at which Spark@Q stays ≥ a target, e.g. $1M), custom assumptions, 99.5% API SLA | A listing decision a week instead of a consultancy engagement |
| API | Bots, dashboards | x402 $0.005/call over the free quota (P2) | JSON board, spark, curves | Pay per use, no account |

Against the alternatives: Gauntlet and Chaos Labs run bespoke, retainer-priced risk work for large protocols, and nothing is self-serve for a HIP-3 deployer or a long-tail venue. CoinGlass shows OI, funding and *modelled* liquidation heatmaps but never ties them to the spot that has to move; it also has no Solana DEX depth. Kaiko-style depth data covers CEX books and doesn't join them to perp OI. Tinderbox is the join: one number in dollars that a listing committee can argue about.

---

## 5. Design system (frontend-design two-pass process)

### 5.1 Pass 1: first plan, and why it was revised

| Axis | First plan | Review against the brief | Revision |
|---|---|---|---|
| Palette | Ranger-station: bark-brown boards, cream lettering, forest green | Cream lettering + brown wood + slab serif is the national-park-kitsch default. It also edges toward imitating a real agency's sign (Smokey Bear / USFS marks are protected) | A **fire-weather office** palette: ash-sage paper, pine ink. The only saturated colours are the five NFDRS classes (data) plus two semantic inks: retardant for firebreak, cured grass for fuel |
| Dark mode | Night lookout: near-black with ember orange | This is exactly the forbidden near-black + single hot accent | A deep **pine** ground (#1B2621, visibly green) with the same multi-colour semantics. No single accent carries the page |
| Type | Clarendon-like slab + Inter | The slab reads park sign; Inter is the default | **Big Shoulders Display** (civic signage, condensed: the sign's lettering) + **Public Sans** (the US federal design system's typeface, the voice of agency forms and fire reports) with tabular figures |
| Hero | Big number + gradient | The generic hero | The **danger board** dial with the live rating word, and the board slats as content, not decoration |
| Charts | Area charts of OI | Any dashboard | The **ignition chart**: firebreak vs fuel curves with a cascade staircase (cobweb) |
| Labels | Caps eyebrows | Banned default | Sentence case everywhere. The only caps are the rating word on the dial, because it *is* the sign |

### 5.2 Tokens

| Token | Role | Light | Dark |
|---|---|---|---|
| `--ash` | Page ground (cool sage paper, not cream) | `#E6EAE3` | `#1B2621` |
| `--ash-raised` | Board face, cards, inputs | `#F4F6F2` | `#24332C` |
| `--pine` | Ink: text, axes, dial pointer | `#1F2D26` | `#E4EBE5` |
| `--lichen` | Secondary text, rules, gridlines (AA on ash) | `#56655C` | `#9FB0A6` |
| `--retardant` | Firebreak curve + primary action (airtanker slurry) | `#B8285F` | `#F2729F` |
| `--fuel` | Fuel/OI marks (cured grass) | `#8F6410` | `#E0B354` |
| `--bark` | Board frame only (one structural use) | `#4E3A2C` | `#B79A80` |

Rating scale (data colours, always with the word, never colour alone): Low `#2F7D3A`/`#5DBB69` · Moderate `#2766A8`/`#6FA6E6` · High `#D9B21C`/`#E9CB4A` (pine text on it) · Very High `#DD6E1A`/`#F0954D` · Extreme `#B7211B`/`#F0625B`. Contrast: white on Extreme 6.4:1, white on Moderate 5.7:1, pine on High 8.9:1; to be checked in code with the dataviz skill's validator.

### 5.3 Type

- **Big Shoulders Display** 700–800: the dial rating word (112px desktop / 64px mobile, tracking −0.01em), page titles (49/31), slat token names (25). It is used only where text is a sign.
- **Public Sans** 400/600, `font-variant-numeric: tabular-nums` on every number. Body 17px/1.55 (16px mobile), measure ≤ 66ch.
- Scale (major third, 1.25): 13 · 14 · 17 · 21 · 26 · 33 · 41 · 51 · 64 · 112 (board only).
- Numbers carry units in the same face at 0.8em lichen ("$88k", "+2.8%"). No monospace anywhere; the API docs code blocks use Public Sans for labels and the system mono only inside code.

### 5.4 Layout concept

Left-aligned text, right-aligned numbers, a 12-column grid at 1200px max with 24px gutters (16px on phones). The board is the only element with a frame (bark, 6px) and the only one that spans full width; everything else sits on bare ash with lichen hairlines between *data* rows only.

Desktop landing (1440). Slat numbers are from the Dec 2 prototype; the class counts are placeholders.
```
┌───────────────────────────────────────────────────────────────────────────┐
│ Tinderbox      Board  Spark  Cases  Record  Docs  Pricing      [Watch a market] │
├─[bark frame]──────────────────────────────────────────────────────────────┤
│  Danger today                     │ Market      Fuel    Firebreak  Spark   k   Class │
│      ╭───────────────╮            │ POPCAT ▲    $4.4M   $71k      $88k   5.0 [V.High]│
│    ╭─┴─┬───┬───┬───┬─┴─╮          │ PYTH   ▲    $15.5M  $287k     $289k  5.4 [V.High]│
│    │ L │ M │ H │ VH│ E │  ← dial  │ FARTCOIN ▲  $29.2M  $530k     $642k  4.5 [V.High]│
│    ╰───┴───┴───┴─▲─┴───╯          │ TRUMP  ▲    $82.3M  $1.46M    $2.10M 3.9 [High]  │
│   VERY HIGH (pointer settles)     │ … 30 more slats, sorted by k                   │
│   3 Very High · 12 High · 9 Mod   │ updated 08:50 UTC · inputs ≤ 20 min old        │
│   [Check a market ____________]   │ [See all markets]                               │
├───────────────────────────────────────────────────────────────────────────┤
│ How the spark works (ignition chart, live POPCAT) │ What we measure / assume  │
│ Case files strip: JELLYJELLY · POPCAT · FARTCOIN · Mango (each a stamped card) │
│ The record: yesterday's root on Solana, calibration MAE, flare-ups scored │
│ Fire Watch Blink preview + price │ For venues: suggested OI cap example  │
│ Footer: sitemap · data credits (Coingecko, GeckoTerminal, Jupiter, Hyperliquid) · changelog │
└───────────────────────────────────────────────────────────────────────────┘
```
Phone (390):
```
┌──────────────────────────┐
│ Tinderbox        [menu]  │
│ Danger today             │
│   ╭─┬──┬──┬──┬─╮  (dial  │
│   ╰─┴──┴──┴▲─┴─╯  full w)│
│   VERY HIGH              │
│ 3 Very High · 12 High …  │
│ [Check a market ______]  │ ← primary action right after the visual (B3)
│ ┌ POPCAT ▲  Very High ┐  │
│ │ $88k ignites $440k  │  │ ← slat becomes a 2-line card, tap 56px
│ └─────────────────────┘  │
│ ┌ PYTH ▲   Very High ┐   │
│ … (12, then "All 34")    │
│ Ignition chart (stacked, │
│ slider under chart)      │
└──────────────────────────┘
```

### 5.5 Signature moments

**A. The danger board.** A semicircular dial of five wedges in NFDRS colours, each labelled in Public Sans 14 inside the wedge ("Low", "Moderate", …), with a pine pointer pivoting from the base. Under it, "Danger today" (Public Sans 17) and the class word in Big Shoulders 800 at 112px in the class colour, with pine text for High. The sentence beneath is generated from the worst market: *"POPCAT on Hyperliquid, Binance and Bybit: $88k of spot buying would trigger $440k of short liquidations."* The slats on the right look like the slide-in boards of a fire station sign: each slat a row with token mark (Coingecko image), side arrow, fuel, firebreak, spark, k, and a class chip. Tapping a slat opens the market page. Dark mode keeps the dial colours and swaps the board face to `--ash-raised` dark.

**B. The ignition chart (spark calculator).** The x-axis is the price move from 0 to 25%. Two cumulative curves rise from the origin: **firebreak F(x)** in retardant ($ of spot needed) and **fuel L(x)** in cured grass ($ of positions liquidated), both on one $ log axis. The user drags a handle on the spend axis, or types "$100,000", and a vertical line drops at the move it buys. The fuel curve lights up to that point and a readout says, in this format (illustrative numbers, live in the build): *"$100,000 bought across Solana and the oracle venues moves POPCAT +3.1% and triggers $520,000 of short liquidations. Each $1 ignites $5.20."* Pressing **Run the cascade** draws the cobweb staircase between the curves, one step per 120 ms (forced buying → next ring of positions burns → …) until it stops. Each step is labelled with the $ burned. The staircase is the fire spreading, drawn from the real fixed-point iteration, not an illustration. Controls: side (▲ squeeze / ▼ cascade), scenario (Cautious / Central / Hot), "Solana spot only", advanced (h, π, e, α). Then **Check with a live Jupiter quote**: the server fetches a fresh quote for the Solana leg of that spend and shows "model +1.2% · Jupiter +1.3% · error 0.1 pp", which also feeds Loop A.

### 5.6 Motion

- One orchestrated load: the dial pointer swings from Low to today's class (650 ms, ease-out with a 4° overshoot), once per session. The class word fades in after the pointer settles. Nothing else moves on load.
- User-triggered only after that: staircase steps (120 ms each), slat expand (180 ms height), number tweens (200 ms) when a scan lands.
- `prefers-reduced-motion`: the pointer is drawn in place, the staircase appears whole, and numbers swap without tweens.
- No scroll-triggered entrances, no hover lift on cards.

### 5.7 The Docs ("Field guide")

Modelled on a pocket field guide (the incident pocket guides firefighters carry): a vertical **tab rail** on the left (desktop) or a top tab strip (phone) with five tabs: *Reading a rating*, *The model*, *Data sources*, *API*, *Limits & changelog*. Each tab has its own quiet tint drawn from lichen/ash steps, not the rating colours. Content runs in one 66ch column. Every formula sits in a **worked example**: the formula, today's numbers for one market (live, with timestamps), and the exact Coingecko or Jupiter call behind each number (copy button, last-fetched time, response field highlighted). A glossary pairs fire terms with market terms. "Limits" lists everything assumed, every known failure (v0.1 cascade, the HL OI factor of 2 until resolved, the trust_score nulls, the symbol folds) and the case-file conflicts.

### 5.8 Defaults avoided, and why the choices are Tinderbox's own

- Avoided: near-black + one hot accent (dark mode is green-pine and multi-semantic); cream + serif + terracotta (ash-sage and two sans families); SaaS card grids (one framed board, bare rows elsewhere); gradient heroes; caps eyebrows; mono labels; "→" links; one highlighted headline word; numbered 01/02/03 sections (used only on the cascade steps, which are a sequence).
- Tinderbox-specific: the NFDRS adjective scale and colours are the real public rating system that the product borrows; retardant magenta is the colour of the thing that stops fire, so it marks the firebreak; cured-grass ochre is fuel; Public Sans is the voice of government fire reports; Big Shoulders is sign lettering; the dial is the roadside danger sign without any agency marks; the cobweb staircase is how a cascade actually iterates.

---

## 6. Information architecture (top to footer; mobile)

| Page | Sections, top to footer | Mobile |
|---|---|---|
| `/` Board | Danger board (dial + slats) · Check a market · ignition chart on today's worst market · "What a rating means" (three plain sentences + the class table) · case files strip · the record (last root, MAE, flare-ups) · Fire Watch Blink preview · For venues (OI cap example) · data credits + attribution · footer | Dial full width; search right after; slats → 2-line cards (12, then "All"); chart stacked with the slider below; tables → cards |
| `/m/[coin]` Market (e.g. `/m/dogwifcoin`, alias `/m/WIF`) | Header: token, mint (copy), both sides' class chips with range bars · spark sentence · ignition chart (live) · fuel by venue table (Binance, Bybit, OKX, HL, Pacifica, Phoenix, Backpack: OI, funding, max lev) · firebreak by venue (oracle venues ±2%, Solana pools with dex type, Jupiter ladder table, HL book) · fuel map (liquidations per 1% band, both sides, mirrored bar chart) · suggested OI cap · calibration (model vs Jupiter error for this token) · history (ratings since Dec 5, with memo links) · Watch this market (Blink) · inputs & timestamps · footer | Chips stack; venue tables → cards with the 3 key numbers; fuel map rotates to vertical bands; the Blink button sits right after the spark sentence |
| `/m/[coin]/[venue]` | The same, scoped to one venue's OI and leverage cap; adds HL book spark on Hyperliquid | Same |
| `/spark` Calculator | Token picker · ignition chart (signature B) · controls · readout · Run the cascade · live Jupiter check · "How to read this" · assumptions table with the current values · share link (state in URL) · footer | Chart full width, 320px tall; controls in a bottom sheet (sticky "Adjust" button ≤ 64px); readout above the chart |
| `/cases` + `/cases/[slug]` | Index of case cards (stamp: date, type spot/book, loss) · Case page: what happened (timeline with cited figures + links) · price paths (Coingecko aggregate spot vs HL perp candles, one chart) · the frozen model at T−24 h (inputs labelled measured/cited/estimated) · result: spot or book, spark vs reported capital · conflicts in sources · what a venue could have done (OI cap) · live market today (JELLYJELLY on Binance) · footer | Timeline vertical; one chart at a time with a toggle |
| `/record` | Pre-registration text + memo link · daily roots (verify in browser) · forward-test table (rating × flare-up, base rates, Brier) · calibration (Loop A MAE by token and pool type; Loop B drift) · first-run vs current numbers · call ledger (Coingecko calls/day from `/key`, Jupiter quotes/day) · footer | Tables → cards; verify button full width |
| `/docs` Field guide | Tabs per §5.7; API tab lists every endpoint with a curl example and a sample response | Top tab strip, scrollable *within the strip only* (page never scrolls sideways) |
| `/watch` Fire Watch | What you get · price · Blink (renders inline; link to dial.to) · Telegram link step · your subscriptions (look up by wallet) · refund policy (none needed: 1 USDC) · footer | Steps stacked; Blink first |
| `/pricing` | Four tiers (§4) · what each tier is for · FAQ · contact (email form → mailto, no data stored) | Tiers stacked |
| `/about` | Why Tinderbox (Mango → JELLYJELLY → POPCAT → FARTCOIN) · who it's for · team · credits & attribution · changelog | — |
| Footer (all pages) | Sitemap · "Data provided by Coingecko" (→ coingecko.com/en/api) · "On-chain data provided by GeckoTerminal" · Jupiter, Hyperliquid credits · last scan time · changelog · repo link · not financial advice | 2 columns |

States everywhere: skeleton slats the same height as real ones; an input older than 2 h → the slat greys out with "Firebreak 3 h old: Jupiter quotes paused (rate limit). Next try 09:40 UTC."; an unknown market → "No perp references this mint yet. Paste another mint or pick from the board."; Blink error → one sentence (insufficient USDC, rejected signature, unfinalised).

---

## 7. Tech

### 7.1 Architecture

```
GCP e2-micro (us-central1, free tier, Node 22, systemd)          Vercel Hobby (Next.js 15 App Router)
 scanner/                                                          app/ (RSC pages read GCS JSON, ISR 60 s)
  cg.ts      gate: 1 in flight, 150 ms spacing, 429 backoff       app/api/v1/*       (board, market, spark: pure model on stored curves)
  jup.ts     token bucket 0.9 rps, ladder sweeps                  app/api/actions/*  (Blink GET/POST, actions.json)
  hl.ts      meta 1/min, l2Book 5/min                             app/api/jupcheck   (live quote, shares 0.1 rps via GCS lease)
  model/     (shared package)                                     lib/storage.ts     (GCS via keyless WIF, PLAYBOOK N12)
  commit.ts  daily Merkle root → SPL Memo (lookout key, Secret Manager)
  watch.ts   treasury USDC ATA poll → subscriptions → Telegram
        │ writes                                                         ▲ reads
        └──────────► GCS bucket tinderbox-board (generation-checked writes) ┘
                     board/latest.json · board/YYYY/MM/DD/HHMM.json · markets/{coin}.json
                     curves/{coin}.json · record/*.json · ledger/*.json · subscriptions.json
```
Everything on the request path reads stored JSON. No Coingecko or Jupiter call is made per visitor, except `jupcheck`, which is rate-shared and cached for 60 s per (mint, size).

### 7.2 Coingecko call budget (Analyst: 500 rpm, 500k/month shared by four entries; Tinderbox asks for ≤ 90k)

| Job | Endpoint | Calls/run | Every | Calls/day |
|---|---|---|---|---|
| Fuel aggregate | `/derivatives/underlyings?coin_ids={≤250}` | 1 | 5 min | 288 |
| Fuel per venue | `/derivatives/exchanges/{id}?include_tickers=all` × 10 (binance_futures, bybit, okex_swap, hyperliquid, bitget_futures, gate futures, mexc futures, pacifica, phoenix, backpack-futures) | 10 | 15 min | 960 |
| Oracle depth | `/coins/{id}/tickers?depth=true&exchange_ids=binance,okex,bybit_spot,kraken,kucoin,gate,mxc,hyperliquid-spot` (filtered → 1 page) | 40 | 2 h | 480 |
| Solana pools | `/onchain/networks/solana/tokens/{mint}/pools` | 40 | 2 h | 480 |
| Entry prices | `/coins/{id}/market_chart?vs_currency=usd&days=7` | 40 | 6 h | 160 |
| Mapping | `/coins/list?include_platform=true`, `/derivatives?page=1..n` | ~12 | daily | 12 |
| Native/bridged | `/coins/{id}` | 40 | weekly | 6 |
| Spend meter | `/key` | 1 | 1 h | 24 |
| **Total** | | | | **≈ 2,410/day → ~70k for Dec 3–31** |
| One-off | case files (`market_chart/range`, pool `ohlcv/minute` ≤1000/call, `/onchain/.../pools`) | | | ~1,500 total |

Peak rate: < 40 rpm (12× headroom). A budget governor reads `/key` hourly; if month-to-date exceeds the plan line, it halves the 2 h/6 h jobs and logs it on `/record`. Spike usage so far: ~56 Analyst calls (`spikes/raw/pro_ledger.json`).

**Jupiter**: free key on `api.jup.ag` (1 rps per account; lite-api keyless is being retired and is 0.5 rps). Sweep = 40 tokens × 2 sides × 8 rungs = 640 quotes ≈ 12 min at 0.9 rps; run every 20 min → ~46k quotes/day. Live checks borrow 0.1 rps.
**Hyperliquid**: `metaAndAssetCtxs` (weight 20) every minute + `l2Book` (weight 2) × ~30 every 5 min ≪ 1,200 weight/min/IP.

### 7.3 Repo layout

```
tinderbox/                      (public GitHub repo, pnpm workspace)
  apps/web/                     Next.js 15, App Router, TS, Tailwind v4 (tokens as CSS vars)
  packages/model/               pure TS: firebreak.ts fuel.ts spark.ts cascade.ts rating.ts merkle.ts (vitest, 100% of formulas)
  packages/sources/             cg.ts gt.ts jup.ts hl.ts solana.ts (server-only, gate/backoff/cache, response cache keyed on request — R2)
  worker/                       scanner.ts commit.ts watch.ts (systemd units, deploy script)
  scripts/                      casefiles.ts calibrate.ts reproduce-board.ts (imports nothing from apps/web)
  data/casefiles/*.json         cited inputs with source URLs; data/symbol-folds.json; data/oracle-venues.json
  docs/                         METHODOLOGY.md PREREGISTRATION.md (frozen Dec 5) SECURITY.md
  .env.example                  names only
```

### 7.4 Env vars (`.env.example` holds names only)

| Name | Where | Note |
|---|---|---|
| `COINGECKO_API_KEY`, `COINGECKO_BASE=https://pro-api.coingecko.com/api/v3` | worker | header `x-cg-pro-api-key`; never on Vercel client |
| `JUPITER_API_KEY`, `JUPITER_BASE=https://api.jup.ag` | worker + Vercel (server) | `x-api-key` |
| `HELIUS_RPC_URL` | worker + Vercel (server) | free tier; Blink tx building + payment checks |
| `GCS_BUCKET`, `GCP_PROJECT_NUMBER`, `GCP_WIF_POOL_ID`, `GCP_WIF_PROVIDER_ID`, `GCP_SERVICE_ACCOUNT_EMAIL` | Vercel | keyless WIF (reuse the Routed/Exhibit pattern) |
| `TREASURY_WALLET` (public), `USDC_MINT`, `WATCH_PRICE_USDC=1` | Vercel + worker | public values |
| `LOOKOUT_PUBKEY` (public) | Vercel | to verify memos |
| `LOOKOUT_SECRET_NAME` | worker | Secret Manager name; the key never touches disk or the repo |
| `TELEGRAM_BOT_TOKEN_SECRET_NAME` | worker | Secret Manager |
| `NEXT_PUBLIC_SITE_URL`, `PIN_NOW` (optional replay time) | Vercel | |

---

## 8. Submission plan

### 8.1 README (order)
1. Cover image (the board, designed; not a screenshot first, per our rule), a one-line pitch, the live link, the 3-minute video.
2. **The number first**: "Today: POPCAT short squeeze — $88k of spot ignites $440k of liquidations (Very High)", pulled at build time from `board/latest.json`.
3. Try it in 2 minutes: the live site; local `pnpm i && pnpm dev` reads the public snapshot without keys; `pnpm reproduce` recomputes today's board from the archived inputs.
4. **How Coingecko API is used**: a table of each endpoint → which number on screen it drives → refresh cadence → calls/day. Covers underlyings, exchange tickers, tickers depth, on-chain pools, market_chart/range, coins/list platforms, pool OHLCV for case files, `/key` for the spend meter.
5. **How Solana is used**: Solana spot depth (Jupiter ladders, pool reserves), Fire Watch Blink (USDC payment + memo, verified on-chain), daily memo commitments with in-browser verification, Solana perp venues in the fuel. Each item has a mainnet explorer link.
6. Methodology summary + link to the Field guide; assumptions table; limits; first-run failure (v0.1).
7. 2–4 screenshots/GIFs (board, ignition staircase, case file, Blink on X).
8. Architecture, env vars, attribution, licence.

### 8.2 Demo storyboard (3:00)

| Time | Scene | Words (user's voice or captions; no TTS) |
|---|---|---|
| 0:00–0:15 | JELLYJELLY chart: Coingecko spot +360% in one hour; HLP −$12M headline | "In March 2025, one trader bought a Solana memecoin to squeeze his own short. The vault lost twelve million on paper. Nobody had the number that warned them." |
| 0:15–0:40 | The board loads; pointer swings to **Very High** | "Tinderbox is a fire-danger rating for perp markets on Solana tokens. Fuel is open interest. The firebreak is spot you can actually buy. The spark is how little it takes." |
| 0:40–1:15 | Tap POPCAT → market page: fuel by venue, firebreak (oracle venues vs Solana), spark sentence | "POPCAT: $4.4M of leveraged positions across its venues. $88k of buying across Solana and the oracle exchanges would liquidate $440k of shorts." |
| 1:15–1:50 | Spark calculator: drag to $100k, Run the cascade staircase; Solana-only toggle; live Jupiter check shows the model-vs-quote error (whatever it is that day) | "Each step is forced buying that burns the next ring of positions. And we check our Solana leg against a live Jupiter quote, every time." |
| 1:50–2:15 | Case file POPCAT: perp candle vs spot line, "book-driven" stamp | "Not every fire starts in spot. POPCAT's perp ran 20% above spot. So we rate the book too, and we show where our model can't see." |
| 2:15–2:40 | `/record`: yesterday's root verified in the browser, explorer tab; calibration MAE; pre-registration memo | "Every day the board goes on Solana before the outcome. Then we score it, misses included." |
| 2:40–2:55 | X post with the Fire Watch Blink → wallet signs 1 USDC → Telegram alert arrives | "Traders watch a market for one USDC, paid and checked on-chain." |
| 2:55–3:00 | Pricing strip: venue desk suggested OI cap; end card with the URL | "For venues: the OI cap that keeps the spark above a million dollars." |

### 8.3 Judge-proof checklist

| Criterion | Proof a judge can click |
|---|---|
| Usefulness | Named buyer on the landing; the suggested OI cap on every market page; HLP losses as the reason; the Vault desk page |
| Coingecko data at work | Every number in the Field guide links to its endpoint and response field; the README table; `/record` call ledger from `/key`; underlyings + exchange tickers + depth + on-chain pools all *drive the rating* (remove any one and the class changes; shown as a "without this source" toggle on the market page, PLAYBOOK N1) |
| Execution | Live site, `pnpm reproduce` reproduces the board, vitest on every formula, Playwright on the deployed URL at 1440/390, all states designed |
| Solana integration | Jupiter-measured firebreak, mainnet Blink payment (explorer link), daily memo roots verified in browser, Solana perp venues counted |
| Design & demo | Danger board + ignition staircase; 3:00 video; light + dark; mobile 390/375 without sideways scroll |
| **Numbers right** | Calibration MAE published; units and conventions stated (one-sided OI, the HL factor of 2 resolved); symbol folds listed; stale inputs grey out; scenario ranges on every rating |
| **Risk handled** | Assumptions table; v0.1 failure shown; book-driven cases marked outside the spot model; null forward results published; no trading for users; not financial advice; budget governor; no keys in the repo |
| Rules | Built from Dec 1 (all commits after); attribution next to data; nothing resembles the four Builder Kit recipes (no wallet PnL, no movers agent, no Buy/Watch/Avoid screener, no issuer comparison) |

### 8.4 Build plan (Dec 3 → Dec 15, IST)

| Day | Goal | Done when |
|---|---|---|
| **Dec 3** | Repo, workspace, `packages/sources` (cg/jup/hl clients with gate + cache), universe mapper with symbol folds, native/bridged classifier; **resolve the HL OI factor of 2** | `universe.json` lists ~30–40 markets with venue OI; convention written in METHODOLOGY |
| Dec 4 | `packages/model` (firebreak, fuel, spark, rating, cascade) with vitest; port the prototype; ladder sweeps on the VM | Board JSON computed locally matches the prototype within rounding |
| **Dec 5** | GCS + WIF + VM deploy; **freeze rating thresholds + PREREGISTRATION.md**; first memo (user signs funding); Loop A running | First root on mainnet; `/record` data exists |
| Dec 6 | Web shell: tokens, type, nav, footer, board (dial + slats) with real data; light/dark | Board live on a Vercel preview |
| Dec 7 | Market page (all sections), venue tables, fuel map, Solana firebreak table | WIF, POPCAT, JELLYJELLY pages complete |
| Dec 8 | Spark calculator: ignition chart, cascade staircase, controls, URL state, live Jupiter check | The calculator reproduces market-page numbers; the live check logs to Loop A |
| Dec 9 | Case files: scripts reproduce inputs (pool OHLCV λ, HL candles, Coingecko hourly), 4 case pages | `pnpm casefiles` regenerates all four from cached responses |
| Dec 10 | Fire Watch: Blink GET/POST, actions.json, Telegram bot, payment watcher; Dialect registration submitted | User's 1 USDC test subscription → alert received |
| Dec 11 | Docs (Field guide) with live worked examples; pricing; about; `/record` verify-in-browser | Every number on the board links to its endpoint |
| Dec 12 | All states, a11y (focus, contrast, reduced motion), 390/375 pass, Playwright on the deployed URL | No sideways scroll; Lighthouse a11y ≥ 95 |
| **Dec 13** | **Judge-agent loop** (domain judge as a venue risk lead, Coingecko judge, Solana judge, design judge, adversary on the numbers); fix | Scores table vs the brief's criteria |
| Dec 14 | README, screenshots, cover, demo recording (user VO or captions + licensed music); second judge round | Video ≤ 3:00 uploaded |
| **Dec 15** | Final data refresh, submission on Superteam Earn by **18:00 IST**; X posts (user) | Submitted; links checked logged-out |

### 8.5 Human tasks for the user (one list)

| # | Task | Exact amount / where | By |
|---|---|---|---|
| 1 | Create a free Jupiter API key at portal.jup.ag; put it in `hackathons/60-long-tail/.env.local` as `JUPITER_API_KEY` | $0 (free 1 rps) | Dec 3 |
| 2 | Create a free Helius RPC key (helius.dev) → `HELIUS_RPC_URL` | $0 | Dec 3 |
| 3 | Approve GCP resources in the usual project: e2-micro VM (us-central1, free tier), bucket `tinderbox-board`, Secret Manager (2 secrets), WIF provider for the new Vercel project; budget alert at $1 | $0 expected | Dec 4 |
| 4 | Give the treasury address (your own wallet's public key); create its USDC token account if missing | 0.00204 SOL ≈ $0.15 | Dec 5 |
| 5 | Fund the **lookout** key (I generate it on the VM into Secret Manager and give you the public key) | **0.03 SOL ≈ $2.20** at $73 | Dec 5 |
| 6 | Sign one test Fire Watch subscription from your wallet via the Blink | **1 USDC** (to your own treasury, net $0) + <$0.01 fee | Dec 10 |
| 7 | Create a Telegram bot with @BotFather; paste the token into Secret Manager (or `.env.local` for me to move) | $0 | Dec 9 |
| 8 | Submit the Blink to the Dialect Blinks registry (dial.to) so it unfurls on X | $0 | Dec 10 |
| 9 | Create the Vercel project (Hobby; the spend cap stays $1) and connect the repo | $0 | Dec 6 |
| 10 | Confirm a Coingecko budget split: **Tinderbox ≤ 90k calls/month** of the shared 500k | — | Dec 3 |
| 11 | Record the demo voiceover (3 min) or approve captions + licensed music | — | Dec 14 |
| 12 | Build-in-public posts on X tagging @coingecko_api and @superteam (drafts provided); submit on Superteam Earn | — | Dec 6, 10, 15 |

**Total real spend: ≈ $2.35 in SOL + a 1 USDC round trip to yourself.** Needs your OK on Dec 5 per the mainnet rule.

---

## 9. Riskiest assumptions (and the fix planned for each)

1. **Leverage mix, hedged share and entry window are assumed.** These drive the fuel map, and k moves about ×2 between Cautious and Hot. *Fix:* three scenarios on every rating, the range bar, case-file calibration, and a skew check against Binance's public long/short ratios. The assumptions page says plainly that this is a model of the fuel, not a reading of it.
2. **CEX depth beyond ±2% is extrapolated** (√ central). *Fix:* calibrate the exponent on HL `l2Book` (wide, `nSigFigs: 3`) daily; show e on the page; Solana-only mode needs no extrapolation.
3. **Cross-venue transmission.** We sum depth across arbitrage-linked venues, but in fast squeezes arbitrage lags (POPCAT's perp ran 20% over spot). *Fix:* book spark as a second line; book-driven cases scored separately; the limits page says the spot model is blind to book-only manipulation on non-HL venues.
4. **The Hyperliquid OI factor of 2** (Coingecko vs HL API). If chosen wrong, HL fuel is 2× off. *Fix:* resolved Day 1 against the HL UI and `clearinghouseState`; we use underlyings (all venues) for the rating and HL figures only in the venue table.
5. **Mapping errors** (`1000bonk`, `kBONK` with `coin_id: null`, bridged mints). *Fix:* a fold table with tests, native/bridged classifier, every fold shown on the market page.
6. **Jupiter keyless retirement / 1 rps.** *Fix:* free key (task 1); 20-minute sweeps; stale-greying; pool-reserve fallback with its published error.
7. **Case-file figures conflict** (JELLYJELLY short $4.08M / $6M / $8M). *Fix:* show every source and run the model at each; never pick the flattering one.
8. **Forward test power is low** (10 days, few flare-ups). *Fix:* pre-register, publish the null result, and frame the record as "running", not as proof.
9. **Shared Coingecko budget.** *Fix:* ≤ 90k plan, `/key` governor, response cache.
10. **Thresholds look tuned.** *Fix:* frozen Dec 5 in a memo before scoring; any later change creates a v2 shown side by side (R8).

---

## 10. Sources

- Coingecko API docs: `/derivatives/underlyings` (docs.coingecko.com/reference/derivatives-underlyings); spike outputs in `spikes/raw/`.
- Hyperliquid docs: oracle (hyperliquid.gitbook.io/hyperliquid-docs/hypercore/oracle), liquidations (…/trading/liquidations).
- JELLYJELLY: theblock.co/post/348314; cointelegraph.com/features/timeline-jelly-token-exploit-hyperliquid; decrypt.co/311713; coinmarketcap.com/academy/article/hyperliquid-delists-jellyjelly-perpetual-futures-after-dollar12-million-market-manipulation.
- POPCAT: cointelegraph.com/news/hyperliquid-hlp-popcat-attack-3m-wipeout; finance.yahoo.com/news/hyperliquid-hit-third-market-manipulation-113215395.html.
- FARTCOIN: coindesk.com/markets/2026/04/09/someone-tried-to-manipulate-fartcoin-s-price-with-a-usd145-million-long-it-crashed-50.
- Drift → Velocity: thedefiant.io/news/defi/drift-protocol-rebrands-to-velocity-dex-ahead-of-relaunch; defillama.com/protocol/velocity.
- Jupiter API keys and limits: developers.jup.ag/docs/portal/rate-limit; dev.jup.ag/portal/migrate-from-lite-api.
- CFTC position limits: cftc.gov/LawRegulation/FederalRegister/finalrules/2020-25332.html. Mango: cointelegraph.com/news/how-low-liquidity-led-to-mango-markets-losing-over-116-million.
