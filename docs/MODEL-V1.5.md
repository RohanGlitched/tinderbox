# Model v1.5

What changed from v1.4 and why. The reasons are the five round 3 judge reports (`judging/R3-*.md`); the freeze is `docs/PREREGISTRATION-ADDENDUM-4.md`.
Class thresholds (0.5, 1.5, 4, 10), the scenarios (apart from `legCap`, below), the fuel map, the cascade and the original pre-registration are unchanged.
Everything below is a model change made before the first scored board (Dec 5 00:05 UTC); none of it was chosen from a scored outcome.

## 1. Index legs that were free are now priced, and a partly measured index cannot set the rating

In v1.4 an index constituent with no readable spot book cost nothing, so the index result was a lower bound that could still set the headline (SOON: PancakeSwap v3 is
31% of Binance's index; the pool holds about $500k). v1.5:

* **Off-Solana DEX legs are priced from Coingecko onchain pools** (`worker/pipeline.ts` `dexLegsFor`, one `/onchain/networks/{network}/tokens/{address}/pools` call per
  network the coin has a contract on, every 2 hours, only for markets whose index has a DEX constituent). The pools of the constituent's DEX family are summed; the
  leg costs what a constant-product pool with that reserve costs: buying R (sqrt(1+x) - 1), selling R (1/sqrt(1-x) - 1), R being half the pool's USD reserve. For
  SOON that is $251k a side and about $5.1k to move PancakeSwap's SOON price 4%. A concentrated pool can be deeper near the price: this is the stated approximation, and
  the pool rows are published.
* **A perp used as a reference** (Binance or Bybit futures inside the other index: SWARMS, PIPPIN, COMEDIAN) is priced from that venue's own stored perp book.
* **Lower bound.** The share of an index's weight that is priced is `indexMeasured`. When it is under 80% (`INDEX_MIN_MEASURED`) the index result is a **lower bound**:
  it is still shown (`kIndex`, `sparkIndex`, `lowerBound: true`) but it cannot set the rating or the headline, which fall back to the worst of the measured paths.
  Each side carries `pathUsed` (the path that set the rating) and `lowerBound`.
* **`legCap` (the deviation at which an index drops a leg) is Cautious 2%, Central 3%, Hot 10%** (v1.4: 3, 5, 10). The cheapest-legs door is a targeted attack on the
  cheapest constituents; at 5% it set SOON's number at $8k (k 74) where moving every priced leg costs $12.7k (k 49). Central now asks for more of the index to follow;
  the Hot scenario keeps the cheap door. The sensitivity table still moves it. Before/after on the same SOON inputs: index k 74 to 49.

## 2. Reference price: a short robust median, and k with an interval

v1.4 took the 5-minute Coingecko price as the reference of the whole fuel map: FIGHT's spark read $68k, $125k and $116k within 20 minutes, and the model price was 3.3%
above Binance's mark. v1.5 (`src/lib/refprice.ts`):

* The reference is the median of the prices the data holds within 25 minutes of each other: Coingecko's underlying, each perp venue's last price and index price
  (the 15-minute derivatives read now keeps them), Hyperliquid's mark and oracle. Values more than 8% from the median are dropped. It is stored on the market
  (`reference`: price, window, count, each part).
* **k is printed with an interval.** `kRef` is k across the reference window (the middle half of those prices); `kBand` adds every sensitivity row; `sparkBand` is the
  same for the spark. The headline sentence gives the central spark with the band: "about $58k (range $48k to $103k) of spot selling would trigger $2.7M of long liquidations".
* The class of FIGHT, SOON and PIPPIN does not move across the band; SOL's does (Moderate to High across its sensitivity rows, k 0.60 to 3.15), and that is the point of printing it.

## 3. Open-interest convention per venue

Table, tests and decision in `docs/NUMBERS-AUDIT.md` ("Round 3"). Bitget and **KuCoin Futures** are counted at the exchanges' own figure (twice Coingecko's); MEXC and Bybit
and Hyperliquid are counted as Coingecko reports them; Binance and Gate agree with Coingecko. Every market shows two ablations: "every venue as Coingecko reports it" and
"Bitget, KuCoin and MEXC all at the exchanges' own figures". `OI_CONVENTION` in `src/lib/oi.ts` is the one place the convention lives.

