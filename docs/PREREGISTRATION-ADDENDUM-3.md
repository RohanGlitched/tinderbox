# Pre-registration addendum 3: model v1.4 and the float baselines

Written Dec 3 2026, before the forward test starts (first scored board: Dec 5 00:05 UTC). The pre-registration (`docs/PREREGISTRATION.md`),
addendum 1 (model v1.2) and addendum 2 (model v1.3 and the scoring additions, `docs/PREREGISTRATION-ADDENDUM-2.md`) stand. This addendum
supersedes addendum 2 on the model under test: **boards from Dec 5 00:05 UTC are rated by model v1.4**. It changes **no event definition, horizon or
threshold** of the original pre-registration or of addendum 2: hard move M (8% in an hour), flare-up F (M with a 1 h OI change of -8% or lower), the
directional events, the 24 h primary (a hard move in the rated direction) and 72 h secondary horizons, the coverage rule, the groups, the day-clustered
intervals (2,000 draws, seed 20261205) and the reporting rule are as frozen.

Nothing below was chosen from a scored outcome: no board has been scored. The reasons are the five round 2 judge reports (`judging/R2-*.md`) and
`docs/NUMBERS-AUDIT.md` (round 2); the full description is `docs/MODEL-V1.4.md` (in the repository at the commit that carries this file).

## A. What changed in the model (v1.3 to v1.4)

1. **Three firebreaks.** The rating is the worst of the spot path, the perp-book path and a new **index path**: for each perp venue with a public index
   (Binance, Bybit), that venue's traced OI against the cost of moving its index, built from the constituent exchanges' spot books with the published
   weights, and the Binance Alpha leg priced from the Solana pools (the Jupiter curve). The cost is the cheaper of moving every measured leg and moving the
   cheapest legs, each by at most `legCap` (Cautious 3%, Central 5%, Hot 10%, an assumption shown in the sensitivity table). Unmeasured constituents cost
   nothing, so the index cost is a lower bound where they carry weight.
2. **Coverage floor.** A market whose traced OI is under 25% of the aggregate is Cannot rate (not counted, not committed in the Merkle leaves, not scored).
   KuCoin Futures, Aster and Bitunix are added to the scanned venues (13). **Bitget** open interest is counted at twice Coingecko's figure (Coingecko holds
   exactly half of Bitget's own figure; evidence in `docs/NUMBERS-AUDIT.md`).
3. **Depth hygiene.** An exchange counts once across quote currencies; twin books on different exchanges count once; no exchange carries more than 20% of the
   weighted sum (1.5 / n with fewer than 8 books). The liquid-set class (de-duplicated books on exchanges with trust score 9 or more) is published beside the
   headline.
4. **Float.** OI over circulating market cap and OI over 24 h volume are computed for every market (Coingecko market data, refreshed with the 2 h depth job).
5. **Leverage** from each venue's published contract maximum where public (Gate, KuCoin Futures, MEXC, Bitget, Binance, Bybit); 20x elsewhere.
6. **OI cap.** cap = traced OI x 1.5 / k (k is exactly linear in OI in this model); `null` with `noCapNeeded` when the market already rates at or under 1.5;
   a per-venue split by traced share; a band over the three scenarios and the sensitivity rows.
7. **Jupiter Perps** (mainnet, read-only RPC) joins the traced venues for SOL and fills the Solana-perp column.
8. Every rating-history point carries the model version. The Merkle leaf gains `oiMcap`, `oiVol` and `gateOi`; its `v` is `v1.4`.
9. Class thresholds (0.5, 1.5, 4, 10), the three scenarios, the fuel map, the cascade and the sensitivity grid are unchanged apart from the new `legCap` row.

Effect on the sealed 11:21 board's inputs (Central; `npx tsx scripts/compare-versions.ts`):

| Market | v1.3 | v1.4 |
|---|---|---|
| FIGHT | Extreme (down), k 25.0, $174k starts $4.3M | Extreme (down), k 33.1, $139k starts $4.6M; index path 31.8, perp path 6.7 |
| SOL | Low, k 0.33 | Moderate, k 0.89 (index path); spot path 0.46, perp path 0.21 |
| SOON | Extreme, k 19.0 | Extreme, k 84.9 (index path, 31% of its weight unmeasured); spot path 25.7 |
| STONK, 2Z | High (6% traced), Moderate (9% traced) | Cannot rate |

## B. What is added to the forward scoring

The same windows (each rated market on each committed board, at 24 h and 72 h) are scored with two additional baselines and one measured ground truth.
They are outputs, not new hypotheses about the ratings.

1. **Float baselines**, both known at the time of the rating and stored in the leaf: (a) traced OI over circulating market cap (`oiMcap`); (b) traced OI
   over Coingecko's 24 h volume for the coin (`oiVol`). Each is scored as a rank score for every event, like k, OI/depth and volatility, with day-clustered
   intervals; a window without the figure is left out of that baseline only.
2. **Measured liquidations.** Gate's hourly `long_liq_usd` and `short_liq_usd` for the market (public `contract_stats`), summed over the window: for a
   down rating the longs liquidated, for an up rating the shorts. Reported per class group as the median and mean share of Gate's open interest
   (`gateOi` in the leaf) liquidated on the rated side, with the number of windows that have Gate data. It is descriptive: it does not define an event.
   Exchanges other than Gate publish no liquidation series without a key, so the measurement covers Gate only.
3. **Reporting rule.** As in addendum 2: the record page shows these next to the original results, with scored days and events, and says in words when
   fewer than 5 events make an AUC not a result. A null or negative result (k not beating volatility or a float baseline) is published as such.

## C. Freezing

The SHA-256 of this file (LF-normalised) is written into a devnet SPL Memo `tinderbox:prereg:v1.4:<sha256>` before Dec 5 00:00 UTC and stored in
`record/prereg-addendum-3.json`, served by `/api/v1/forward` (`addenda`). Any later change is a further addendum with its own memo; each leaf carries the
model version in `v`. The cluster is read from `SOLANA_CLUSTER` (devnet during the build).
