# Case file: the FIGHT flush of Dec 3 2026

Machine-readable copy: `GET /api/v1/case?slug=fight-2026-12-03` (built by `scripts/case-fight.ts`; the sealed inputs are in `data/cases/fight-2026-12-03`, so the re-rating runs offline).

## What happened

FIGHT fell in the 11:00 UTC hourly candle (-18.5% on the exchange candle; our 5-minute samples, which run from the 11:00 reading to the 12:05 reading, show about -20%:
0.0250 to 0.0199). Aggregate open interest, Coingecko's figure, was down 35% over 24 hours and 20% over the last hour at the 12:00 reading. Gate's own
open interest fell 18% in that hour ($2.87M to $2.35M).

## What our boards said before it (honestly)

| Board | Model | Committed | Worst side | Both sides |
|---|---|---|---|---|
| 09:28 snapshot | v1.1 | no | up (k 219) | Extreme and Extreme |
| 09:35 board, root on devnet before the event | v1.2 | yes (devnet memo) | **up** (k 230) | Extreme and Extreme |
| 10:02 snapshot | v1.1 | no | up (k 206) | Extreme and Extreme |
| 11:00 snapshot | v1.2 | no | up (k 92) | Extreme and Extreme |
| 11:21 board, sealed in the repository | v1.3 | root put on devnet afterwards, marked sealed | **down** (k 25.0) | up 15.6, down 25.0 |

The only board whose root was on chain before the candle (09:35) rated the up side (a squeeze of shorts) worst. The candle was a fall, so the side that was liquidated
was the side that board ranked second. Both sides were Extreme on every pre-event board, so the class was right and the side was wrong. The first board that
named the down side as the worse one is the 11:21 board, 21 minutes into the hour, and its root was committed afterwards; it is evidence of what the model said,
not a timestamped prediction. The 09:35 inputs were not stored, so that board cannot be re-rated.

## What v1.3 and v1.4 say on the sealed 11:21 inputs

| | v1.3 | v1.4 |
|---|---|---|
| Worst side | down | down |
| Down | Extreme, k 25.0: $174k of selling starts $4.3M of long liquidations | Extreme, k 33.1: $139k starts $4.6M (index path 31.8, perp path 6.7) |
| Up | Extreme, k 15.6 | Extreme, k 19.3 |

Depth after v1.4 hygiene is $83k / $70k against $98k / $89k. The index path (Binance, 40% of its FIGHT index on Binance Alpha) agrees with the spot path: the market
was thin on every door, not one.

## Measured, and not measured

Gate publishes hourly liquidations. In the 11:00 hour Gate recorded $4.6k of long liquidations and none on the short side. That is Gate only. Binance, Bybit and
the other venues publish no liquidation series without a key, so the size of the flush across all venues is not measured here.

One event is an anecdote. It says nothing about the pre-registered forward test, which scores boards from Dec 5 00:05 UTC.
