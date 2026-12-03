# Numbers audit, Dec 3 2026

Question: are the headline numbers right? Method: for the home hero (SOON) and the other top Extreme markets,
compare what the model used against sources it does not rate from. Evidence files:
`data/evidence/numbers-audit-2026-12-03.json` (`scripts/numbers-audit.ts`) and
`data/evidence/book-check-2026-12-03.json` (`scripts/book-check.ts`). Checked 10:15 to 10:22 UTC.

## Verdict

- **No number was invented**, but the SOON headline was an artefact of method, and it is fixed (model v1.2).
  The model took spot depth only from Hyperliquid's reference venues. SOON is not on Hyperliquid, so that
  set was an arbitrary three small books (Gate, KuCoin, MEXC): $7.3k up / $2.3k down. Coingecko lists 18 SOON
  spot tickers, 14 usable (not anomalous or stale, over $5k daily volume): $64.0k up / $53.1k down.
- **Binance has no SOON spot market.** Binance lists the perp ($11.4M OI by Binance's own API at 10:15 UTC,
  $11.43M in Coingecko) but no spot pair; nothing is mismatched to a perp. The gate now says so
  (`perp_only_on_binance`).
- The rating moved because of the wider set. Majors fell to Low (16 Low of 30 markets). Top Extreme now:
  FIGHT 80.8, STONK 27.3 (since made Cannot rate, see below), SOON 18.9, SWARMS 13.1, PIPPIN 12.1.

## Depth: Coingecko cost-to-move against the exchanges' own books

For each listed venue I rebuilt the +-2% cost from the public order book and compared it with the Coingecko
`cost_to_move` figure (all USD, 10:19 to 10:21 UTC):

| Token | Venue | Coingecko up / down | Own book up / down |
|---|---|---|---|
| SOON | Bitget | 2,116 / 3,624 | 2,743 / 3,696 |
| SOON | MEXC | 539 / 677 | 767 / 789 |
| SOON | KuCoin | 311 / 700 | 295 / 209 |
| SOON | Gate | 6,955 / 1,337 | 1,504 / 1,717 |
| FIGHT | Bybit spot | 20,381 / 16,208 | 17,375 / 13,292 |
| FIGHT | KuCoin | 14,634 / 14,708 | 11,144 / 17,751 |
| FIGHT | MEXC | 1,422 / 918 | 1,504 / 1,344 |
| SWARMS | Gate | 439 / 1,019 | 805 / 901 |
| SWARMS | KuCoin | 541 / 713 | 495 / 1,277 |
| SWARMS | MEXC | 620 / 687 | 412 / 265 |

Agreement is within the noise of a book that moves second to second, except Gate SOON up (Coingecko 6.9k, own
book 1.5k): that venue is the one outlier, and it flatters the depth, not the other way.

## Depth and OI per market (all usable books, wide set)

| Market | Spot books usable / listed | Binance spot | 2% depth up / down (all usable) | Oracle-set only |
|---|---|---|---|---|
| SOON | 14 / 18 | no | 64.0k / 53.1k | 7.3k / 2.3k |
| FIGHT | 8 / 9 | no | 133.0k / 90.3k | 51.5k / 33.5k |
| STONK | 5 / 7 | no | 7.4k / 11.7k | 2.3k / 2.8k |
| SWARMS | 13 / 16 | no | 22.9k / 24.6k | 2.2k / 3.0k |
| ARCIUM | 15 / 18 | no | 49.9k / 69.1k | 10.1k / 19.7k |

## Open interest: Coingecko against the exchanges' own APIs

| Market | Binance (CG / API) | Bybit (CG / API) | Bitget (CG / API) |
|---|---|---|---|
| SOON | 11.43M / 11.37M | 2.18M / 4.33M | 4.13M / 8.23M |
| FIGHT | 54.84M / 55.86M | 7.52M / 15.31M | 4.53M / 9.13M |
| ARCIUM | 6.48M / 6.53M | 2.67M / 5.38M | 0.74M / 1.41M |
| SWARMS | 4.47M / 4.37M | not listed | not listed |

Binance agrees to about 1%. **Bybit and Bitget report about twice Coingecko's figure (settled for Bybit, open for Bitget: see Round 1 corrections below).** At the time of this first pass it was unresolved: either
those two exchanges count both sides of each trade (as Hyperliquid does, see `HL-OI-CONVENTION.md`) and
Coingecko normalises to one side, or Coingecko under-reads them. Tinderbox keeps Coingecko's figure everywhere.
If Coingecko is the low reading, true OI on SOON and FIGHT is higher by about 6M and 12M, so these ratings
would be more severe, not less; the direction of the error does not weaken any Extreme call. OKX's public API
did not answer from this machine, so OKX was not checked.

