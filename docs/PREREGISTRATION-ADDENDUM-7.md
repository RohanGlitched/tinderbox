# Pre-registration addendum 7: model v1.8

Written Dec 3 2026, before the forward test starts (first scored board: Dec 5 00:05 UTC). The pre-registration (`docs/PREREGISTRATION.md`) and addenda 1 to 6 stand. This addendum supersedes addendum 6 on the model under test:
**boards from Dec 5 00:05 UTC are rated by model v1.8**. It changes **no event definition, horizon, threshold, baseline or scoring rule**: hard move M (8% in an hour), flare-up F, the directional events, the 24 h primary and 72 h
secondary horizons, the coverage rule, the groups, the day-clustered intervals (2,000 draws, seed 20261205), the float baselines and the Gate liquidation ground truth are as frozen. The class thresholds (0.5, 1.5, 4, 10), the scenarios, the fuel map,
the cascade, the index path, the reference price and the coverage floor (25%) are unchanged.

Nothing below was chosen from a scored outcome: no board has been scored. The reasons are the round 6 judge reports (`judging/R6-*.md`); the full description is `docs/MODEL-V1.8.md` and the measurements are `docs/LIQ-CHECK.md`
(both in the repository at the commit that carries this file). v1.8 is the model for the whole scored period: a later change is a further addendum with its own memo, and each leaf carries the model version in `v`.

## A. What changed in the model (v1.7 to v1.8)

1. **True median.** The headline of each market (`slat.worst`, and so the leaf's class, k, Q, spark and move) is the true median of the raw Central reads of the last 3 hours plus the current read (v1.7 took the lower median). An odd count takes the middle read; an even
   count takes the mean of the two middle reads, field by field. Everything else in the smoothing rule is as in addendum 6: one read per 15 minutes at most, 26 hours kept in `rating/hist/<coin>.json`, class hysteresis with a 10% margin at an edge,
   the worse side chosen by published class then by smoothed k, the per-scenario results raw. The published class, the class of the smoothed k (`medianCls`), the raw class (`rawCls`), whether hysteresis held the class (`held`) and the reason (`heldReason`) are exposed.
2. **Bybit open interest.** Bybit's own open interest is read as `singleOpenInterestValue` (one side, the aggregator's convention; 1.00 to 1.04 times the stored aggregator figure on the markets checked) and, for the markets the 15-minute job covers, replaces the aggregator's
   figure under the rule of addendum 6 (under 20 minutes old and within 0.6 to 1.6 of it). The 2.0x caveat of addendum 6 is withdrawn: it compared the two-sided field with the one-sided aggregate.
3. **Drift as a Solana-native venue.** Drift's open interest is read on Solana mainnet from the `PerpMarket` accounts of the Drift program (`dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH`, read-only, every 30 minutes) and added to a market's venue rows (traced open
   interest) when the token has an active Drift perpetual, the decode is verified and the one-sided open interest is at least $10,000. One-sided open interest is the mean of the users' long and short base amounts times the market unit times Coingecko's price for the token.
   Verified means Drift's own accounting identity holds (long + short = with-AMM + with-LP) and the decoded name and market index agree with the account address; no external published figure exists. A market that fails either check is `unverified` and is not rated on.
   The venue row carries Drift's published leverage cap (from `margin_ratio_initial`). Drift is added to traced open interest only; the traced share stays capped at 100%.
4. **Jupiter Perps convention.** Stated, not changed: counted as (long + short) / 2; the rated side's exact on-chain figure is shown beside it (`solanaFuel.jupiter.ratedSideOi`, `kIfRatedSideCounted`).
5. **Display and payload fields** (no effect on k or the class): `slat.worst.smoothing.{rawCls, medianCls, held, heldReason, method}`, `slat.worst.range24h.{enough, minSpanH}`, `slat.v16.solanaFuel.{drift, split, jupiter.convention}`, `slat.freshness`, `/api/v1/health` `freshness`, the per-read
   inputs in `rating/hist` (traced and aggregate open interest, funding, price, spark, open interest by venue), `board.liqCheck.{bySide, concentration, windows5pct}` and the bootstrap intervals, the Fire Watch alert text (measured part first, the rest labelled modelled),
   alert hysteresis (30 minutes held, 6 hours before the same market alerts again unless the class is higher, never for a Cannot-rate market) and the review marks on logged alerts.
6. `MODEL_VERSION` is `v1.8`; the Merkle leaf's `v` is `v1.8`; no leaf field is added or removed.

Effect on the headline markets (the v1.7 column is the sealed board of Dec 3 18:17 UTC; the v1.8 column is the live board read for this freeze):

| Market | v1.7 (sealed Dec 3 18:17 UTC) | v1.8 (live board, Dec 3 19:24 UTC) | Cause |
|---|---|---|---|
| FIGHT | Extreme, k 34.2 | Extreme, k 35.9 | true median; Binance and Bybit own open interest in use |
| SOL | Moderate, k 1.18 | Moderate, k 1.28 | Drift ($25.8M one-sided, verified by the accounting identity) added to traced open interest |
| BTC (anchor) | Moderate, k 1.36 published (raw 1.52, High) | Moderate, k 1.56 smoothed, class held by hysteresis until k passes 1.65 | true median; the held class now comes with a reason (`held`, `heldReason`, `rawCls` on the anchor) |
| Drift-listed tokens | not counted | counted: SOL, WIF, FARTCOIN, PYTH, BONK, JUP, RAY, PUMP, JTO, KMNO | no class changed because of Drift; SOL k rose by 0.1. Drift open interest on the small tokens is $26k to $300k |

Board v1.8 counts: 1 Low, 13 Moderate, 4 High, 3 Very High, 6 Extreme.

## B. What is added to the forward scoring

Nothing. The windows, events, baselines (k, OI over depth, volatility, OI over market cap, OI over volume) and the descriptive Gate liquidation measurement are scored as in addenda 2 and 3. The model version of each leaf is `v1.8` for every scored
board (the first scored board is the Dec 5 00:05 UTC board); boards before it are not scored.

## C. Freezing

The SHA-256 of this file (LF-normalised) is written into a devnet SPL Memo `tinderbox:prereg:v1.8:<sha256>` before Dec 5 00:00 UTC (and, by the schedule of this pass, before Dec 3 23:30 UTC) and stored in `record/prereg-addendum-7.json`, served by `/api/v1/forward`
(`addenda`). The cluster is read from `SOLANA_CLUSTER` (devnet during the build).
