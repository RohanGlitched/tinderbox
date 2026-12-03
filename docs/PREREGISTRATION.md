# Tinderbox forward test: pre-registration (v1)

This file is frozen before any rating is scored. Its SHA-256 (computed over the file with LF line endings) is written in a Solana devnet memo, `tinderbox:prereg:v1:<sha256>`, and in the git history of this repository. Nothing below changes after that; a later change would be a new version, published beside this one, and would not apply to ratings already made.

## 1. What is tested

The claim under test is the one a rating makes: **a market rated Very High or Extreme is more likely to suffer a liquidation-driven flare-up than a market rated High, and a High market more than a Moderate or Low one.** The ratings are model v1.1 (Central scenario, worse side), exactly as written in the daily board and its Merkle leaf.

## 2. The ratings that count

- One rating per rated market per UTC day: the board committed by the worker at 00:05 UTC or soon after (`record/boards/<date>-<hhmm>.json`, whose Merkle root is in an SPL Memo `tinderbox:v1:<date>:<root>`).
- Only boards dated **5 December 2026 00:00 UTC or later** are scored. Earlier boards are collected as a dry run and never scored.
- If the memo for a day could not be sent, that day's board is not scored and the gap is listed on the record page.
- A market that is not rated on a given day (not in the universe that day) has no unit that day. The universe is whatever the scanner rated; it is not chosen after the fact.
- A rating whose own inputs were marked stale on the board is still a unit (the stale flag is stored). Units are not dropped for being inconvenient.

## 3. What counts as an event

Prices and open interest are the 5-minute samples the worker stores (`samples/<date>.jsonl`): Coingecko `underlyings` `current_price`, aggregate `open_interest`, and `open_interest_change_percentage_1h`.

- **Hard move (M):** at any sample inside the window, the sample price differs from the sample 60 minutes earlier (nearest sample between 60 and 70 minutes back) by **8 % or more in either direction**.
- **Flare-up (F, the primary event):** a hard move at a sample whose reported aggregate OI change over the last hour is **−8 % or worse** (`open_interest_change_percentage_1h <= -8`). Price jumps and OI collapses together are what a liquidation cascade looks like.
- A **directional** flag is also stored: whether the move was up for a rating whose worse side is "up" (short squeeze), or down for "down" (long cascade). It is reported, not used for the primary test.
- Windows: **24 hours** after the rating (primary, one unit per market-day, non-overlapping) and **72 hours** (secondary, overlapping, reported for completeness).
- A window is scored only when it has finished and holds at least **80 %** of its expected 5-minute samples. Otherwise it is `excluded` and counted as such. Open windows are shown as pending.

## 4. What is reported

For each of F and M, at each horizon: the number of scored units, events, and the base rate with a Wilson 95 % interval; and the same per group, where the groups are

1. Very High and Extreme,
2. High,
3. Moderate and Low.

**H1:** the event rate of group 1 is higher than group 2, and group 2 higher than group 3. The page shows whether the ordering holds, with the intervals beside it. With few events the intervals overlap; the page says so and does not call a result.

**Rank check:** the area under the ROC curve of k (the ignition number) against the event, when there are at least 3 events and 3 non-events.

**Brier score** of a logistic probability map `p = 1 / (1 + exp(-(a + b ln k)))`, fitted by maximum likelihood on the scored units, against the Brier score of the base rate alone (climatology), with the skill score `1 - Brier/Brier_climatology`. A map is fitted only when there are at least **5 flare-ups** (F) or **10 hard moves** (M), and as many non-events. The in-sample Brier is shown with the **leave-one-UTC-day-out** Brier beside it; the latter is the honest one. Until then, only counts and base rates are shown.

## 5. How results are published

- The record page shows counts first, intervals next, and any score last, and states the sample size in plain words.
- A **null or negative result is published as prominently as a hit**: if the groups do not order, or the map has no skill over the base rate, the page says exactly that.
- The expected power is low. Over about ten days and about thirty markets there are a few hundred 24-hour units, and flare-ups are rare. The most likely outcome is a handful of events and wide intervals, and the page says that this is a start, not a proof.
- Every event is listed with its time, size, the market's rating at the start of the window, and a link to the day's committed board.
- Worker downtime, API outages and any sample gaps are shown as coverage, not hidden.

## 6. What is not tested

The model's levels (spark in dollars, cascade size) are tested by the back-tests and the Loop A and Loop B calibration, not here. Funding is not part of the rating and not of this test.
