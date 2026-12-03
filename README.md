![Tinderbox: fire-danger ratings for perps on Solana tokens](docs/cover.png)

**Tinderbox** rates every perpetual futures market on a Solana-native token the way a fire service rates a forest: how much leveraged open interest is waiting to be force-closed (the fuel), how much spot has to trade to move the price there (the firebreak), and how many dollars of liquidations one dollar of spot sets off (the ignition, k).

Live: **https://tinderbox-six.vercel.app** · numbers refresh every few minutes, see `/api/v1/board` and `/api/v1/health`. Long Tail hackathon (Coingecko × Superteam), Trading and Financial Markets track.

**The sealed board in this repository (3 Dec 2026, 11:21 UTC, model v1.3): 30 markets rated, 2 Extreme, 5 Very High, 3 High, 8 Moderate, 12 Low.** The top market is FIGHT on the sell side: $174k of spot selling would trigger $4.3M of long liquidations. These figures are a snapshot; the live site moves with the market, and `npm run reproduce` recomputes this snapshot, not the live board.

## Screenshots

| | |
|---|---|
| ![Board](docs/img/board.png) | ![A market](docs/img/market.png) |
| The board: every market as a tile, sized by open interest, coloured by class. | One market: fuel, firebreak, spark, ignition, and the caveats the sanity gate raised. |
| ![Record](docs/img/record.png) | ![Fire Watch](docs/img/watch.png) |
| The record: daily Merkle roots in devnet memos, the pre-registered forward test and its addenda. | Fire Watch: a Solana Action that takes 1 USDC and a memo, verified from finalized payments. |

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
| `/derivatives/exchanges/{id}?include_tickers=all` | Fuel by venue (Binance, Bybit, OKX, Hyperliquid, Bitget, Gate, MEXC, Pacifica, Phoenix, Backpack); this is the traced OI the rating uses | 15 min |
| `/coins/{id}/tickers?depth=true` | Spot firebreak: ±2% cost to move on every usable USD-stable book, de-duplicated and weighted by exchange | 2 h |
| `/exchanges` | Exchange trust scores that weight those books | daily |
| `/onchain/networks/solana/tokens/{mint}/pools` | Solana pools: universe filter and the reserve-math calibration | 2 h |
| `/coins/{id}/market_chart?days=14` | Entry prices and volume weights for the fuel map | 2 h |
| `/coins/list?include_platform=true`, `/coins/{id}` | Coin → Solana mint, native or bridged | daily, weekly |
| `/onchain/…/pools/{pool}/ohlcv/minute`, `/market_chart/range` | Case files: Kyle's λ and spot paths around each event | once |
| `/key` | The spend meter, shown on `/api/v1/health` and the record page | hourly |

In steady state the worker uses about 2,250 Coingecko calls a day, inside a hard cap of 2,600 a day enforced in code (`CG_DAILY_CAP`); `/api/v1/health` shows today's count against the cap. All calls are server-side, gated under 100 a minute, cached, and logged per call. Every response and page carries the attribution: Data provided by Coingecko; on-chain data provided by GeckoTerminal. Tinderbox serves computed ratings and the inputs needed to recompute them; it does not mirror Coingecko endpoints.

Public exchange APIs (no keys) add what Coingecko does not: the perp order books where liquidations execute (Gate, Bitget, Binance, Bybit; Hyperliquid's own book), each venue's index constituents, and long/short positioning. Binance and Bybit refuse US cloud addresses, so the VM keeps the last value read from a machine that can reach them and never guesses.

## How Solana is used

- **The firebreak is measured on Solana.** Jupiter quote ladders from $100 to $1M in both directions give the cost of moving each token on Solana DEXs. Reserve math is the fallback, and it is calibrated against the quotes on every sweep: about 1.5 pp mean error on constant-product pools and 11 to 14 pp on concentrated and bin pools (one sweep hour so far; the number is published, not tuned).
- **Solana perp venues** (Pacifica, Phoenix, Backpack) are counted in the fuel and shown as their own column (`slat.solanaPerp`).
- **Fire Watch is a Solana Action.** `/api/actions/watch` returns a rating card; signing it pays 1 USDC with a memo naming the market. One real devnet payment with a test mint has been verified end to end from finalized transactions (see `/watch` and `scripts/watch-e2e.ts`). Telegram alerts are off until a bot token is set. Devnet during the build.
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

Leveraged OI = traced OI × (1 − hedged share), skewed by measured long/short positioning where a public source exists. Positions open in proportion to volume over the last week and liquidate at 1/(2L) away from today's live price. Q is 10% of leveraged OI, and Spark@Q is the spot needed to reach the move that liquidates Q. k = Q ÷ Spark@Q, taken on the worse of two firebreaks (spot books plus Jupiter, or the perp books of the venues we read) and on the worse side: Low < 0.5 ≤ Moderate < 1.5 ≤ High < 4 ≤ Very High < 10 ≤ Extreme. Every rating shows the Cautious-to-Hot range, a sensitivity table that marks where the class flips, and the caveats the sanity gate raised. See `docs/MODEL-V1.3.md` for the model, `docs/NUMBERS-AUDIT.md` for how the numbers were checked against the exchanges, and `docs/RETROSPECTIVE.md` for the (descriptive, modest) retrospective result.

## Repository

- `worker/`: the scheduler (`daemon.ts`), the data jobs (`pipeline.ts`, `micro.ts`, `ladders.ts`), the rater, the daily devnet commit, forward-test scoring (`forward.ts`), the Fire Watch payment checker (`watch.ts`) and the case back-tests.
- `deploy/vm/`: the systemd unit and the deploy script for the worker.
- `docs/PREREGISTRATION.md` and `PREREGISTRATION-ADDENDUM-1.md`, `-2.md`: the forward test, frozen before scoring, with the model changes that came after; their SHA-256 hashes are in devnet memos (see the record page).
- `docs/MODEL-V1.3.md`, `NUMBERS-AUDIT.md`, `RETROSPECTIVE.md`, `HL-OI-CONVENTION.md`: the model, its checks and the open questions.
- `src/lib/model/`: the pure model, shared by the worker, the API and the browser. `src/lib/gate.ts`: the sanity gate.
- `src/app/`: the site and the API (`/api/v1/board`, `market/[coin]`, `spark`, `record`, `forward`, `watch`, `health`).
- `data/store/`: the sealed snapshot (raw inputs, Jupiter curves, ratings, leaves, record files) that `npm run reproduce` checks.
- `scripts/`: reproduce, seal, numbers audit, book check, retrospective, Fire Watch end-to-end, screenshots.

Ratings are a model of fragility, not a forecast or financial advice.
