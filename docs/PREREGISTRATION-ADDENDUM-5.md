# Pre-registration addendum 5: model v1.6

Written Dec 3 2026, before the forward test starts (first scored board: Dec 5 00:05 UTC). The pre-registration (`docs/PREREGISTRATION.md`), addendum 1 (model v1.2), addendum 2
(model v1.3 and the scoring additions), addendum 3 (model v1.4 and the float and Gate-liquidation scoring) and addendum 4 (model v1.5, `docs/PREREGISTRATION-ADDENDUM-4.md`) stand.
This addendum supersedes addendum 4 on the model under test: **boards from Dec 5 00:05 UTC are rated by model v1.6**. It changes **no event definition, horizon, threshold,
baseline or scoring rule**: hard move M (8% in an hour), flare-up F, the directional events, the 24 h primary and 72 h secondary horizons, the coverage rule, the groups, the
day-clustered intervals (2,000 draws, seed 20261205), the float baselines and the Gate liquidation ground truth are as frozen. The class thresholds (0.5, 1.5, 4, 10), the scenarios,
the fuel map, the cascade, the index path, the reference price and the coverage floor (25%) are unchanged.

Nothing below was chosen from a scored outcome: no board has been scored. The reasons are the round 4 judge reports (`judging/R4-*.md`); the full description is `docs/MODEL-V1.6.md`
and the measurements are `docs/LIQ-CHECK.md` and `data/evidence/own-book-audit-2026-12-03.json` (both in the repository at the commit that carries this file). v1.6 is the model for the whole
scored period: a later change is a further addendum with its own memo, and each leaf carries the model version in `v`.

## A. What changed in the model (v1.5 to v1.6)

1. **Twin rule.** Two exchanges that each run their own matching engine (`OWN_ENGINE` in `src/lib/depth.ts`) are never one book on a depth match alone. v1.5 folded Coinbase's FIGHT book
   into Bybit's because Coingecko reported both within 0.2%; the real books differ, and the fold left Binance's index "80% measured". A repeated listing (the same daily volume to $100
   and a depth within 10%) and white-label clones still fold.
2. **Own order books replace Coingecko's +-2% figure where the exchange answers** (Gate, KuCoin, Bitget, MEXC, Coinbase from the worker; Binance and Bybit through the Mumbai job, per exchange and
   quote pair). A read book that reached +-2% replaces the figure; a book that stopped short is a lower bound and the larger of the two stands. Coingecko's figure stays on the row
   (`cgUp`, `cgDown`, `checked`). Across 416 book-sides in 30 markets the median own/Coingecko ratio was 0.44 on Gate (Coingecko overstates Gate's depth), and between 0.95 and 1.06 on Binance,
   Bybit, Coinbase, KuCoin, Bitget and MEXC.
3. **Wording.** Realised liquidations on Gate over 341 hard moves were a small fraction of the fuel map's figure (median ratio 0.0008, pooled 0.07: `docs/LIQ-CHECK.md`). Q is therefore
   described as "leveraged longs (shorts) inside the liquidation range", not as liquidations the spend "would trigger". The number, k and the classes are unchanged by this item.
4. **Display and payload fields** (no effect on k or the class): the hero sentence names only the venue that sets the rating and carries the Q basis and data ages; class stability
   ("Moderate, could be High"); the cap per path and as a multiple of the liquid depth (the index path's cap belongs to one venue's OI); the Solana-native fuel block; the no-model
   baseline ranking and the door counts; footnotes for merged underlyings and the OI convention. One sensitivity row is added (an index's unmeasured weight priced like the venue's perp
   book); it widens k and cap bands where it applies and moves no central rating.
5. `MODEL_VERSION` is `v1.6`; the Merkle leaf's `v` is `v1.6`; no leaf field is added or removed.

Effect on the headline markets. "v1.5" is the stored v1.5 rating and "twin fix" is v1.6 with only item 1, both on the live inputs of Dec 3 about 14:30 UTC (`scripts/own-book-audit.ts`,
which also reads every book itself); "v1.6 audit" is the full v1.6 on those inputs; "v1.6 at freeze" is the live v1.6 board of Dec 3 15:18 UTC. Own books move between reads (Binance's SOL books
were 25% to 90% deeper at the later read), so the freeze column is the one to read as the model's current state.

| Market | v1.5 | twin fix | v1.6 audit | v1.6 at freeze |
|---|---|---|---|---|
| FIGHT | Extreme, down, k 54.1 | k 38.5 | Extreme, k 37.0 | Extreme, k 30.2 (spot path) |
| SOL | Moderate, down, k 1.47 | k 1.47 | High, k 1.61 | Moderate, k 1.20 ("could be High") |
| SOON | Extreme, down, k 35.9 | k 35.9 | Extreme, k 54.5 | Extreme, k 34.2 |
| BAN | Extreme, down, k 49.8 | k 49.8 | Extreme, k 55.4 | Extreme, k 56.1 |

On the audit inputs one class changes across the 30 markets (SOL, Moderate to High; the board before the change counted 0 Low, 15 Moderate, 4 High, 5 Very High, 6 Extreme). At freeze the
rated board counts 0 Low, 15 Moderate, 2 High, 4 Very High, 6 Extreme (27 rated); the rank correlation of k with the no-model baseline is 0.91 and the index sets 16 of the 27 ratings.

## B. What is added to the forward scoring

Nothing. The windows, events, baselines (k, OI over depth, volatility, OI over market cap, OI over volume) and the descriptive Gate liquidation measurement are scored as in addenda 2 and 3.
The model version of each leaf is `v1.6` for every scored board (the first scored board is the Dec 5 00:05 UTC board); boards before it are not scored.

## C. Freezing

The SHA-256 of this file (LF-normalised) is written into a devnet SPL Memo `tinderbox:prereg:v1.6:<sha256>` before Dec 5 00:00 UTC and stored in `record/prereg-addendum-5.json`,
served by `/api/v1/forward` (`addenda`). The cluster is read from `SOLANA_CLUSTER` (devnet during the build).
