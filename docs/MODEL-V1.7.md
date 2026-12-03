# Model v1.7

What changed from v1.6 and why. The reasons are the round 5 judge reports (`judging/R5-*.md`); the freeze is `docs/PREREGISTRATION-ADDENDUM-6.md`.
Class thresholds (0.5, 1.5, 4, 10), the scenarios, the fuel map, the cascade, the index path, the reference price, the coverage floor and the original pre-registration are unchanged.
Everything below is a model or display change made before the first scored board (Dec 5 00:05 UTC); none of it was chosen from a scored outcome (none exists).

## 1. The headline is a smoothed read with hysteresis (`src/lib/smooth.ts`)

**The problem.** Every input to k is a snapshot that moves with the market (own order books, exchange open interest, the reference price). On Dec 3 SOON's hero read $44k of spot
against $1.5M of leveraged longs and, two hours later, $11k against $611k; SOL's k read 1.61, then 1.20, then 0.97 within about three hours. A headline that moves faster than the market
cannot be pre-registered or acted on.

**The rule.**

* Every rating pass appends its raw Central result (both sides) to `rating/hist/<coin>.json`: at most one point per 15 minutes, 26 hours kept.
* The headline (`slat.worst`) is the snapshot whose k is the lower median of the raw reads in the last 3 hours plus the current read. Spark, Q and k come from the same snapshot, so they stay one coherent read.
* Hysteresis: the published class moves up only when the smoothed k clears the class edge by 10%, and down only when it is 10% below it. A market at k 0.4999 stays Moderate; an edge is not crossed by rounding.
* The raw values are kept (`slat.worst.smoothing.rawK`, `rawCls`, `rawSpark`, `rawQ`, `rawSide`) and every headline carries its range over the last 24 hours (`slat.worst.range24h`: k, spark and Q, low and high, with the number of reads and the span).
* `slat.up` and `slat.down` (the per-scenario results) stay raw. Only the headline, and therefore the Merkle leaf's class, k, Q, spark and move, is smoothed.
* The function is pure and uses only history strictly before the rating time, so `npm run reproduce` recomputes it from the sealed history file.

**Cold start.** The history is empty at deploy, so the 3-hour window and the 24-hour range fill over the hours after the deploy. By the first scored board (Dec 5 00:05 UTC) every market has about 30 hours.

**Check on what the day actually did.** Replaying the rule on the hourly rows of the Dec 3 board (v1.6 rows only, worst side only, 16:03 to 18:02 UTC): SOL read 0.99, 0.92, 1.16 raw and 0.99, 0.99, 0.99 smoothed, Moderate throughout.

## 2. A minimum size for the hero market

The Danger-today market already needed leveraged OI of $5M. v1.7 adds **Q of at least $1M on the smoothed headline**. SOON's Q is $609k: its ratio is extreme (k 55) but the day's headline
should not be a market whose whole fuel is a few hundred thousand dollars. SOON keeps its Extreme class and stays on the board; it is no longer eligible to be the one sentence the board leads with.
The hero today is FIGHT ($2.6M of leveraged longs against about $77k of spot). The rule text is in `board.danger.rule`.

## 3. Scenario spread, so stability text cannot hide the range (`slat.scenarioSpread`)

Each market carries the class and k under Cautious, Central and Hot on the worse side, a plain sentence, and `wide` (true when Hot is two or more classes above Cautious). SOL reads
"Cautious Moderate (k 0.51), Central Moderate (k 1.22), Hot Extreme (k 24.1)": the Central class is stable, the Hot scenario is not.

## 4. Freshness: the markets that headline the board are re-read every 15 minutes

