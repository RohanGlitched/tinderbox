# Model v1.3

What changed from v1.2 and why. The reasons are in `docs/NUMBERS-AUDIT.md` (round 1 corrections); the freeze is in
`docs/PREREGISTRATION-ADDENDUM-2.md`. Class thresholds (0.5, 1.5, 4, 10), the three scenarios, the fuel map and the
cascade are unchanged.

## 1. Reference price is the live price

The fuel map measures every liquidation distance from today's price. v1.2 took it from the last hourly chart point, up
to 80 minutes old (FIGHT: 10.5% above the live price). v1.3 uses Coingecko's live underlying price (refreshed every
5 minutes) and appends it to the entry history, so positions entered over the last 3, 7 or 14 days are placed
against the price they would actually be liquidated from.

The Jupiter price check compares Jupiter's price with Coingecko's price *at the time of the Jupiter sweep* (stored with
the ladder as `refPrice` and `jupPrice`). A ladder with no such stamp is compared with the live price only when it is
under 15 minutes old. The old comparison put an hour-old ladder against a live price on a token that had moved 10%.

## 2. The rating uses traced open interest

`inputs.oi` is the open interest on the ten venues we read (Binance, Bybit, OKX, Hyperliquid, Bitget, Gate, MEXC,
Pacifica, Phoenix, Backpack), never above the aggregate. The aggregate Coingecko figure is kept as
`inputs.oiAggregate` and shown beside the rating (`slat.tracedShare`). The rest, which cannot be traced to a venue we
can read, is context: it may be real fuel on venues we do not scan, and the true risk may be larger. A market with more
than half its OI untraced carries the warning `oi_mostly_unscanned`; one with no traced OI cannot be rated. The old
90% block was set after seeing which markets failed it and is gone: the rating now says what it can see.

## 3. Spot depth: de-duplicated and weighted

Per spot book from Coingecko's `/coins/{id}/tickers?depth=true`: skip anomalies, stale books, books under $5k of daily
volume. Then (a) a listing whose daily volume equals another's to the nearest $100 with up-depth within 10%, and the
white-label group (HitBTC, FMFW, Bitcoin.com, Changelly), counts once; (b) each book is weighted by its exchange's Coingecko
trust score: 9 to 10 count 1.0, 7 to 8 count 0.6, 5 to 6 count 0.3, lower or unknown 0.1. `depth.up/down` is that sum;
`rawUp/rawDown` (v1.2), `liquidUp/liquidDown` (trust 9+ only) and `oracleUp/oracleDown` (v1.0) stay as ablations.
A market is a "major" (higher hedged share) when its aggregate OI is at least $1B; summed depth no longer decides it.

## 4. A second firebreak: the perp book

Liquidations execute on the venue's own perp book, not on spot. For every market we read the order books of the perp venues we
can reach (Gate and Bitget from anywhere; Binance and Bybit from a machine they accept; Hyperliquid from its own book) and
sum notional within +-0.25% to +-10% of mid (`PERP_STEPS`). The perp path is: fuel of those venues only (their OI, their
leverage caps) against those books only, with the same Q (10% of leveraged OI per side). The rating is the **worse** of the
spot path (CEX books plus Jupiter, all fuel) and the perp path: an attacker takes the cheaper door. `slat.worst` and every side
summary carry `path` ("spot" or "perp"), `kSpot`, `kPerp`, `sparkPerp` and `perpOi`. A venue whose book cannot be read keeps its last
stored book (with its age) or is left out; it is never filled in. A book that ends before 2% of mid is extended by the same
square-root rule as the other books, and `perp.venues[].reach` says how far it actually reached.
Binance and Bybit block US cloud addresses (HTTP 451 and 403), so the VM worker cannot refresh them; books and long/short data read from
the laptop are kept until a machine that can reach them refreshes them.

Index constituents: Binance's and Bybit's published index composition is stored per market (`index`), with the spot depth on those
venues. For a token that is not on Hyperliquid the relevant venue set is the one each exchange's own index uses, not Hyperliquid's.

## 5. Measured positioning, and where the class flips

Where a public source exists, the share of long positions among top traders (Binance `topLongShortPositionRatio`, else Gate
`contract_stats` top-trader sizes) scales the unhedged share of each side: a drop liquidates longs, so levOi_down = OI x (1 - hedged) x f,
f = 2 x long share clamped to 0.5 to 1.5; a rise liquidates shorts with the short share. The notional of longs and shorts is equal, so this is a
statement about who is unhedged, not about the total. Where nothing is measured, f = 1 and the market carries `skew_assumed`.
Account-count ratios (Binance global, Gate, Bybit) are stored in `ls.accountsLong` as context and are not used.

`market.sensitivity[]` lists, one change at a time from Central, the class and k of both sides when the hedged share (30 to 85%), the depth exponent
(0.3 to 1.0), the leverage mix, the entry window, the reference price (+-5%), spot depth (x0.5 and x2) or the long/short assumption move,
and marks the rows where the class flips.

## 6. The suggested OI cap

`market.oiCap.cap` is the largest *traced* OI at which the worse side rates k at or below the target (1.5, where High begins), found by
re-running the model on scaled OI (bisection), for Cautious, Central and Hot (`capCautious`, `cap`, `capHot`). In this model the spot path's
Spark@Q does not depend on OI (Q and the fuel map scale together), so k is linear in OI and the answer equals OI x 1.5 / k; the bisection is there so the
cap follows the model if that stops being true (the perp path is not scale-free). Read it as a statement about the ratio of fuel to depth, not as a
venue limit: it is an aggregate over the venues we read, it has no uncertainty beyond the Cautious-Hot spread, and it ignores funding, fee tiers,
insurance funds and per-venue tiering. It is a starting point for a listing-committee discussion.

## What did not change

Classes and thresholds; the three scenarios (except the per-token hedged share rule above); the fuel map and cascade; the Merkle leaf (which gains
`oi`, `fb2` and `path`); the pre-registered events and horizons.