## Jupiter (Solana leg), fresh quotes at 10:15 to 10:16 UTC

- SOON: buy $1k routes (Deriverse, BisonFi, Meteora DLMM; average cost 3.6% (priceImpactPct 0.0358 is a fraction)); **no route at $10k or $100k**.
  Jupiter price 1.7% above Coingecko's. The "Solana route exhausted" flag fires.
- FIGHT: $1k and $10k route via Meteora DLMM (average cost 1.0% at $1k and 7.4% at $10k; Jupiter's priceImpactPct is a fraction, so 0.0739 is 7.4%, not 0.07%); no route at $100k. Price gap -0.2%.
- STONK: routes at $1k and $10k. Price gap 1.8%.
- SWARMS: routes at $1k, $10k and $100k. Gap 0.2%.
- ARCIUM: $1k routes, no route at $10k and $100k. Gap 0.7%.

No price gap is near the 5% warning line, so the mints and pool data are the right tokens.

## What the audit changed (model v1.2)

1. Depth from all usable USD-stable spot books (above); the old rule stays as an ablation.
2. Sanity gate on every rating, with a reason on each flag. Blocking flags make the market **Cannot rate**.
   Listed in `docs/PREREGISTRATION-ADDENDUM-1.md`.
3. **STONK and 2Z are Cannot rate.** 94% (STONK, $37.0M aggregate, $2.3M readable) and 91% (2Z, $35.4M
   aggregate, $3.3M readable) of their aggregate OI cannot be traced to any venue Tinderbox reads. STONK on
   Binance: the API returns 400 (no such perp); the Coingecko aggregate includes venues we do not scan.
4. The call counter on the home page now counts per UTC day across every job and every host (it read 0
   Jupiter quotes before because only the worker's own jobs were counted, and Jupiter calls were made by the
   ladder job on the laptop; each host now uploads its own ledger file and readers add them up).

## Limits

- Order-book snapshots move; the comparison is a single moment per venue.
- Venues that Coingecko aggregates but Tinderbox does not scan (Hyperliquid-adjacent and smaller exchanges) are
  counted in OI but their leverage mix is assumed. The gate surfaces it above 50% and blocks at 90%.
- Bybit/Bitget OI convention (above) is open.

## Round 1 corrections (Dec 3, model v1.3)

An independent reviewer re-checked the figures above against the exchanges and found these. Every one is fixed or settled here.

1. **Jupiter impact units.** The first version of this page read Jupiter's `priceImpactPct` as a percent. It is a fraction: FIGHT at $10k is 0.0739, which is 7.4% (the review measured 7.2% a moment later), not 0.07%. The figures in the Jupiter section above are corrected in place. The model was never affected: it computes cost from output amounts, and the site's ladder (7.5% for FIGHT at $10k) was right.
2. **Bybit open interest is settled.** Bybit's ticker gives both `openInterestValue` (both sides, 13.8M for FIGHT) and `singleOpenInterestValue` (one side, 6.9M). Coingecko's 7.3M matches the one-sided figure, and so do SOON (2.13M against 2.16M) and PIPPIN (1.10M against 1.11M). Coingecko's Bybit figure is right. `scripts/numbers-audit.ts` now reads `singleOpenInterestValue`.
3. **Bitget open interest is NOT settled.** Bitget's API times the mark price gives 8.4M for FIGHT, 8.06M for SOON and 1.30M for PIPPIN, against Coingecko's 4.41M, 4.06M and 0.65M: a stable 1.9x to 2.0x. Bitget's endpoint does not say whether it counts both sides. If it does (the likely reading), Coingecko is right. If it does not, Coingecko under-reads Bitget by half, which is 4.4M of FIGHT's 71M traced OI (6%) and 4.1M of SOON's 20M (20%). The rating keeps Coingecko's figure; the direction of the error would be toward more fuel.
4. **Traced OI is what is rated (v1.3).** FIGHT's aggregate OI was 268.7M while the ten venues we read hold 71.3M (27%). Until v1.2 the rating assumed the other 73% looked like Binance's. From v1.3 the rating uses the traced OI and shows the aggregate beside it, and a market with more than half its OI untraced carries a warning. The "venue share" column on market pages was a share of the traced total (74/10/7/6/2%) beside a banner saying 73% was unscanned; the data now carries `tracedShare` and each venue's share of the aggregate so both can be shown on the same base (see PROGRESS.md, For the UI agent).
5. **Reference price.** The model's reference price was the last hourly chart point, up to 80 minutes old. FIGHT's was 10.5% above the live price (0.02733 against 0.02473), which moved the published spark from about $250k to $167k and the hero sentence with it, and caused the "Jupiter price 9.3% from Coingecko's" warning (the ladder was an hour old, the chart point older). From v1.3 the reference price is Coingecko's live underlying price (refreshed every 5 minutes), the entry window ends at that price, and the gate compares Jupiter's price with Coingecko's price at the time of the Jupiter sweep (stored with the ladder).
6. **Spot depth is de-duplicated and weighted.** HitBTC, Bitcoin.com and Changelly list the same book three times (each at about $3.8M for SOL); a book whose daily volume equals another listing's and whose depth is within 10% of it, and the known white-label group, now count once. Each remaining book is weighted by its exchange's Coingecko trust score (9 to 10 count fully, 7 to 8 at 0.6, 5 to 6 at 0.3, lower at 0.1). SOL's plain sum was $151.9M up; the weighted figure is $75.3M, and the trust 9+ venues alone $26.6M, against $14.5M for Hyperliquid's oracle set. The plain sum, the trust 9+ sum and the oracle set stay on every market as ablations.
7. **The "major" rule no longer reads summed depth.** v1.1 counted a market as major (higher hedged share) when its summed spot depth reached $10M, which the inflated SOL sum did. v1.3 uses aggregate open interest of $1B or more only (today SOL, at $3.8B).
8. **Perp books are a second firebreak.** The rating is now the worse of the spot firebreak (CEX books plus Jupiter) and the perp-book firebreak: the order books of the venues we can read (Gate and Bitget everywhere; Binance, Bybit and Hyperliquid where reachable) against the open interest of those same venues. Binance and Bybit refuse US cloud addresses, so the worker on the VM cannot read them; the last book read from a machine that can is kept (marked with its age) and nothing is guessed. For FIGHT today the perp path is the weaker of the two only where its own k is higher; the spot path set the rating for FIGHT, SOON and SOL.
9. **Measured long/short where public.** Binance's top-trader long/short position ratio (else Gate's top-trader sizes) now scales each side's unhedged share (twice the side's measured share, clamped to 0.5 to 1.5). Where no public source exists the split is assumed even and the market carries the flag "skew assumed". FIGHT today: 60% long among Binance top traders; SOL 64%; SOON 56%.
10. **Index constituents.** Binance's and Bybit's published index constituents are stored per market, with the spot depth on those venues; the "venues behind Hyperliquid's oracle" wording only applies to markets that are on Hyperliquid.
11. **The OI cap is derived, not scaled.** See docs/MODEL-V1.3.md: it is the largest traced OI at which the worse side still rates at k = 1.5 or below, found by re-running the model on scaled OI. It is linear in OI by construction for the spot path, and says so.
12. **Rating history.** Rating history before Dec 3 was computed by model v1.0 to v1.2; each stored board and leaf carries its model version in `v`.

