# Model v1.4

What changed from v1.3 and why. The reasons are the five round 2 judge reports (`judging/R2-*.md`); the freeze is
`docs/PREREGISTRATION-ADDENDUM-3.md`. Class thresholds (0.5, 1.5, 4, 10), the three scenarios, the fuel map and the cascade are
unchanged, and so is the original pre-registration. Everything below is a model change made before the first scored board
(Dec 5 00:05 UTC) and none of it was chosen from a scored outcome.

## 1. The rating is the worst of three firebreaks (new: the index path)

A liquidation engine triggers off the mark price, and the mark follows the venue's index, so for a venue's own open interest
the relevant firebreak is the cost of moving that venue's index. v1.3 displayed the index constituents but rated only the spot
and perp-book paths, and one page sentence ("those are the books counted") was false; it is gone.

For each perp venue with a public index (Binance, Bybit) the model builds one *index set*: the constituent exchanges with their
published weights. A constituent that is a spot exchange is a leg with that exchange's ±2% book (the largest non-duplicate
book by volume); **Binance Alpha is an on-chain leg, priced from the Solana pools, i.e. the Jupiter curve**; any other
constituent (another DEX, a perp used as a reference) is counted as unmeasured weight and never guessed (`unmeasured`).
The cost of moving the index by x is the cheaper of two doors:

* **all legs**: every measured leg moves x, cost = the sum of their costs;
* **cheapest legs**: only the cheapest legs move, each by at most `legCap` (Central 5%, Cautious 3%, Hot 10%: an exchange
  whose price strays further than that from the others is dropped by the index methodology; this is an assumption and the
  sensitivity table moves it), filled by index move per dollar. Feasible only when x ≤ legCap × measured weight.

The fuel for the index path is that venue's own traced OI, and k is Q divided by the cost of moving the index to the move
where Q sits. The class is set by the worst of the spot, perp and index paths (`path`: `spot`, `perp` or `index`,
with `kSpot`, `kPerp`, `kIndex`, `indexVenue`, `indexLeg`). Where the index path sets the rating, `solanaShare` is the share
of the index cost that is the Alpha leg. FIGHT today: Binance's index has 40% on Binance Alpha and Bybit's about 20%; the
Solana leg is about 12% of the index path's cost at the headline move. The unmeasured weight is a lower-bound caveat: a
constituent with no readable book costs nothing in this model, so the index cost is an under-estimate where `unmeasured` is large
(SOON: 31% is a BNB-chain DEX).

## 2. Coverage floor

A market whose traced OI is under 25% of the aggregate is not rated: it stays on the board as **Cannot rate** with the reason
(`coverage_below_floor`), is left out of the counts, the Danger-today line and the Merkle leaves, and is never scored. At the
v1.4 sweep this applies to STONK (7%), 2Z (10%) and KMNO (23%); in v1.3 they were rated High, Moderate and Low on slivers.
Three venues were added to the ones scanned: KuCoin Futures (Coingecko id `kumex`), Aster and Bitunix (13 venues now).

**Bitget open interest** (resolved with evidence, `docs/NUMBERS-AUDIT.md` round 2): Coingecko reports exactly half of Bitget's own
figure on six contracts; against the other venues Bitget's figure behaves as a one-sided notional. v1.4 counts Bitget at twice
Coingecko's figure (`OI_CONVENTION`), and every market shows the v1.3 reading as an ablation.

## 3. Depth hygiene

`src/lib/depth.ts`, applied to the stored per-book rows at rating time (no new sweep is needed to change a rule):

1. an exchange counts once even if it lists the token against USD, USDC and USDT (Bullish counted three times in v1.3);
2. twin books (two exchanges with the same up and down depth within 3% and the same volume within 5%: WEEX and Bitunix, Kraken
   and Bit2Me) count once;
3. the v1.3 rules stay (white-label group, equal volume and depth, trust-score weights);
4. **no exchange carries more than 20% of the weighted sum** (or 1.5 / n when fewer than 8 books count), found by iterative
   capping; the excess is dropped, not redistributed.

