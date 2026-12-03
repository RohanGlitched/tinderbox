# Pre-registration addendum 1: model v1.2

Written Dec 3 2026, before the forward test starts (first scored board: Dec 5 00:05 UTC). The pre-registration
(`docs/PREREGISTRATION.md`, hash and devnet memo in `record/prereg.json`) is unchanged. This addendum states
that the model under test is **v1.2**, not v1.1, and why. Event definitions, horizons (24 h primary, 72 h
secondary), the hard-move threshold (M, 8% in an hour), the flare-up definition (F), the scoring rules and the
statistics are exactly as pre-registered.

## What changed from v1.1 to v1.2

1. **Spot depth uses every usable USD-stable spot book Coingecko lists for the token**, not only the venues in
   Hyperliquid's oracle set. v1.1 took Hyperliquid's reference venues; for a token that is not on Hyperliquid
   that set is arbitrary (SOON: three small books, $7k up, against 14 usable books totalling $64k up). The
   oracle-set figure is kept as an ablation ("Oracle-venue spot only").
2. **A sanity gate runs on every rating** (`src/lib/gate.ts`). Each flag carries a reason. "Block" flags list the
   market as *Cannot rate*: it stays on the board, is left out of the class counts, the Danger-today line and the
   Merkle leaves, and so is never scored. Blocks: no OI; no spot listing and no Jupiter ladder; depth under
   0.002% of OI for a 2% move; Jupiter price more than 15% from Coingecko's; 90% or more of the aggregate OI on
   venues Tinderbox cannot read; an input more than four times past its age limit. Warns and infos are shown
   beside the rating.
3. Counting rule that follows: only rated markets enter the forward test. A market that is Cannot rate on a
   given board has no row to score.

## Why now, and what it does not touch

Found by checking the headline market (SOON) against Coingecko's per-venue order-book costs, the exchanges' own
books and open-interest APIs, and fresh Jupiter quotes (`docs/NUMBERS-AUDIT.md`). The change was made on Dec 3
from that evidence, not from any outcome: no flare-up has been scored yet. Nothing here uses a price move.

## Freezing

The SHA-256 of this file (LF-normalised) is written into a devnet SPL Memo `tinderbox:prereg:v1.2:<sha256>`
before Dec 5 00:00 UTC, and stored in `record/prereg-addendum.json`. Boards from Dec 5 00:05 UTC are scored
under v1.2. Any later change is a further addendum with its own memo, and the scoring page states which version
each board used (every leaf carries `v`).
