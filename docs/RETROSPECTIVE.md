# Retrospective check of the v1.3 ranking (Dec 3 2026)

**What this is, and is not.** A descriptive, cross-sectional check, run with the frozen v1.3 model on the board of Dec 3 11:13 UTC
(29 rated markets; `scripts/retrospective.ts`, evidence in `data/evidence/retrospective-2026-12-03.json`). For each market it asks whether the
markets that rate high are the ones that had violent hours in the last 14 days of Coingecko hourly prices. It is **not a forecast test**: Coingecko
keeps no open-interest history, so today's OI and depth are not the OI and depth of those 14 days; the ranking is scored against a past it was not built
from. A 60 to 90 day back-test with historical OI is not possible with the data Tinderbox can read, and we do not pretend otherwise. The forward test
(`docs/PREREGISTRATION.md` and its addenda) is the real out-of-sample test; its first scored board is Dec 5 00:05 UTC.

**Event.** "Had at least one hourly move of 8% or more in the last 14 days" (8 of 29 markets), and "had one in the rated direction" (5 of 29).
**Scores compared.** k (v1.3); OI over 2% depth (the simplest ratio the model is built from); 14-day realised hourly volatility (the obvious baseline,
and close to the event's own definition). Intervals resample markets (n = 29, so they are wide).

| Score | AUC, any hard hour (95% interval) | AUC, hard hour in the rated direction |
|---|---|---|
| k (v1.3) | 0.79 (0.61 to 0.94) | 0.85 (0.70 to 0.97) |
| OI / depth | 0.77 (0.56 to 0.94) | 0.86 (0.71 to 0.97) |
| 14-day realised volatility | 0.98 (0.93 to 1.00) | 0.97 (0.88 to 1.00) |
| k minus volatility | -0.19 (-0.37 to -0.04) | -0.12 (-0.28 to 0.02) |

Rank correlation with the number of hard hours: k 0.46 (0.17 to 0.69), OI/depth 0.44 (0.10 to 0.70), volatility 0.76 (0.53 to 0.89); k and
volatility correlate at 0.36.

**Honest reading.**
- High-k markets do tend to be the ones with a violent past (AUC about 0.8, interval above 0.5), so the ranking is not noise.
- Realised volatility explains the same event much better than k does. That is expected: the event is a function of volatility, and k is a ratio of
  fuel to depth, not a volatility forecast. k does not beat volatility here, and k is barely better than its own ingredient OI/depth.
- What k is for is not "which token moves most" but "where a given move is amplified by forced liquidations". This check cannot test that. The forward test
  scores flare-ups (a hard move with an OI drop) and a move in the rated direction, and (addendum 2) reports k against both baselines with day-clustered
  intervals, so by Dec 15 there will be a few days of out-of-sample data on whether k adds anything beyond volatility. Four days of 30 markets will
  probably not settle it either way, and the record page says so.
- The five case files (JELLYJELLY, POPCAT, FARTCOIN, Mango, and the Hyperliquid episodes) are reconstructions from cited reports with no OI history. They are
  narrative evidence for the mechanism, not a calibration set, and they are not re-run under v1.3.

Re-run with `npm run retrospective` (needs the live bucket) or on the sealed data with `STORE` unset; numbers move a little with every board.