The **liquid set** (de-duplicated books on exchanges with trust score 9 or more) is rated beside the headline for every market
(`slat.liquid`: class, k, and whether it is worse than the headline) and the share of depth carried by trust 7 to 8 exchanges is
published (`hygiene.weakShare`).

## 4. Float: OI against circulating market cap and volume

Every market carries `float`: circulating market cap, FDV, circulating supply and 24 h volume from Coingecko, with traced OI
over market cap (`oiToMcap`), aggregate OI over market cap, and traced OI over 24 h volume (`oiToVolume`). FIGHT: traced OI
is 1.6x its circulating market cap and the aggregate 5.3x. Both ratios are leaf fields and baselines in the forward test.

## 5. Leverage from the venues' own contract specs

Where a venue publishes the contract's maximum leverage, the leverage mix is truncated at it instead of the assumed 20x: Gate
(`leverage_max`), KuCoin Futures (`maxLeverage`), MEXC (`maxLeverage`), Bitget (`maxLever`), Binance (100 / required margin) and Bybit
(`leverageFilter.maxLeverage`), read by the micro job and the Mumbai job. Venues that do not publish it keep the 20x cap. FIGHT: Bitget 10x,
the others 20x. Gate's hourly **measured liquidations** (`long_liq_usd`, `short_liq_usd`) are stored per market and scored against the
rated side in the forward test (descriptive, addendum 3).

## 6. The OI cap, made honest

k is exactly linear in OI in this model (every firebreak is independent of the OI level, while Q and the fuel scale with it), so the
cap is OI × 1.5 / k and is computed that way (a test re-runs the model on scaled OI). New: a market that already rates at or under 1.5 shows
**no cap needed** (`noCapNeeded`, `cap: null`) instead of "today's OI"; the cap is **split by venue** in proportion to traced OI
(`perVenue`; a share, not a tier limit, because tiers, fees and insurance funds are not public); and the **band** runs over the three
scenarios and every sensitivity row (`band.low`, `band.high`, with the number of rows that need no cap).

## 7. Solana-native fuel

Jupiter Perps (program `PERPHjGBq…`, the JLP pool) is read on mainnet with read-only RPC calls: long and short open interest per market,
pool AUM, utilisation and borrow rate, cross-checked against Jupiter's own API (maximum difference 0.000% on the aggregates), plus a
position scan of the SOL market that bands real liquidation prices (`solana/jupperps.json`, every 2 h). For SOL it joins the traced
venues as "Jupiter Perps" (one-sided OI = the mean of long and short) and in the Solana-perp column (`slat.solanaPerp.jupiter`).

## 8. Smaller things

Every rating-history point carries the model version (`/api/v1/history`; leaves before v1.3 are marked `pre-v1.3`); BONK and 1000BONK
show a merge note (`slat.mergeNote`); the calibration summary has a per-sweep-hour table (`calibration.byHour`); `/api/v1/spark` without a
coin returns 400 with help; health says `sealed-snapshot` when it reads the repository's sealed data; API responses carry the Coingecko
data terms (`terms`).

## Effect on the headline markets (the sealed 11:21 inputs, Central)

`npx tsx scripts/compare-versions.ts` reproduces this table from `data/cases/before-v14`.

| Market | v1.3 | v1.4 |
|---|---|---|
| FIGHT | Extreme, worst side down: k 25.0, $174k of selling starts $4.3M of long liquidations | Extreme, down: k 33.1, $139k starts $4.6M (spot path; index path 31.8, perp path 6.7); depth after hygiene $83k / $70k against $98k / $89k |
| SOL | Low, k 0.33 (spot path) | Moderate, k 0.89: the index path (Binance's index, $27M to move it 5.2% against $24M of Q); spot path 0.46, perp path 0.21 |
| SOON | Extreme, k 19.0 | Extreme, k 84.9: the index path with 31% of its weight unmeasured (a lower bound on cost); spot 25.7, perp 5.5 |
| STONK | High on 6% of its OI | Cannot rate (traced 7%) |
| 2Z | Moderate on 9% | Cannot rate (traced 10%) |

SOL moving from Low to Moderate is the index path at work, not a data change: the seven constituents of Binance's SOL
index have about $17M of ±2% depth between them, against $65M for the weighted all-venue sum the spot path uses.
