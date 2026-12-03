# Pre-registration addendum 2: model v1.3 and the scoring additions

Written Dec 3 2026, before the forward test starts (first scored board: Dec 5 00:05 UTC). The pre-registration (`docs/PREREGISTRATION.md`,
hash and devnet memo in `record/prereg.json`) and addendum 1 (model v1.2, `docs/PREREGISTRATION-ADDENDUM-1.md`) stand. This addendum
supersedes addendum 1 on the model under test: **boards from Dec 5 00:05 UTC are rated by model v1.3**, not v1.1 or v1.2. It also adds scoring
outputs. It changes **no event definition, horizon or threshold** of the original pre-registration: hard move M (8% in an hour), flare-up F (M with
a 1 h OI change of -8% or lower), the 24 h primary and 72 h secondary horizons, the coverage rule and the groups are as frozen.

Nothing below was chosen from a scored outcome: no board has been scored. The reasons are in `docs/NUMBERS-AUDIT.md` (round 1 corrections); the
full description of the model is `docs/MODEL-V1.3.md` (in the repository at the commit that carries this file).

## A. What changed in the model (v1.2 to v1.3)

1. The reference price is Coingecko's live underlying price (refreshed every 5 minutes), not the last hourly chart point. The Jupiter price check
   compares with Coingecko's price at the time of the Jupiter sweep.
2. The rating uses the open interest on the ten venues Tinderbox reads (traced OI, never above the aggregate). The aggregate is context. No market is
   blocked for an untraced share; more than half untraced is a warning; no traced OI at all cannot be rated.
3. Spot depth is de-duplicated (white-label copies count once) and weighted by the exchange's Coingecko trust score (9 to 10: 1.0; 7 to 8: 0.6;
   5 to 6: 0.3; lower or unknown: 0.1). The "major" hedged-share rule (0.85 / 0.75 / 0.55) applies when aggregate OI is at least $1B; summed depth no
   longer decides it.
4. A second firebreak, the perp books of the venues Tinderbox can read, against the open interest of those same venues. The rating is the worse of the
   spot path and the perp path.
5. Measured long/short positioning (Binance top-trader positions, else Gate top-trader sizes) scales each side's unhedged share by twice the side's
   measured share, clamped to 0.5 to 1.5; where nothing is measured the factor is 1 and the market is flagged.
6. The suggested OI cap is found by re-running the model on scaled traced OI until the worse side rates k = 1.5.
7. Every rating carries a sensitivity table (hedged share, depth exponent, leverage mix, entry window, price, depth, positioning).
8. Class thresholds (0.5, 1.5, 4, 10), the three scenarios, the fuel map and the cascade are unchanged. The Merkle leaf gains `oi`, `fb2` and `path`.

Effect on the three headline markets at Dec 3 11:13 UTC (Central; v1.2 numbers are from the 10:20 board):

| Market | v1.2 | v1.3 |
|---|---|---|
| FIGHT | Extreme, k 79.6, $167k of spot buying starts $13M of liquidations at a +2.3% move (price used 10.5% stale) | Extreme, worse side down: k 21.4, $203k of selling starts $4.3M of long liquidations at -9.5%; up side k 12.7. Traced OI 72M of 265M |
| SOON | Extreme, k 18.9 | Extreme, k 33.1 (down), $35k starts $1.1M; traced OI 20M of 28M |
| SOL | Low, k 0.22 up / 0.46 down, summed depth $152M | Low, k 0.14 up / 0.35 down, weighted depth $75M (trust 9+ venues $27M); aggregate OI $3.8B so still a major |

## B. What is added to the forward scoring

The same windows (each rated market on each committed board, at 24 h and 72 h) are scored with these additions. They are outputs, not new hypotheses
about the ratings; the original groups, rates and Wilson intervals are still published unchanged.

1. **Directional events.** *Directional move (primary):* within the window, an hourly move of 8% or more **in the rated direction** (a rise for an
   up-rated side, a fall for a down-rated side). *Directional flare-up:* that move with a 1 h OI change of -8% or lower. The 24 h directional move is the
   primary event of addendum 2; the original 24 h flare-up and move remain published.
2. **Baselines**, both known at the time of the rating: (a) OI over 2% depth of the rated side (`oi / fb2`, from the leaf); (b) realised volatility, the
   root-mean-square hourly log return over the 24 h before the rating (needs 30 hourly pairs from the stored 5-minute samples; a window without it is left
   out of the volatility comparison only).
3. **Day-clustered intervals.** Windows on the same UTC day are strongly correlated (a market-wide move hits every coin), so the Wilson intervals, which assume
   independence, are supplemented by 95% intervals that resample whole UTC days with replacement (2,000 draws, seed 20261205, percentile method). Reported for
   each group's event rate, for the AUC of k, of OI/depth and of volatility, and for the paired difference AUC(k) minus AUC(volatility) on the windows that have
   a volatility reading. With fewer than 2 scored days no interval is reported.
4. **Reporting rule.** The record page shows these next to the original results, with the number of scored days and events, and says in words when fewer than
   5 events make an AUC not a result. A null or negative result (k not beating volatility) is published as such.

## C. Freezing

The SHA-256 of this file (LF-normalised) is written into a devnet SPL Memo `tinderbox:prereg:v1.3:<sha256>` before Dec 5 00:00 UTC and stored in
`record/prereg-addendum-2.json`, served by `/api/v1/forward` (`addenda`). Any later change is a further addendum with its own memo; each leaf carries
the model version in `v`.
