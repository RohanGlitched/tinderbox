# Tinderbox progress

Last updated: 2026-12-02, end of phase 1 (about 10:40 UTC).

## Done (phase 1)

**Data clients** (`src/lib/sources/`), all server-only, with a disk cache, backoff that honours Retry-After, and a per-call ledger (`data/store/ledger/{day}.jsonl`):
- Coingecko Pro: gated at 2 in flight, 350 ms spacing and 90 a minute.
- Jupiter: keyless lite-api at 0.45 rps, switching to the keyed API at 0.9 rps once `JUPITER_API_KEY` is set.
- Hyperliquid info, and Solana RPC (mainnet reads, devnet writes).

**Storage** (`src/lib/store/`): one `Store` interface. `LocalStore` writes to `data/store/`. `GcsStore` is a stub that throws, to be filled in phase 2. `STORE=gcs` switches between them.

**Universe** (`worker/scan.ts`):
- Coingecko derivatives underlyings → coin → Solana mint → native check → pools ≥ $50k. That gives 29 rated markets today, with exclusions listed with reasons.
- Contract-multiplier folds: 1000BONK and kBONK fold into BONK, and every fold is listed.
- Hyperliquid OI convention measured: the HL API reports 1.991× what Coingecko reports (median of 174, p10–p90 about 1.99–2.01). We use Coingecko's one-sided figures everywhere; the two-sided case is an ablation.

**Firebreak**: `worker/ladders.ts` runs 16 Jupiter quotes per token ($100 → $1M, both sides). Saturation is handled: a no-route rung caps the Solana leg instead of extrapolating it.

**Model v1** (`src/lib/model/model.ts`, pure functions, 10 vitest tests):
- Fuel L(x) is volume-weighted entries over a 14-day hourly chart, truncated to each venue's leverage cap, with a 1% brink.
- Firebreak F(x) is the oracle-venue ±2% depth extrapolated by (x/2%)^e, plus the Jupiter marginal curve.
- Spark@Q, ignition k, the cascade, and three scenarios (Cautious, Central, Hot).
- Classes are frozen at 0.5 / 1.5 / 4 / 10. The Extreme override is narrowed to Solana-only firebreaks.
- Suggested OI cap = OI × 1.5 ÷ k.
- Book spark for Hyperliquid markets.

**Rater** (`worker/rate.ts`):
- Writes the board, the market files and a timestamped board history, with a Merkle root over canonical JSON.
- `npm run reproduce` recomputes every market and the root from stored data: 174/174 checks match and the root matches.

**Calibration Loop A**: reserve math (all pools as one constant-product pool, 0.25% fee) against live Jupiter quotes, on every sweep, logged to `data/store/calibration/log.jsonl`.

**Case files** (`worker/casefiles.ts` and `src/lib/cases.ts`):
- JELLYJELLY, POPCAT, FARTCOIN and Mango, each with every figure cited and conflicts listed. Citations were checked by a separate reader, and corrections were applied.
- Back-test inputs: Kyle's λ from GeckoTerminal minute bars between T−48 h and T−24 h, and pool volume coverage. CEX depth at T−24 h is labelled an estimate.

