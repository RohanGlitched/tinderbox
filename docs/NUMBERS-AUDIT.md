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

Binance agrees to about 1%. **Bybit and Bitget report about twice Coingecko's figure.** This is unresolved: either
those two exchanges count both sides of each trade (as Hyperliquid does, see `HL-OI-CONVENTION.md`) and
Coingecko normalises to one side, or Coingecko under-reads them. Tinderbox keeps Coingecko's figure everywhere.
If Coingecko is the low reading, true OI on SOON and FIGHT is higher by about 6M and 12M, so these ratings
would be more severe, not less; the direction of the error does not weaken any Extreme call. OKX's public API
did not answer from this machine, so OKX was not checked.

## Jupiter (Solana leg), fresh quotes at 10:15 to 10:16 UTC

- SOON: buy $1k routes (Deriverse, BisonFi, Meteora DLMM; impact 0.04%); **no route at $10k or $100k**.
  Jupiter price 1.7% above Coingecko's. The "Solana route exhausted" flag fires.
- FIGHT: $1k and $10k route via Meteora DLMM (impact 0.01%, 0.07%); no route at $100k. Price gap -0.2%.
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
