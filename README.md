![Tinderbox: fire-danger ratings for perps on Solana tokens](docs/cover.png)

**Tinderbox** rates every perpetual futures market on a Solana-native token the way a fire service rates a forest: how much leveraged open interest is waiting to be force-closed (the fuel), how much spot has to trade to move the price there (the firebreak), and how many dollars of liquidations one dollar of spot sets off (the ignition, k).

**Today, 2 Dec 2026 09:50 UTC: Extreme.** FIGHT short squeeze: $131k of spot buying would trigger $18M of short liquidations (k = 137). 29 markets rated: 7 Extreme, 9 Very High, 6 High, 6 Moderate, 1 Low.

Long Tail hackathon (Coingecko × Superteam), Trading and Financial Markets track.

## Try it

```
npm ci
npm run reproduce   # recompute today's board and its Merkle root from the stored inputs, no keys needed
npm run build && npm start   # http://localhost:3104, reads the stored snapshot
```

A fresh scan needs a Coingecko key in `.env.local` (see `.env.example`): `npm run scan && npm run ladders && npm run rate`. The hosted worker (`worker/daemon.ts`, a systemd unit on a small VM) does this on a schedule and writes to a private Google Cloud Storage bucket that the site reads, with no keys: the VM uses its service account and Vercel uses workload identity federation. The hosted worker (`worker/daemon.ts`, a systemd unit on a small VM) does this on a schedule and writes to a private Google Cloud Storage bucket that the site reads, with no keys: the VM uses its service account and Vercel uses workload identity federation.

## How Coingecko is used

| Endpoint | Drives | Cadence (hosted worker) |
|---|---|---|
| `/derivatives/underlyings` | Fuel: aggregate one-sided OI, OI change, funding per coin | 5 min |
| `/derivatives/exchanges/{id}?include_tickers=all` | Fuel by venue (Binance, Bybit, OKX, Hyperliquid, Bitget, Gate, MEXC, Pacifica, Phoenix, Backpack) | 15 min |
| `/coins/{id}/tickers?depth=true&exchange_ids=…` | Firebreak on the venues behind Hyperliquid's oracle (±2% cost to move) | 2 h |
| `/onchain/networks/solana/tokens/{mint}/pools` | Solana pools: universe filter and the reserve-math calibration | 2 h |
| `/coins/{id}/market_chart?days=14` | Entry prices and volume weights for the fuel map | 2 h |
| `/coins/list?include_platform=true`, `/coins/{id}` | Coin → Solana mint, native or bridged | daily, weekly |
| `/onchain/…/pools/{pool}/ohlcv/minute`, `/market_chart/range` | Case files: Kyle's λ and spot paths around each event | once |
| `/key` | The spend meter on the record page | hourly |

In steady state the worker uses about 2,250 calls a day, inside a hard cap of 2,600 a day that is enforced in code.

In steady state the worker uses about 2,250 calls a day, inside a hard cap of 2,600 a day that is enforced in code.

The cadences are for the hosted worker; during the build, scans run by hand. All calls are server-side, gated under 100 a minute, cached, and logged per call. A full scan of the universe costs about 250 calls. Every number on the site carries the attribution: Data provided by Coingecko; on-chain data provided by GeckoTerminal.

## How Solana is used

- **The firebreak is measured on Solana.** Jupiter quote ladders from $100 to $1M in both directions give the cost of moving each token on Solana DEXs. Reserve math is the fallback, and it is calibrated against the quotes on every sweep: 1.47 pp mean error on constant-product pools, and 8.7 to 12 pp on concentrated and bin pools.
- **Fire Watch is a Solana Action.** `/api/actions/watch` returns a rating card; signing it pays 1 USDC with a memo naming the market. This runs on devnet during the build.
- **Daily commitment.** Each board is hashed into a Merkle root and written in an SPL Memo, so a rating can't be changed after the fact. The record page recomputes the root in your browser. This also runs on devnet during the build.
- **Solana perp venues** (Pacifica, Phoenix, Backpack) are counted in the fuel.

## Method in one paragraph

Leveraged OI = OI × (1 − hedged share). Positions open in proportion to volume over the last week and liquidate at 1/(2L) away. Q is 10% of leveraged OI, and Spark@Q is the spot needed to reach the move that liquidates Q. k = Q ÷ Spark@Q, rated on the worse side: Low < 0.5 ≤ Moderate < 1.5 ≤ High < 4 ≤ Very High < 10 ≤ Extreme. Every rating shows the Cautious-to-Hot range. The full derivation, assumptions, data endpoints and limits are in the field guide (`/docs`), and the first prototype's failure is written up there too.

## Repository

- `worker/`: the scheduler (`daemon.ts`), the data jobs (`pipeline.ts`, `ladders.ts`), the rater, the daily devnet commit, forward-test scoring (`forward.ts`), the Fire Watch payment checker (`watch.ts`) and the case back-tests.
- `deploy/vm/`: the systemd unit and the deploy script for the worker.
- `docs/PREREGISTRATION.md`: the forward test, frozen before scoring; its SHA-256 is in a devnet memo (see the record page).
- `docs/HL-OI-CONVENTION.md`: which Hyperliquid open-interest figure is one-sided, with the measurement.
- `src/lib/model/`: the pure model, shared by the worker, the API and the browser.
- `src/app/`: the site and the API.
- `data/store/`: today's stored inputs, curves, ratings, calibration log and case data.
- `scripts/`: reproduce, screenshots, cover and Coingecko usage.

Ratings are a model of fragility, not a forecast or financial advice.
