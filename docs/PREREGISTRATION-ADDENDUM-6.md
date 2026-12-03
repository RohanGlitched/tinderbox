# Pre-registration addendum 6: model v1.7

Written Dec 3 2026, before the forward test starts (first scored board: Dec 5 00:05 UTC). The pre-registration (`docs/PREREGISTRATION.md`) and addenda 1 to 5 stand. This addendum supersedes addendum 5 on the model under test:
**boards from Dec 5 00:05 UTC are rated by model v1.7**. It changes **no event definition, horizon, threshold, baseline or scoring rule**: hard move M (8% in an hour), flare-up F, the directional events, the 24 h primary and 72 h
secondary horizons, the coverage rule, the groups, the day-clustered intervals (2,000 draws, seed 20261205), the float baselines and the Gate liquidation ground truth are as frozen. The class thresholds (0.5, 1.5, 4, 10), the scenarios, the fuel map,
the cascade, the index path, the reference price and the coverage floor (25%) are unchanged.

Nothing below was chosen from a scored outcome: no board has been scored. The reasons are the round 5 judge reports (`judging/R5-*.md`); the full description is `docs/MODEL-V1.7.md` and the measurements are `docs/LIQ-CHECK.md`
(both in the repository at the commit that carries this file). v1.7 is the model for the whole scored period: a later change is a further addendum with its own memo, and each leaf carries the model version in `v`.

## A. What changed in the model (v1.6 to v1.7)

1. **Smoothed headline with class hysteresis.** The headline of each market (`slat.worst`, and so the leaf's class, k, Q, spark and move) is the snapshot with the lower median k among the raw Central reads of the last 3 hours (one read per
   15 minutes at most, 26 hours kept in `rating/hist/<coin>.json`) plus the current read. A class moves up only when the smoothed k is at least 10% above the class edge and down only when it is at least 10% below it. The worse side is chosen by published
   class, then by smoothed k. The per-scenario results (`slat.up`, `slat.down`) stay raw. The raw values are kept in `slat.worst.smoothing`; the range over the last 24 hours is in `slat.worst.range24h`.
2. **Hero minimum size.** Danger-today candidates need Q of at least $1M on the smoothed headline, in addition to leveraged OI of at least $5M and a Jupiter reading. A market below the size is rated and ranked as before; it is not the day's headline.
3. **Exchange open interest, fresher.** For the six markets that headline the board, an exchange's own open interest (Binance: tokens times mark price, read every 15 minutes through the Mumbai job) replaces the aggregator's figure while it is under 20 minutes old and
   within 0.6 to 1.6 of it. The aggregator's figure is kept (`oiCg`). Bybit's own figure is 2.0 times the aggregator's on every market read so far and is not used. Own order books of those six markets are also re-read every 15 minutes (the 2-hour read for the others is unchanged).
4. **Traced share capped at 100%.** The Bitget and KuCoin doubling is applied to the aggregate the share divides by. Coverage can only fall for markets that were over-stated; the floor (25%) is unchanged.
5. **Display and payload fields** (no effect on k or the class): `slat.scenarioSpread` (class and k under Cautious, Central, Hot, a sentence, `wide`), the richer `board.liqCheck` (move-size table, within-bucket Spearman, the Binance deleveraging test, "k is a rank and a
   review trigger, not a liquidation estimate"), `board.anchors` (BTC and ETH rated outside the ranking, the counts, the hero and the sealed root), `/api/v1/scoreboard`, `/api/v1/badge`, the rate-limit headers (advisory 60 a minute, hard 120).
6. `MODEL_VERSION` is `v1.7`; the Merkle leaf's `v` is `v1.7`; no leaf field is added or removed.

Effect on the headline markets (live, Dec 3 18:10 UTC; the v1.6 columns are the stored reads of that day):

| Market | v1.6 at freeze (15:20) | v1.6 later that day | v1.7 |
|---|---|---|---|
| SOON | Extreme, k 34.2 | k 52.8 to 56.2 | Extreme, k 54.8; not the hero (Q $0.61M) |
| FIGHT | Extreme, k 30.2 | k 22.2 to 33.9 | Extreme, k 34.2; the hero |
| SOL | Moderate, k 1.20 | k 0.92 to 2.25 | Moderate, k 1.18 (Hot scenario: Extreme) |

At that read the rated board counts 1 Low, 13 Moderate, 4 High, 3 Very High, 6 Extreme (27 rated); BTC rates Moderate (k 1.26) and ETH High (k 1.54) as reference anchors.

## B. What is added to the forward scoring

Nothing. The windows, events, baselines (k, OI over depth, volatility, OI over market cap, OI over volume) and the descriptive Gate liquidation measurement are scored as in addenda 2 and 3. The model version of each leaf is `v1.7` for every scored
board (the first scored board is the Dec 5 00:05 UTC board); boards before it are not scored. The interim scoreboard (`/api/v1/scoreboard`) only reports the result of that scoring as it accumulates, whatever it says.

## C. Freezing

The SHA-256 of this file (LF-normalised) is written into a devnet SPL Memo `tinderbox:prereg:v1.7:<sha256>` before Dec 5 00:00 UTC and stored in `record/prereg-addendum-6.json`, served by `/api/v1/forward` (`addenda`). The cluster is read from
`SOLANA_CLUSTER` (devnet during the build).
