![Tinderbox: fire-danger ratings for perps on Solana tokens](docs/cover.png) [![live board](https://img.shields.io/endpoint?url=https%3A%2F%2Ftinderbox-six.vercel.app%2Fapi%2Fv1%2Fbadge)](https://tinderbox-six.vercel.app/api/v1/board)

**Tinderbox** rates every perpetual futures market on a Solana-native token the way a fire service rates a forest: how much leveraged open interest is waiting to be force-closed (the fuel), how much spot has to trade to move the price there (the firebreak), and how many dollars of liquidations one dollar of spot sets off (the ignition, k).

Live: **https://tinderbox-six.vercel.app** · numbers refresh every few minutes, see `/api/v1/board` and `/api/v1/health`. Long Tail hackathon (Coingecko × Superteam), Trading and Financial Markets track.

## Judge in 90 seconds

1. **Demo video:** _(link goes here when the video is published; none yet)_
2. **Open the live board** (https://tinderbox-six.vercel.app): the first screen is the most dangerous market today, as one sentence ("about $X of spot selling puts $Y of leveraged longs inside the liquidation range") with the class, the worse side and which firebreak set it (spot books, perp books, or the index that triggers liquidations).
3. **Open one market** (try FIGHT or SOON): fuel, firebreak, the Cautious-to-Hot range, the sensitivity table that marks where the class flips, the OI cap with its band, and the caveats the sanity gate raised.
4. **Check it yourself, no install (10 seconds):** open `/record` and press **Verify** on the newest seal: your browser recomputes the Merkle root from the archived ratings and compares it with the devnet memo. For the full recomputation from raw inputs: `npm ci && npm run reproduce` (about a minute) recomputes the sealed board from raw inputs: it must end with `0 differences` and `MATCH`. The root is in a devnet memo (the record page shows the signature).
5. **Read the record:** the forward test is pre-registered and frozen in devnet memos before scoring starts on Dec 5 (the original, and addenda 1 to 6; addendum 6 is model v1.7, the model for the whole scored period). Nothing here is a forecast: the result will be published whatever it shows.
6. **Solana-native:** Jupiter quote ladders measure the firebreak; Jupiter Perps open interest is read on mainnet (read-only) and `/api/v1/position?wallet=…` turns a wallet's open Jupiter Perps positions into "this much spot would reach your liquidation"; Fire Watch is a Solana Action with Discord and Slack webhooks and an Atom feed (`/api/v1/feed`).
7. **The honest case:** `docs/CASE-FIGHT-2026-12-03.md`, also served by `/api/v1/case?slug=fight-2026-12-03` live and from a fresh clone (the case data ships in `data/store/cases`): today's FIGHT flush, including that the one board on chain before it rated the wrong side.
8. **Prices and positions:** `/api/v1/tick?coin=SOL` (a fresh price per market, edge-cached 10 s, no Coingecko calls); `/api/v1/position` without a wallet returns a live example wallet with an open Jupiter Perps position.
9. **A verified Fire Watch payment (devnet):** [5obP6KDW…RUNW8 in Solana Explorer](https://explorer.solana.com/tx/5obP6KDWMqVtvTHBYYfgagfHb32HreHa8Ni5KetYRGPyMQSh4NedeafgqAp59HiQeEHPXNpDW8reiBkoWrhRUNW8?cluster=devnet): 1 test-USDC to the treasury with the memo for FIGHT, finalized and picked up by the payment checker (it shows as the last verified payment on `/api/v1/watch`). It uses a Tinderbox test mint on devnet, not real USDC.

**The sealed board in this repository (3 Dec 2026, 18:17 UTC, model v1.7): 27 markets rated (6 Extreme, 3 Very High, 4 High, 13 Moderate, 1 Low) and 2 Cannot rate (traced OI under 25% of the total).** Root `c20ef1e2…`, committed on devnet after the fact. The Danger-today market is FIGHT: about $78k (range $66k to $147k) of spot selling puts $2.6M of leveraged longs inside the liquidation range. BTC and ETH are rated beside the board as reference anchors, outside the ranking (BTC Moderate, k 1.26; ETH High, k 1.54): even the deepest markets do not rate Low. These figures are a snapshot; the live site moves with the market (the badge above shows the live board's age), and `npm run reproduce` recomputes this snapshot, not the live board.

## Screenshots

| | |
|---|---|
| ![Board](docs/img/board.png) | ![A market](docs/img/market.png) |
| The board: every market as a tile, sized by open interest, coloured by class. | One market: fuel, firebreak, spark, ignition, and the caveats the sanity gate raised. |
| ![Record](docs/img/record.png) | ![Fire Watch](docs/img/watch.png) |
| The record: daily Merkle roots in devnet memos, the pre-registered forward test and its addenda. | Fire Watch: a Solana Action that takes 1 USDC and a memo, verified from finalized payments. |

_The cover and these four screenshots show the sealed snapshot in this repository: the board of 3 Dec 2026, 18:17 UTC, model v1.7, root `c20ef1e2…` (27 rated: 6 Extreme, 3 Very High, 4 High, 13 Moderate, 1 Low). The live site moves with the market._

## Try it (no keys needed)

```
npm ci
npm run reproduce            # recomputes the sealed board, rebuilding every market from its raw inputs, and its Merkle root
npm run build && npm start   # http://localhost:3104, reads the sealed snapshot
```

`npm run reproduce` should end with `0 differences` and `MATCH`. A live read needs no key either: `curl https://tinderbox-six.vercel.app/api/v1/board`.

A fresh scan needs a Coingecko key in `.env.local` (names in `.env.example`): `npm run scan && npm run ladders && npm run rate`. The hosted worker (`worker/daemon.ts`, a systemd unit on a small VM) runs the same jobs on a schedule and writes to a private Google Cloud Storage bucket that the site reads. It uses no keys: the VM uses its service account and Vercel uses workload identity federation. A maintainer refreshes the sealed snapshot with `npm run seal`.

## How Coingecko is used

| Endpoint | Drives | Cadence (hosted worker) |
|---|---|---|
| `/derivatives/underlyings` | Fuel: aggregate one-sided OI, OI change, funding, and the live price used as the reference | 5 min |
| `/derivatives/exchanges/{id}?include_tickers=all` | Fuel by venue (13 venues: Binance, Bybit, OKX, Hyperliquid, Bitget, Gate, MEXC, KuCoin Futures, Aster, Bitunix, Pacifica, Phoenix, Backpack; Jupiter Perps is read on chain); the traced OI the rating uses, and each venue's last and index price for the reference-price median | 15 min |
| `/coins/{id}/tickers?depth=true` | Spot firebreak: ±2% cost to move on every usable USD-stable book, de-duplicated and weighted by exchange | 2 h |
| `/exchanges` | Exchange trust scores that weight those books | daily |
| `/onchain/networks/solana/tokens/{mint}/pools` | Solana pools: universe filter and the reserve-math calibration | 2 h |
| `/onchain/networks/{network}/tokens/{address}/pools` | Off-Solana DEX constituents of Binance's and Bybit's indexes (PancakeSwap v3 on BSC for SOON), priced as constant-product pools | 2 h, only where an index has a DEX leg |
| `/coins/{id}/market_chart?days=14` | Entry prices and volume weights for the fuel map | 2 h |
| `/coins/list?include_platform=true`, `/coins/{id}` | Coin → Solana mint, native or bridged | daily, weekly |
| `/onchain/…/pools/{pool}/ohlcv/minute`, `/market_chart/range` | Case files: Kyle's λ and spot paths around each event | once |
| `/key` | The spend meter, shown on `/api/v1/health` and the record page | hourly |

In steady state the worker uses about 2,250 Coingecko calls a day, inside a hard cap of 2,600 a day enforced in code (`CG_DAILY_CAP`); `/api/v1/health` shows today's count against the cap. All calls are server-side, gated under 100 a minute, cached, and logged per call. Every response and page carries the attribution: Data provided by Coingecko; on-chain data provided by GeckoTerminal. Tinderbox serves computed ratings and the inputs needed to recompute them; it does not mirror Coingecko endpoints.

Public exchange APIs (no keys) add what Coingecko does not: the perp order books where liquidations execute (Gate, Bitget, Binance, Bybit; Hyperliquid's own book), each venue's index constituents, and long/short positioning. Binance and Bybit refuse US cloud addresses, so the VM keeps the last value read from a machine that can reach them and never guesses.

## How Solana is used

- **The firebreak is measured on Solana.** Jupiter quote ladders from $100 to $1M in both directions give the cost of moving each token on Solana DEXs. Reserve math is the fallback, and it is calibrated against the quotes on every sweep: in the sealed snapshot, over 6 sweeps (148 token-hour entries), the mean error against Jupiter quotes up to $250k is 6.6 pp (22.0 pp when the $1M rung is included). The live figures are on `/record#calibration` and in `calibration.summary`, and move with every sweep; the README does not copy them by hand. The numbers are published, not tuned; `calibration.byHour` has the table.
- **Solana perp venues** (Pacifica, Phoenix, Backpack) are counted in the fuel and shown as their own column (`slat.solanaPerp`).
- **Jupiter Perps** (program `PERPHjGBq…`, mainnet, read-only RPC) is a fuel source for SOL and the basis of `/api/v1/position`; nothing is ever signed or sent on mainnet. Convention: it is counted as (long + short) / 2, the one-sided figure every exchange row uses (SOL: $34.9M long and $6.07M short count as $20.5M), and the rated side's own on-chain figure is shown beside it (`solanaFuel.jupiter`). **Drift** (program `dRiftyHA3…`) is read on chain the same way (`PerpMarket` accounts, decode verified by Drift's own accounting identity) and counted as a Solana-native venue; every market shows how much of its open interest sits on Solana-native perps and how much is offshore (`solanaFuel.split`). **Fire Watch is a Solana Action.** `/api/actions/watch` returns a rating card; signing it pays 1 USDC with a memo naming the market. One real devnet payment with a test mint has been verified end to end from finalized transactions (see `/watch` and `scripts/watch-e2e.ts`). Alerts go to Discord and Slack webhooks (validated, rate-limited) and to an Atom/RSS feed per market; Telegram is off until a bot token is set. Devnet during the build.
- **Daily commitment.** Each board is hashed into a Merkle root and written in an SPL Memo, so a rating can't be changed after the fact. The pre-registration and its addenda are hashed into memos the same way. The record page recomputes the root in your browser. Devnet during the build.

## Going to mainnet

Everything stays on devnet until one environment variable changes: `SOLANA_CLUSTER=devnet` (default) or `SOLANA_CLUSTER=mainnet-beta`. From that one value the code derives:

- **RPC:** `SOLANA_RPC_DEVNET` or `SOLANA_RPC_MAINNET` (public endpoints by default).
- **USDC mint:** the real USDC mint on mainnet-beta; on devnet `USDC_MINT_DEVNET` or the Circle devnet mint.
- **Treasury token account:** the associated token account of `TREASURY_WALLET` for that mint (Fire Watch payments are verified there, finalized only).
- **Memo commits:** the daily Merkle root and the pre-registration memos are signed with `lookout-<cluster>.json` (outside the repo), after the cluster's genesis hash is checked, and the stored commit records its cluster.
- **Explorer links** and the Blink's `X-Blockchain-Ids` header.

To switch: set `SOLANA_CLUSTER=mainnet-beta` and `TREASURY_WALLET=<your mainnet wallet>` on the worker VM and on Vercel, fund `lookout-mainnet-beta.json` with a little SOL for fees, restart the worker. Nothing has been sent on mainnet in this build.

## Method in one paragraph

Leveraged OI = traced OI × (1 − hedged share), skewed by measured long/short positioning where a public source exists. Positions open in proportion to volume over the last week and liquidate at 1/(2L) away from today's live price. Q is 10% of leveraged OI, and Spark@Q is the spot needed to reach the move that liquidates Q. k = Q ÷ Spark@Q, taken on the worst of three firebreaks (an index measured on under 80% of its weight is a lower bound and never sets the rating; k is printed with an interval over the reference-price window and the sensitivity rows) (spot books plus Jupiter; the perp books of the venues we read; the index that liquidations trigger off, built from the constituent exchanges and, for Binance Alpha, the Solana pools) and on the worse side: Low < 0.5 ≤ Moderate < 1.5 ≤ High < 4 ≤ Very High < 10 ≤ Extreme. Every rating shows the Cautious-to-Hot range, a sensitivity table that marks where the class flips, and the caveats the sanity gate raised. A market whose traced OI is under 25% of the total is Cannot rate. See `docs/MODEL-V1.7.md` for the model (earlier: `MODEL-V1.6.md`, `MODEL-V1.5.md`, `MODEL-V1.4.md`), `docs/NUMBERS-AUDIT.md` for how the numbers were checked against the exchanges, and `docs/RETROSPECTIVE.md` for the (descriptive, modest) retrospective result.

## Repository

- `worker/`: the scheduler (`daemon.ts`), the data jobs (`pipeline.ts`, `micro.ts`, `ladders.ts`), the rater, the daily devnet commit, forward-test scoring (`forward.ts`), the Fire Watch payment checker (`watch.ts`) and the case back-tests.
- `deploy/vm/`: the systemd unit and the deploy script for the worker.
- `docs/PREREGISTRATION.md` and `PREREGISTRATION-ADDENDUM-1.md`, `-2.md`, `-3.md`, `-4.md`: the forward test, frozen before scoring, with the model changes that came after; their SHA-256 hashes are in devnet memos (see the record page).
- `docs/MODEL-V1.7.md`, `MODEL-V1.6.md`, `LIQ-CHECK.md` (realised liquidations against the model), `MODEL-V1.5.md`, `MODEL-V1.4.md`, `MODEL-V1.3.md`, `CASE-FIGHT-2026-12-03.md`, `NUMBERS-AUDIT.md`, `RETROSPECTIVE.md`, `HL-OI-CONVENTION.md`: the model, its checks and the open questions.
- `src/lib/model/`: the pure model, shared by the worker, the API and the browser. `src/lib/gate.ts`: the sanity gate.
- `src/app/`: the site and the API (`/api/v1/board`, `market/[coin]`, `spark`, `record`, `forward`, `watch`, `health`).
- `data/store/`: the sealed snapshot (raw inputs, Jupiter curves, ratings, leaves, record files) that `npm run reproduce` checks.
- `scripts/`: reproduce, seal, numbers audit, book check, retrospective, Fire Watch end-to-end, screenshots.

Ratings are a model of fragility, not a forecast or financial advice.

## Data terms

Market data is provided by Coingecko and on-chain data by GeckoTerminal. Tinderbox serves computed ratings and the inputs needed to recompute them, with attribution in every API response and page (`terms` in the JSON). It does not mirror or resell Coingecko endpoints; reuse of the ratings must keep the attribution. Exchange and Jupiter data come from public, keyless endpoints.

API: every `/api/v1` response is cached at the edge and sent with `x-tinderbox-quota: edge-cached, no quota`. There is no key and no per-client limit; cache on your side for at least the response's `s-maxage`.