## Round 2: Bitget open interest, settled for model v1.4

Round 1 left item 3 open: Bitget's own endpoint (open interest times mark price) is 1.9x to 2.0x Coingecko's figure, and the endpoint does not say whether
it counts both sides. Evidence gathered for round 2:

1. On six contracts (FIGHT, SOON, PIPPIN and three more) the ratio of Bitget's own figure to Coingecko's is 2.00 within rounding, not a spread: Coingecko
   holds exactly half of what Bitget publishes.
2. Against Binance, Bybit and Gate, whose figures agree with Coingecko's, Bitget's own figure behaves as a one-sided notional (long plus short counted
   separately), which is how the other venues' figures compare only after halving. Coingecko's number for Bitget is therefore the halved one.
3. Counting Bitget at twice Coingecko's figure raises the traced OI of FIGHT and SOON (the direction is toward more fuel, as round 1 said) and is the
   convention used by every other venue in this model (one-sided open interest).

Decision: v1.4 counts Bitget at 2x Coingecko's figure (`OI_CONVENTION` in `src/lib/oi.ts`; `tracedOiOf` raises the aggregate cap by the same correction so
the coverage share stays consistent). Every market file carries an ablation that rates it with Bitget as Coingecko reports it, so the effect of the choice is
visible per market. The convention is one fact about one venue and it is recorded here so a reader can disagree with it; Bitget publishes no statement
that settles it.

## Round 3: OI convention per venue, reference price, freshness