`worker/fast.ts` (VM, every 15 minutes) and the Mumbai job `tinderbox-india-fast` (Cloud Scheduler, every 15 minutes, `MODE=fast`) refresh the six markets that matter most (the hero first, then by class and Q):
Gate and Bitget perp books, each spot exchange's own book, Binance and Bybit perp books and spot books, and each exchange's own open interest. No Coingecko calls (the day's count is unchanged by these jobs).
The other markets keep the 2-hour read. An exchange's own open interest (Binance: tokens times mark price) replaces the aggregator's figure while it is under 20 minutes old and within 0.6 to 1.6 of it
(`oiOwn`, with the aggregator's figure kept as `oiCg`). Bybit's own figure is exactly 2.0 times the aggregator's on every market read (a contract-value convention, the same family as the Bitget and KuCoin doubling); it falls outside the band and
is not used. Which convention is right for Bybit is open and is listed as such, not resolved by choosing the larger or smaller number.

## 5. The liquidation check, completed (`docs/LIQ-CHECK.md`, `board.liqCheck`)

The single "0.08%" is replaced by a table by move size, a within-bucket rank test and the Binance deleveraging test.

| Move | Windows | Realised / implied (ratio of means) | Spearman, implied vs realised | Binance median token OI change |
|---|---|---|---|---|
| 5% to 8% | 252 | 0.03 | 0.26 | 0.0% |
| 8% to 12% | 34 | 0.09 | 0.07 | 3.7% |
| 12% to 20% | 20 | 0.22 | 0.33 | 3.6% |
| 20% and above | 8 | 0.15 | 0.05 | 29.6% |

Reading it plainly. Hard moves (12% and above, 28 windows) realised about a fifth of what the fuel map implies on Gate, and Gate is a small retail venue, so its share is a floor for the market. Within a move size the rank
correlation is 0.26, 0.07, 0.33, 0.05: no usable skill, and the page says so. Binance open interest in tokens did not fall through the hard moves (median +3.6%); on FIGHT's 21.3% fall of Dec 3 it changed by -1.5% while the fuel map implied 28.6%.
That supports one statement: **Q is an upper bound on what a spark liquidates.** k is a rank and a review trigger, not a liquidation estimate: it says where a risk desk should look first, not how many dollars liquidate.

## 6. Reference anchors (`board.anchors`)

BTC and ETH are rated by the same function from the exchange books alone (no Solana pool, no Jupiter ladder), outside the ranking, the counts, the hero and the sealed root. On the live read of Dec 3 18:10 UTC: BTC Moderate (k 1.26; Q $572M
against $453M of spot), ETH High (k 1.54), SOL Moderate (k 1.2). **The deepest markets in crypto do not rate Low.** The classes are relative to the leveraged open interest a market carries against its book, and the model does not call any market Low today; the
board says so beside the anchors instead of calling them "what Low looks like". Whether Low should be reachable is the calibration question the forward test is there to answer.

## 7. Smaller corrections

* **Traced share capped at 100%.** JELLYJELLY showed 109% traced because the Bitget and KuCoin doubling was applied to the venues but not to the aggregate it was divided by. The share now divides by the adjusted aggregate and cannot exceed 1.
* **Rate-limit policy.** The `RateLimit-Policy` header says 60 per 60 s (advisory); a hard limit of 120 per minute is in `x-ratelimit-hard`; the note on the endpoint states both.
* **STONK 9% above Coingecko.** One underlying part, no merge. Coingecko's aggregate was $7.69M at 17:35 UTC against $7.61M on the site: the 9% was timing on a fast-moving small market. The market is Cannot rate (traced under 25%).
* **README** carries a live badge (`/api/v1/badge`, a shields endpoint: board version, rated count and the board's age in minutes) so quoted numbers cannot sit unnoticed far from the live board.

## 8. The interim scoreboard (`/api/v1/scoreboard`)

From the first scored board (Dec 5 00:05 UTC) the endpoint reports the scored windows so far, whatever they say: boards and windows scored and open, the primary event (a hard move in the rated direction within 24 h), k's AUC against
OI over depth, volatility and the float ratios with day-clustered intervals, the group rates and the latest events. Before the first scored board it says "waiting". It changes no definition.

## Effect on the headline markets

| Market | v1.6 at freeze (Dec 3 15:20) | v1.6, later the same day | v1.7 (Dec 3 18:10) |
|---|---|---|---|
| SOON | Extreme, k 34.2 ($44k spot, $1.51M Q) | k 52.8, 54.7, 56.2, 55.3 ($11k spot, $0.61M Q) | Extreme, k 54.8; Cautious 21.2, Hot 1,953; no longer the hero (Q under $1M) |
| FIGHT | Extreme, k 30.2 ($137k spot, $4.13M Q) | k 33.9, 22.2, 22.4, 28.6 | Extreme, k 34.2 ($77k spot, $2.65M Q); the hero; Cautious 20.1, Hot 300 |
| SOL | Moderate, k 1.20 | k 2.25, 0.99, 0.92, 1.16 | Moderate, k 1.18 (raw 1.22); Cautious 0.51, Hot 24.1 (Extreme) |

The v1.7 headline values equal the raw reads for now because the history is a few reads old; the rule starts to bite as the history fills.
