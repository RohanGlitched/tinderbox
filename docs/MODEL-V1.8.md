# Model v1.8

What changed from v1.7 and why. The reasons are the round 6 judge reports (`judging/R6-*.md`); the freeze is `docs/PREREGISTRATION-ADDENDUM-7.md`.
Class thresholds (0.5, 1.5, 4, 10), the scenarios, the fuel map, the cascade, the index path, the reference price, the coverage floor and the original pre-registration are unchanged.
Everything below is a model or display change made before the first scored board (Dec 5 00:05 UTC); none of it was chosen from a scored outcome (none exists). Items 1 to 4 can move a rating or a published number;
the section "Display and data only" cannot.

## 1. The headline is the true median, and the published class is explained (`src/lib/smooth.ts`)

**The problem (R6 risk review).** v1.7 took the lower median of the reads in the last 3 hours. In any deteriorating tape that is biased low, and hysteresis then holds the lower class: BTC showed a Moderate badge beside "High, 11 of 18
sensitivity checks High"; the legend said "Extreme is 10 or more" while PIPPIN showed Very High at 10.3 and SWARMS Extreme at 9.91.

**The fix.**

* The headline is the **true median** of the raw reads of the last 3 hours plus the current read. An odd count takes the middle read; an even count takes the mean of the two middle reads, field by field (k, spark, Q, move), so the published snapshot
  is not tilted toward either side. Everything else in the rule is as in v1.7 (one read per 15 minutes at most, 26 hours kept, 10% hysteresis margin at a class edge, the worse side chosen by published class then by smoothed k).