## 4. Leverage, and the float in the hedged default

* Binance and Bybit leverage ceilings are read by the Mumbai job (contract specs: Binance `requiredMarginPercent`, Bybit `leverageFilter`) and merged by the micro job
  (the first merge happened Dec 3 13:36 UTC: FIGHT 20x on both). Where a venue publishes no ceiling (Aster, Bitunix, Pacifica, Phoenix, Backpack) the 20x cap is an assumption
  and says so; `maxLev` is null there.
* **The hedged share is capped by the float.** Spot hedges against perp longs need tokens, and there are only the circulating ones: with traced OI of r times the
  circulating market cap, no more than 1/r of it can be hedged on spot (`floatHedgeCap`, `src/lib/model/params.ts`). FIGHT (traced OI 1.66x the market cap): hedged is
  at most 60%, which binds only the Cautious scenario (70%); the cap uses traced, not aggregate, OI because that is the fuel that is rated. It is the most lenient
  reading (every circulating token a hedge) and it never raises a hedged share. `float.hedgeCap` shows it per market.

## 5. Depth hygiene

* An exchange that lists the token against several quote currencies keeps its **deepest** book (v1.4 kept the biggest by volume, which on Binance was the smaller USDC
  book, $0.55M / $1.1M, instead of the USDT book, $1.6M / $4.1M).
* Twin books are decided on depth alone: two exchanges whose up and down depth are both within 3% (and both over $2k) are one book, whatever their volumes
  (WEEX and Bitunix: $6.30M / $6.32M against $6.40M / $6.36M, volumes $117M and $11.8M).

## 6. Freshness and small things

* The 14-day price history (the entry-price map) is refreshed every 2-hour run (v1.4: every 4 hours, showing 236 minutes in `/api/v1/health`); its age limit is 3 hours.
  Each source in `/api/v1/health` says what it is and how often it refreshes.
* The hero sentence names only the venue whose index sets the number when the index path sets it. A market that cannot be rated has an empty `sentence`.
* Merkle leaf: gains `lowerBound`; `v` is `v1.5`.

## Effect on the headline markets

Before: the sealed v1.4 board (Dec 3 12:46 UTC inputs). After: the live v1.5 board (13:45 UTC; the inputs are an hour newer, so part of the change is the market).

| Market | v1.4 | v1.5 |
|---|---|---|
| FIGHT | Extreme, down, k 58.8 (index), $47k starts $2.8M | Extreme, down, k 47.4 (index, 80% measured), $58k starts $2.7M, band k 14 to 77, spark $48k to $103k |
| SOL | Moderate, down, k 1.12 (index) | Moderate, down, k 1.00 (index), band k 0.60 to 3.15, spark $7.5M to $120M |
| SOON | Extreme, down, k 77.6 (index with 31% free), $7.9k starts $610k | Extreme, down, k 35.5 (spot path; index path priced: 29.7), $42k starts $1.5M, band k 10.6 to 68.8 |

On the same SOON inputs, step by step: v1.4 (leg free, legCap 5%) index k 80; PancakeSwap priced, legCap still 5%: 74 (the cheap door still skips Bitget and costs $8.5k); legCap 3%: 49 (every priced leg moves, $12.7k, of which PancakeSwap $5.1k). So pricing the leg matters mainly by making the index measured (100% of the weight), which is what lets it set the rating at all; the larger move comes from the legCap change, which is a model choice and is labelled as one. The SOON number on the live board is lower still (35) because the spot path, with Binance's deeper USDT book and the twin rule applied, now sets it.