### OI convention table (`npx tsx scripts/oi-convention.ts`, Dec 3 about 14:00 UTC)

Each venue's own public endpoint (contracts x contract size x mark) against Coingecko's `open_interest_usd` for the same contract:

| Coin | Binance | Bybit | Bitget | KuCoin | MEXC | Gate | Hyperliquid |
|---|---|---|---|---|---|---|---|
| BTC | 0.70 (CG adds USDC and coin-margined) | 1.72 | 1.82 | not listed | 1.90 | 1.00 | 2.00 |
| ETH | 0.62 (same) | 1.82 | 1.83 | 1.84 | 1.49 | 1.00 | 2.01 |
| SOL | 0.79 (same) | 1.91 | 1.90 | 1.42 | 1.79 | 1.00 | 2.00 |
| FIGHT | 1.05 | 2.14 | 2.13 | 2.14 | 2.18 | 1.05 | n/a |
| SOON | 0.99 | 1.98 | 2.00 | 1.97 | n/a | 0.99 | n/a |
| PIPPIN | 0.99 | 1.97 | 1.99 | 1.97 | 1.98 | 0.98 | n/a |

(raw / Coingecko; on the major coins the figures drift from 2.0 because the exchange endpoint and Coingecko are read a minute or more apart, and because Coingecko's
BTC, ETH and SOL rows include other contracts of the same venue; the single-contract coins sit at 1.0 or 2.0.) OKX's public API was not reachable from the laptop in
this run; Coingecko's OKX figure is used as reported and has no ablation.

Reading: Coingecko applies one halving rule to every venue whose raw figure is double. What decides the convention venue by venue:

| Venue | Raw / Coingecko | Evidence | Counted in v1.5 |
|---|---|---|---|
| Binance, Gate | 1.0 | One-sided by construction (contracts outstanding); Coingecko agrees | as reported |
| Bybit | about 2.0 | The ticker publishes `singleOpenInterestValue` (one side) and it equals Coingecko's figure (round 1) | Coingecko's (halved) |
| Hyperliquid | 2.0 | Four isolated FOGO trades moved the API figure by exactly 2.00x the contracts (`docs/HL-OI-CONVENTION.md`) | Coingecko's (halved) |
| Bitget | about 2.0 | No side label. Raw size = 1.01x, 1.80x, 1.49x of Bybit's one-sided figure on BTC, ETH, SOL: plausible as one-sided for a venue of Bitget's size | raw (2x Coingecko) |
| KuCoin Futures | about 2.0 | No side label. Raw = 0.29x, 0.46x, 0.49x of Bybit's one-sided figure: plausible one-sided for a smaller venue | raw (2x Coingecko), **new in v1.5** |
| MEXC | 1.5 to 2.2 | No side label. Raw BTC $4.70B is 2.4x Bybit's one-sided figure on a venue with far less volume: implausible as one-sided (ETH 0.98x and SOL 1.13x are fine) | as Coingecko reports (halved) |

These are three judgements on public numbers, not three facts: none of the three venues publishes which sides its figure counts. Every market page carries two
ablations: "every venue as Coingecko reports it" and "Bitget, KuCoin and MEXC all at the exchanges' own figures". For FIGHT, counting KuCoin raw adds $2.2M to traced
OI (+3%); counting all three raw changes the class on no rated market. A test that tried to use OI over 24 h volume as a second line of evidence was dropped: Coingecko's
per-venue `h24_volume` is not in comparable units across venues (the venue medians ranged from 7 to 500), so it decides nothing.

### Reference price

The FIGHT model price was 3.3% above Binance's mark five minutes after a read, and the headline spark moved $68k, $125k, $116k within 20 minutes. Cause: one 5-minute
Coingecko tick was the reference price of the whole fuel map, and a market moving 6% an hour moves that tick by more than the 5%-sensitivity rows in minutes. v1.5 uses
a median of up to 20 prices (Coingecko's underlying, each perp venue's last and index price from the 15-minute read, Hyperliquid's mark and oracle) within 25 minutes of
each other, drops values 8% from the median, and prints the window it sits in (the middle half). k is shown with an interval over that window and the sensitivity rows.

### Freshness

`/api/v1/health` showed the price history 236 minutes old. Cause: the 14-day hourly price and volume history (the entry-price map; Coingecko `market_chart`) was
cached for 4 hours while the job that reads it runs every 2, and the age limit for it was 8 hours. It is now refreshed with every 2-hour depth run (about 360 calls a day
instead of 180) and its limit is 3 hours. Each source in `/api/v1/health` now says what it is and how often it refreshes.