* The published class and the raw class are both exposed. `slat.worst.cls` is the published class. `slat.worst.smoothing` carries `rawCls` (the current unsmoothed read's class), `medianCls` (the class of the smoothed k before hysteresis),
  `held` (true when hysteresis kept the previous class), `heldReason` (a sentence: "Smoothed k 9.91 is in Very High, but the published class stays Extreme until k falls 10% below the Extreme edge of 10 (to 9.00)...") and `method: "median"`.
  The UI shows `heldReason` wherever the badge and the k disagree.

## 2. Bybit's open interest convention is closed

Bybit's v5 ticker publishes two figures: `openInterestValue`, the two-sided sum, and `singleOpenInterestValue`, one side. Coingecko's Bybit figure is the one-sided one: on Dec 3 at 19:00 UTC FIGHT read $5.55M single-side against
$5.52M in the stored aggregator row (0.4%), and SOL $203.6M against $211.8M (3.9%, the aggregator's age). The earlier note that the convention was "open" (an apparent 2.0x gap) was the two-sided figure. The Mumbai fast job now reads
`singleOpenInterestValue`; Bybit's own figure is used on the hero markets under the same rule as Binance's (under 20 minutes old and within 0.6 to 1.6 of the aggregator's), and the caveat is dropped. R6 judge values (FIGHT $5.59M single-side
against our $5.38M, SOL $202.6M against $214.4M) are differences of read time and price between a live ticker and a 15-minute to 2-hour aggregate, not of convention.

## 3. Drift, read on-chain, is a Solana-native venue (`src/lib/sources/drift.ts`, `worker/drift.ts`)

Drift's public data API is unreachable from the worker network and Coingecko has no Drift tickers, so open interest is decoded from the `PerpMarket` accounts of the Drift program (`dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH`, mainnet, read-only RPC,
two `getMultipleAccounts` calls every 30 minutes). Each account is 1,216 bytes at the PDA `["perp_market", index]`. The decoded fields: `amm.base_asset_amount_long` and `amm.base_asset_amount_short` (i128, 1e9 base precision), `name`, `market_index`,
`margin_ratio_initial`, `status` and `contract_type`.

**Verification.** No external published figure exists to compare with (that is the reason Drift was unavailable). The decode is verified instead by Drift's own accounting identity, which holds between four independently stored 128-bit fields:
`long + short = base_asset_amount_with_amm + base_asset_amount_with_unsettled_lp`. It held exactly (largest gap 1e-11 base units) on all 48 active perpetual markets read, and the decoded name and market index agree with the account address on all of them.
A market whose decode fails either check is marked `unverified` and kept out of the rating (`DRIFT_IN_RATING` in `src/lib/model/params.ts` is the single switch that reads and shows Drift without rating on it). The oracle price stored in the account is
not used: it is the price at the last AMM update and was 20% to 30% away from the market on Dec 3.

**Convention.** One-sided open interest = the mean of the users' long and short base amounts, times the market's unit (a `1M` or `1K` name prefix), times Coingecko's price for the token: the same one-sided figure as every exchange row. The rated side's
own figure (longs for a fall, shorts for a rise) is shown beside it. Drift's published leverage cap (from `margin_ratio_initial`) limits the leverage mix on that row like any venue's. Rows under $10,000 of open interest are dust and are not added.
Drift is added to the traced open interest only (Coingecko's aggregate does not include it); the traced share is capped at 100% as in v1.7.

**Fuel split.** Every market carries `slat.v16.solanaFuel.split`: the traced open interest on Solana-native venues (Pacifica, Phoenix, Backpack, Jupiter Perps, Drift) against the rest, with a plain sentence. For most markets the answer is that none of the leverage is on
Solana: "the leverage is mostly offshore" is a finding, not a gap.

## 4. Jupiter Perps: the convention is stated, and the rated side is shown exactly

Jupiter Perps is counted in traced open interest as (long + short) / 2, the one-sided figure every exchange row uses: SOL longs $34.9M and shorts $6.07M count as $20.5M. The two sides of that pool differ (longs are about 5.7 times the shorts), so the rated side's own
on-chain figure is shown beside the counted one (`solanaFuel.jupiter.ratedSideOi`, and `kIfRatedSideCounted`, the k the market would read if the rated side's exact figure replaced the mean). Both figures are exact custody aggregates (locked tokens at the Doves
oracle price; `globalShortSizes`), checked against Jupiter's own API (`worker/jupperps.ts`). The check is a unit test: counted equals the mean of the two sides, and the sides sum to twice the counted figure.

## Display and data only (cannot move a rating)

* **24 h range.** `slat.worst.range24h` now carries `enough` and `minSpanH` (12): the range is shown only once the stored reads span 12 hours. Earlier boards were rated by earlier model versions and are never mixed in, so there is no backfill.
* **Freshness.** `slat.freshness` lists the exchanges' own open interest in use (`oiOwn`, with the aggregator's figure beside it), the read time of every own perp and spot book, and the age of the Mumbai leg; `/api/v1/health` has a `freshness` block with the age of the
  Mumbai fast and slow jobs, the Drift read and the list of fast markets. **The 15-minute Mumbai scheduler entry was not running** (permission denied: its service account had no invoker role on the new job); fixed Dec 3 19:07 UTC.
* **Per-read series.** `rating/hist/<coin>.json` points now also carry traced OI, the aggregator's OI, funding, price, the headline spark and OI by venue, for the market page's 24 h charts. They never enter the rating.
* **Liquidation check.** Cuts by side (long flushes against short squeezes) and by coin, a bootstrap interval on every bucket's Spearman value, and corrected wording (`docs/LIQ-CHECK.md`, `board.liqCheck.bySide`, `.concentration`).
* **Fire Watch alerts.** The text leads with the measured part and labels the rest as modelled; an alert needs the class to hold 30 minutes, is not repeated for the same market within 6 hours unless the class is higher, is never sent for a Cannot-rate market, and a model-version
  change re-baselines silently. Logged alerts carry a `review` (ok, suspect, withdrawn).

## Effect on the headline markets

| Market | v1.7 (sealed Dec 3 18:17 UTC) | v1.8 (live board, Dec 3 19:24 UTC) | Cause |
|---|---|---|---|
| FIGHT | Extreme, k 34.2 | Extreme, k 35.9 | true median; Binance and Bybit own open interest in use |
| SOL | Moderate, k 1.18 | Moderate, k 1.28 | Drift ($25.8M one-sided, verified by the accounting identity) added to traced open interest |
| BTC (anchor) | Moderate, k 1.36 published (raw 1.52, High) | Moderate, k 1.56 smoothed, class held by hysteresis until k passes 1.65 | true median; the held class now comes with a reason (`held`, `heldReason`, `rawCls` on the anchor) |
| Drift-listed tokens | not counted | counted: SOL, WIF, FARTCOIN, PYTH, BONK, JUP, RAY, PUMP, JTO, KMNO | no class changed because of Drift; SOL k rose by 0.1. Drift open interest on the small tokens is $26k to $300k |

Board v1.8 counts: 1 Low, 13 Moderate, 4 High, 3 Very High, 6 Extreme.
