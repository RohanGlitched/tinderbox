# Pre-registration addendum 4: model v1.5

Written Dec 3 2026, before the forward test starts (first scored board: Dec 5 00:05 UTC). The pre-registration (`docs/PREREGISTRATION.md`), addendum 1 (model v1.2),
addendum 2 (model v1.3 and the scoring additions) and addendum 3 (model v1.4 and the float and Gate-liquidation scoring, `docs/PREREGISTRATION-ADDENDUM-3.md`) stand.
This addendum supersedes addendum 3 on the model under test: **boards from Dec 5 00:05 UTC are rated by model v1.5**. It changes **no event definition, horizon,
threshold, baseline or scoring rule**: hard move M (8% in an hour), flare-up F, the directional events, the 24 h primary and 72 h secondary horizons, the coverage rule,
the groups, the day-clustered intervals (2,000 draws, seed 20261205), the float baselines and the Gate liquidation ground truth of addendum 3 are as frozen.

Nothing below was chosen from a scored outcome: no board has been scored. The reasons are the five round 3 judge reports (`judging/R3-*.md`) and `docs/NUMBERS-AUDIT.md`
(round 3); the full description is `docs/MODEL-V1.5.md` (in the repository at the commit that carries this file). v1.5 is the model for the whole scored period: a later change is a
further addendum with its own memo, and each leaf carries the model version in `v`.

## A. What changed in the model (v1.4 to v1.5)

1. **Index legs priced.** Off-Solana DEX constituents of a venue's index are priced from Coingecko onchain pools (constant product on the pools' reserve); a perp used as a
   reference is priced from that venue's own perp book. An index measured on under 80% of its weight is a lower bound: reported, never used to set the rating or the headline
   (`pathUsed`, `lowerBound` per side).
2. **`legCap`** (the deviation at which an index methodology drops a constituent): Cautious 2%, Central 3%, Hot 10% (v1.4: 3, 5, 10).
3. **Reference price:** the median of up to about 20 venue prices (last, index, Hyperliquid mark and oracle) within 25 minutes of each other, outliers beyond 8% dropped,
   instead of one 5-minute Coingecko price. k and the spark are published with an interval (the reference window and every sensitivity row); the leaf carries the central k.
4. **Open-interest convention:** Bitget and KuCoin Futures counted at the exchanges' own figures (twice Coingecko's); MEXC, Bybit and Hyperliquid as Coingecko reports them;
   Binance and Gate agree with Coingecko. Evidence and ablations in `docs/NUMBERS-AUDIT.md`.
5. **Hedged share capped by the float:** at most circulating market cap divided by traced OI (never raises a share).
6. **Depth hygiene:** an exchange keeps its deepest quote book (v1.4: most volume); two exchanges whose up and down depth are both within 3% are one book regardless of volume.
7. **Leverage:** Binance and Bybit contract maxima (read by the Mumbai job) are merged; 20x remains the assumption where a venue publishes none.
8. Merkle leaf gains `lowerBound`; `v` is `v1.5`. Class thresholds (0.5, 1.5, 4, 10), the scenarios apart from `legCap`, the fuel map, the cascade, the coverage floor (25%) and the
   sensitivity grid are unchanged.

Effect on the headline markets (sealed v1.4 board, Dec 3 12:46 UTC inputs, against the live v1.5 board at 13:45 UTC; the inputs are an hour newer):

| Market | v1.4 | v1.5 |
|---|---|---|
| FIGHT | Extreme, down, k 58.8 | Extreme, down, k 47.4 (band 14 to 77) |
| SOL | Moderate, down, k 1.12 | Moderate, down, k 1.00 (band 0.60 to 3.15) |
| SOON | Extreme, down, k 77.6 | Extreme, down, k 35.5 (band 10.6 to 68.8) |

## B. What is added to the forward scoring

Nothing. The windows, events, baselines (k, OI over depth, volatility, OI over market cap, OI over volume) and the descriptive Gate liquidation measurement are scored as in
addenda 2 and 3. The model version of each leaf is `v1.5` for every scored board (the first scored board is the Dec 5 00:05 UTC board); boards before it are not scored.

## C. Freezing

The SHA-256 of this file (LF-normalised) is written into a devnet SPL Memo `tinderbox:prereg:v1.5:<sha256>` before Dec 5 00:00 UTC and stored in
`record/prereg-addendum-4.json`, served by `/api/v1/forward` (`addenda`). The cluster is read from `SOLANA_CLUSTER` (devnet during the build).
