# Model v1.6

What changed from v1.5 and why. The reasons are the round 4 judge reports (`judging/R4-*.md`); the freeze is `docs/PREREGISTRATION-ADDENDUM-5.md`.
Class thresholds (0.5, 1.5, 4, 10), the scenarios, the fuel map, the cascade, the index path, the reference price and the original pre-registration are unchanged.
Everything below is a model or display change made before the first scored board (Dec 5 00:05 UTC); none of it was chosen from a scored outcome.

## 1. Spot depth: twin rule and the exchange's own book

**The bug.** The twin rule folded two exchanges into one book when their up and down depth were both within 3%. On FIGHT, Coingecko reports Bybit at $16,606 / $13,540 and Coinbase
at $16,635 / $13,513 (within 0.2%), so Coinbase was dropped as "the same book as bybit_spot". The two real books are not the same (about $27.6k / $15.9k on Coinbase against
$20.5k / $12.7k on Bybit). Binance's index holds Coinbase, so the dropped row left the index "80% measured" and a lower bound where it should have been fully priced.
**Root cause:** the rule compared Coingecko's figures and treated a match as proof of a shared book, even between two exchanges that each run their own matching engine.

**The fix, two parts.**

* **Own-engine exchanges are never twins on a depth match alone** (`OWN_ENGINE` in `src/lib/depth.ts`: Binance, Bybit, Coinbase, Kraken, OKX, Bitget, KuCoin, Gate, MEXC, HTX, Crypto.com, Bitstamp, Upbit, Bitfinex, Gemini, Bithumb, Coinone,
  BingX, LBank, BitMart). Twins stay for small white-label clones (WEEX and Bitunix, Kraken and Bit2Me). An identical daily volume (to $100) with a depth within 10% still folds two
  listings, whoever they are.
* **Where an exchange answers a public order-book call, its own book replaces Coingecko's figure** (`src/lib/sources/exch.ts` `spotOwn`, read by `worker/micro.ts` every 2 hours: Gate, KuCoin,
  Bitget, MEXC, OKX, Coinbase; Binance and Bybit refuse the worker's address and keep Coingecko's figure). The own value is the notional within +-2% of mid on each side. If the read
  book reached +-2% the own value stands; if it did not (a short book), the own value is a lower bound and the larger of the two stands. The row keeps Coingecko's figure (`cgUp`,
  `cgDown`) and says which it used (`checked`). This is what found Gate's BAN book: Coingecko $4,121 / $332 against the real $282 / $114.

`scripts/own-book-audit.ts` re-reads every market's books against the exchanges and rates before and after; the result is in `data/evidence/own-book-audit-<date>.json`.

## 2. Q is "leveraged positions inside the range", not "liquidations it would trigger"

`scripts/liq-check.ts` compares what Gate's public hourly liquidations show over hard moves (341 windows of 5% or more in 4 hours, 29 markets, about 20 days) with what the Central fuel map
implies at the same move. The realised share of open interest is a small fraction of the implied one: median ratio 0.0008, pooled 0.07 (`docs/LIQ-CHECK.md`). The model's Q assumes
maximum leverage, no top-ups and no stops; real positions do not behave so. The ratio is far from 1, so the sentence changes everywhere from "would trigger $Y of long liquidations" to
"puts $Y of leveraged longs inside the liquidation range". k, the classes and the ranking are unchanged: they measure how cheaply a spark moves the price through the fuel, not how much then liquidates.
The wording ships in the payload (`slat.v16.hero.wording`, `board.liqCheck.wording`) and the hero sentence also carries the Q basis and the age of every input (`slat.v16.hero`).

## 3. The cap belongs to the path that sets it

The cap is OI x 1.5 / k. When the index path sets k, that k is built from one venue's open interest (Binance's), so the cap that follows is on that venue's OI, not on all traced OI.
`slat.v16.capView` leads with the band, gives the cap per path (`byPath`), the venue cap (`venueCap`), and the cap as a multiple of the liquid depth (`capToLiquidDepth`).

## 4. Class stability

`slat.v16.classStability`: how many sensitivity rows (and where the k band reaches) put the market in another class, as text ("Moderate, could be High") and as numbers, with the distance
to the nearest thresholds. A new sensitivity row prices an index's unmeasured weight like the venue's own perp book.

## 5. Is "no market rates Low" the model or the universe?

`board.baselineCheck` (also in `/api/v1/record`): the rank correlation between k and a no-model baseline (traced OI over the +-2% depth of the liquid set), the door that sets each rating, the
count of Low. The index door sets most ratings because it is the cheapest of three firebreaks by construction. Reference anchors (BTC, ETH, large-cap Solana names) are not published in v1.6.

## 6. Solana fuel, footnotes and conventions

`slat.v16.solanaFuel` (Solana-native perp OI, Jupiter Perps' long and short, Drift unavailable), `slat.v16.footnotes` (traced OI above Coingecko's underlying; merged underlyings such as BONK)
and `slat.v16.conventionNote` (Bitget and KuCoin at twice Coingecko, the others as Coingecko reports).

## 7. API (committed earlier in round 4, `86aa1cd`)

`/api/v1/spark` defaults to the rating path and returns all three paths with one headline; Cache-Control and a documented soft rate limit on `/api/v1/*`; `/api/v1/provenance`;
`/api/v1/position` with no wallet returns 200 with a hint and live examples, and reads Hyperliquid accounts. Not model changes.