**Site** (Next 15, plain CSS tokens, light and dark, 390 px with no sideways scroll):
- Pages: the landing page with the Danger board, a page per market, the spark calculator with the cascade staircase and a live Jupiter check, case files, the record (roots with in-browser verification, pre-registration, calibration, call ledger), a five-tab field guide (rating, model with a live worked example, data with exact endpoints, API with a computed sample, limits and changelog), Fire Watch, pricing, about, and a not-found page.
- API: `/api/v1/board`, `/api/v1/market/[coin]`, `/api/v1/spark`, `/api/v1/record` and `/api/jupcheck`.
- Solana Actions: `/actions.json` and `/api/actions/watch` (GET card; POST builds a devnet transaction with compute budget + ATA-idempotent + `transferChecked` 1 USDC + Memo). The POST is tested: it refuses cleanly when the payer has no devnet USDC.
- Daily commit worker (`worker/commit.ts`): devnet only. Keys are kept under `%USERPROFILE%\.long-tail\tinderbox\`. It archives the board leaves so the root can be verified in the browser.

**Build and screenshots**: the production build passes. Screenshots are in `shots/` at 1440 and 390, light and dark, for 9 pages (36 files). `npm run shots` checks for sideways scroll and console errors on every page, and the last run was clean apart from the docs model table, which was fixed after it.

## Today's board (2026-12-02 09:50 UTC; scan 09:48, Jupiter ladders 09:31–09:49)

Danger today: **Extreme**, FIGHT ▲ short squeeze.
- Leveraged OI is $179.6M. Q is $18.0M, reached at +4.3%.
- Spark@Q is $131k ($126k oracle venues, $5.1k Solana), so k = 137.
- Counts: Extreme 7, Very High 9, High 6, Moderate 6, Low 1.
- FIGHT stays Extreme on the ten scanned venues alone (k about 30).

Calibration over 29 token sweeps (1 sweep hour):
- Mean absolute error 5.90 pp up to $250k, 23.07 pp including $1M.
- By pool type: constant product 1.47 pp (n=156, bias +0.27), concentrated 8.73, DLMM 12.01, other 6.83.

## Coingecko calls

- Tinderbox ledger: 254 calls on Dec 2 from 09:26 UTC, plus 1 `/key` call. The research spikes before that made about 85 calls (83 saved responses in `spikes/raw/`).
- `/key` at 09:26 UTC: 878 calls this month on the shared key (all four entries), 499,122 remaining.
- Tinderbox budget: ≤ 90,000 a month.

## Decisions

- **Single package, not a pnpm workspace.** pnpm is not installed. Scripts mirror the spec.
- **Coingecko one-sided OI everywhere.** HL's API figure is about 2×; this is shown as an ablation.
- **Extreme override narrowed.** The literal rule (spark < $100k and Q ≥ $1M) rated every CEX-listed micro-cap Extreme. It now applies only when oracle-venue depth on that side is under $10k. Logged in the changelog.
- **OI cap from k, not from "Spark ≥ $1M".** Spark@Q does not depend on OI, so the spec's definition has no solution. The cap is OI × 1.5 ÷ k.
- **Case CEX depth is one uniform estimate** (today's depth/volume ratio × volume at T−24 h), labelled as such. An earlier claim that JELLY had no CEX spot was removed.
- **Raw spike dumps are not committed.** They are bulky, and they are raw API responses. The scripts are kept.

## Open questions and known caveats

- FIGHT and STONK aggregate OI is 4.5× and 13.8× the ten scanned venues: Coingecko counts venues we don't scan. Shown as the "Only the ten venues we scan" ablation.
- The STONK pool reserve ($348M on stonkfun) looks wrong in the source data.
- SOL rates Very High because the hedged share is the same for every token. Majors carry far more basis OI.
- The oracle-venue set is Hyperliquid's, even for markets not on Hyperliquid.
- Aggregate funding units from Coingecko don't match the venue figures (−0.58% vs +0.09% for FIGHT). Funding is shown as wind only, never rated.

## How to run

```
npm ci
cp .env.example .env.local      # fill COINGECKO_API_KEY etc. (names only in the example)
npm run scan && npm run ladders && npm run rate   # ~4 min, ~250 Coingecko calls, ~470 Jupiter quotes
npm run casefiles                                  # case back-test inputs
npm run reproduce                                  # recompute board + root from stored data
npm test && npm run typecheck && npm run build
npm start                                          # :3104 (never build while dev runs)
npm run shots                                      # needs npm start; writes shots/
npm run commit:devnet                              # needs devnet SOL on the lookout key
```

## Human tasks

1. Fund the devnet lookout `6F8ciQYZsxN6jjsXokVya6RjLJmSXn2SGXLpSWMSy2Hk` at faucet.solana.com (the RPC faucet returns 410). Then run `npm run commit:devnet`.
2. Get devnet USDC (Circle faucet, mint `Gh9ZwEmdLJ8DscKNTkTqPbNwLNNBjuSzaG9Vp2KGtKJr`) into a test wallet to try the Blink end to end.
3. Jupiter API key (free tier) → `JUPITER_API_KEY`.
4. Helius free RPC → `SOLANA_RPC_MAINNET`.
5. A GCP bucket and workload identity for `GcsStore`.
6. A Telegram bot token (BotFather).
7. A Vercel project, then Dialect Blinks registry registration for the X unfurl.
8. Agree the Coingecko split across the four entries (Tinderbox ≤ 90k a month).
9. Optionally, a public contact email (`NEXT_PUBLIC_CONTACT_EMAIL`) for the desk tiers.

## Phase 2

1. Fill in `GcsStore` and run the worker loop on a VM: underlyings every 5 minutes, tickers every 15, depth and ladders every 2 hours, rate after each, and the daily commit.
2. Freeze the pre-registration on Dec 5 00:00 UTC (file + memo). Then the flare-up detector and forward-test scoring (counts, base rates, Brier).
3. Loop B: drift of stored ladders against fresh quotes over time.
4. A Telegram watcher and the payment checker (`getSignaturesForAddress` on the treasury ATA, finalized only), plus subscription lookup on /watch.
5. Depth for venues beyond the oracle set, and a decision on whether aggregate OI from unscanned venues should count.
6. A per-token hedged share (at least for majors), and per-venue market pages (`/m/[coin]/[venue]`).
7. The judge-agent loop on the live site. Then README screens, the demo video, and mainnet (with an estimate and the user's OK first).

## Main session Q

Backend agent: I created only `src/app/api/v1/watch/route.ts` (plus src/lib, worker, scripts, data, docs); I did not create or change boardData.ts, fmt.ts, ui.tsx, bits.tsx, any other component or globals.css, and I have staged nothing. Pages and components are left alone from now on.
