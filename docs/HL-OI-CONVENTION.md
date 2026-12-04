# Hyperliquid open interest: which number is one-sided (measured Dec 3 2026)

Question (SPEC 1.1, finding 1): Coingecko's Hyperliquid `open_interest_usd` is 0.50x the Hyperliquid API's `openInterest x markPx` on every market. Which one counts each contract once?

**Answer: Coingecko's figure is one-sided (contracts outstanding). The Hyperliquid API `openInterest` counts both sides, so it is twice the contracts outstanding.** Tinderbox uses the one-sided figure everywhere, as phase 1 did. The two-sided figure is shown only as an ablation.

## Evidence 1: single trades move the API figure by twice the trade

Method (`data/evidence/hl-oi-delta-fogo-2026-12-03.json`, script described in this note): poll `metaAndAssetCtxs` for FOGO every 2.5 s and `recentTrades`. For each interval holding exactly one trade, fetch both counterparties' `userFillsByTime` fill (it carries `startPosition`), and compute the change in total long contracts: for a buyer going from s to s+sz and a seller from s to s-sz, the one-sided change is the sum of the changes in max(position, 0). Compare it with the observed change in the API's `openInterest`.

Intervals where the OI tick landed in the same interval as the trade (the rest lagged the trade by one poll, so they show 0):

| trade size (FOGO) | one-sided change expected | API openInterest change observed | ratio |
|---|---|---|---|
| 13,040 | +13,040 | +26,080 | 2.00 |
| 43,417 | -43,417 | -86,834 | 2.00 |
| 117,105 | +117,105 | +234,210 | 2.00 |
| 10,181 | -10,181 | -20,362 | 2.00 |

Four of four attributable intervals give exactly 2.00. (A fifth, 117,141, shows 154,942 against 77,471 expected, also exactly 2.00.) The API counts every contract twice: once per long, once per short.

An attempt to sum all holders of a thin market (TNSR, POLYX) could not enumerate every holder from public endpoints (longs did not equal shorts), so it is not used as evidence.

## Evidence 2: the other venues in the same Coingecko feed are one-sided

Binance `fapi/v1/openInterest x markPrice` against Coingecko's Binance ticker: SOLUSDT 0.991, BTCUSDT 0.994 (ratio API / Coingecko, different seconds). Binance's own figure is one-sided, and Coingecko reports it unchanged. Coingecko's Hyperliquid figure is the Hyperliquid API figure halved: that is the one-sided figure, consistent with its other venues. A third-party write-up (Hydromancer, "Hyperliquid open interest") says the same, from a position sum for BTC.

## Consequences in the model

- Fuel uses Coingecko's one-sided OI for every venue, including Hyperliquid. No change to ratings.
- The "Hyperliquid OI counted two-sided" ablation is the wrong convention, kept to show it would double Hyperliquid's weight.
- `hlConvention` on the board (median 1.99) is now explained: it is the factor-of-two between the two conventions, not noise.
