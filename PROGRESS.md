# Tinderbox progress

Last updated: 2026-12-03, phase 2 backend live (see "Phase 2 status" below).

## Done (phase 1)

**Data clients** (`src/lib/sources/`), all server-only, with a disk cache, backoff that honours Retry-After, and a per-call ledger (`data/store/ledger/{day}.jsonl`):
- Coingecko Pro: gated at 2 in flight, 350 ms spacing and 90 a minute.
- Jupiter: keyless lite-api at 0.45 rps, switching to the keyed API at 0.9 rps once `JUPITER_API_KEY` is set.
- Hyperliquid info, and Solana RPC (mainnet reads, devnet writes).

**Storage** (`src/lib/store/`): one `Store` interface. `LocalStore` writes to `data/store/`. `GcsStore` is a stub that throws, to be filled in phase 2. `STORE=gcs` switches between them.

**Universe** (`worker/scan.ts`):
- Coingecko derivatives underlyings → coin → Solana mint → native check → pools ≥ $50k. That gives 29 rated markets today, with exclusions listed with reasons.
- Contract-multiplier folds: 1000BONK and kBONK fold into BONK, and every fold is listed.
- Hyperliquid OI convention measured: the HL API reports 1.991× what Coingecko reports (median of 174, p10–p90 about 1.99–2.01). We use Coingecko's one-sided figures everywhere; the two-sided case is an ablation.

**Firebreak**: `worker/ladders.ts` runs 16 Jupiter quotes per token ($100 → $1M, both sides). Saturation is handled: a no-route rung caps the Solana leg instead of extrapolating it.

**Model v1** (`src/lib/model/model.ts`, pure functions, 10 vitest tests):
- Fuel L(x) is volume-weighted entries over a 14-day hourly chart, truncated to each venue's leverage cap, with a 1% brink.
- Firebreak F(x) is the oracle-venue ±2% depth extrapolated by (x/2%)^e, plus the Jupiter marginal curve.
- Spark@Q, ignition k, the cascade, and three scenarios (Cautious, Central, Hot).
- Classes are frozen at 0.5 / 1.5 / 4 / 10. The Extreme override is narrowed to Solana-only firebreaks.
- Suggested OI cap = OI × 1.5 ÷ k.
- Book spark for Hyperliquid markets.

**Rater** (`worker/rate.ts`):
- Writes the board, the market files and a timestamped board history, with a Merkle root over canonical JSON.
- `npm run reproduce` recomputes every market and the root from stored data: 174/174 checks match and the root matches.

**Calibration Loop A**: reserve math (all pools as one constant-product pool, 0.25% fee) against live Jupiter quotes, on every sweep, logged to `data/store/calibration/log.jsonl`.

**Case files** (`worker/casefiles.ts` and `src/lib/cases.ts`):
- JELLYJELLY, POPCAT, FARTCOIN and Mango, each with every figure cited and conflicts listed. Citations were checked by a separate reader, and corrections were applied.
- Back-test inputs: Kyle's λ from GeckoTerminal minute bars between T−48 h and T−24 h, and pool volume coverage. CEX depth at T−24 h is labelled an estimate.

**Site** (Next 15, plain CSS tokens, light and dark, 390 px with no sideways scroll):
- Pages: the landing page with the Danger board, a page per market, the spark calculator with the cascade staircase and a live Jupiter check, case files, the record (roots with in-browser verification, pre-registration, calibration, call ledger), a five-tab field guide (rating, model with a live worked example, data with exact endpoints, API with a computed sample, limits and changelog), Fire Watch, pricing, about, and a not-found page.
- API: `/api/v1/board`, `/api/v1/market/[coin]`, `/api/v1/spark`, `/api/v1/record` and `/api/jupcheck`.
- Solana Actions: `/actions.json` and `/api/actions/watch` (GET card; POST builds a devnet transaction with compute budget + ATA-idempotent + `transferChecked` 1 USDC + Memo). The POST is tested: it refuses cleanly when the payer has no devnet USDC.
- Daily commit worker (`worker/commit.ts`): devnet only. Keys are kept under `%USERPROFILE%\.long-tail\tinderbox\`. It archives the board leaves so the root can be verified in the browser.

**Build and screenshots**: the production build passes. Screenshots are in `shots/` at 1440 and 390, light and dark, for 9 pages (36 files). `npm run shots` checks for sideways scroll and console errors on every page, and the last run was clean apart from the docs model table, which was fixed after it.

## Today's board (2026-12-02 09:50 UTC; scan 09:48, Jupiter ladders 09:31–09:49)

Danger today: **Extreme**, FIGHT ▲ short squeeze.
- Leveraged OI is $179.6M. Q is $18.0M, reached at +4.3%.
- Spark@Q is $131k ($126k oracle venues, $5.1k Solana), so k = 137.
- Counts: Extreme 7, Very High 9, High 6, Moderate 6, Low 1.
- FIGHT stays Extreme on the ten scanned venues alone (k about 30).

Calibration over 29 token sweeps (1 sweep hour):
- Mean absolute error 5.90 pp up to $250k, 23.07 pp including $1M.
- By pool type: constant product 1.47 pp (n=156, bias +0.27), concentrated 8.73, DLMM 12.01, other 6.83.

## Coingecko calls

- Tinderbox ledger: 254 calls on Dec 2 from 09:26 UTC, plus 1 `/key` call. The research spikes before that made about 85 calls (83 saved responses in `spikes/raw/`).
- `/key` at 09:26 UTC: 878 calls this month on the shared key (all four entries), 499,122 remaining.
- Tinderbox budget: ≤ 90,000 a month.

## Decisions

- **Single package, not a pnpm workspace.** pnpm is not installed. Scripts mirror the spec.
- **Coingecko one-sided OI everywhere.** HL's API figure is about 2×; this is shown as an ablation.
- **Extreme override narrowed.** The literal rule (spark < $100k and Q ≥ $1M) rated every CEX-listed micro-cap Extreme. It now applies only when oracle-venue depth on that side is under $10k. Logged in the changelog.
- **OI cap from k, not from "Spark ≥ $1M".** Spark@Q does not depend on OI, so the spec's definition has no solution. The cap is OI × 1.5 ÷ k.
- **Case CEX depth is one uniform estimate** (today's depth/volume ratio × volume at T−24 h), labelled as such. An earlier claim that JELLY had no CEX spot was removed.
- **Raw spike dumps are not committed.** They are bulky, and they are raw API responses. The scripts are kept.

## Open questions and known caveats

- FIGHT and STONK aggregate OI is 4.5× and 13.8× the ten scanned venues: Coingecko counts venues we don't scan. Shown as the "Only the ten venues we scan" ablation.
- The STONK pool reserve ($348M on stonkfun) looks wrong in the source data.
- SOL rates Very High because the hedged share is the same for every token. Majors carry far more basis OI.
- The oracle-venue set is Hyperliquid's, even for markets not on Hyperliquid.
- Aggregate funding units from Coingecko don't match the venue figures (−0.58% vs +0.09% for FIGHT). Funding is shown as wind only, never rated.

## How to run

```
npm ci
cp .env.example .env.local      # fill COINGECKO_API_KEY etc. (names only in the example)
npm run scan && npm run ladders && npm run rate   # ~4 min, ~250 Coingecko calls, ~470 Jupiter quotes
npm run casefiles                                  # case back-test inputs
npm run reproduce                                  # recompute board + root from stored data
npm test && npm run typecheck && npm run build
npm start                                          # :3104 (never build while dev runs)
npm run shots                                      # needs npm start; writes shots/
npm run commit:devnet                              # needs devnet SOL on the lookout key
```

## Human tasks

1. Fund the devnet lookout `6F8ciQYZsxN6jjsXokVya6RjLJmSXn2SGXLpSWMSy2Hk` at faucet.solana.com (the RPC faucet returns 410). Then run `npm run commit:devnet`.
2. Get devnet USDC (Circle faucet, mint `Gh9ZwEmdLJ8DscKNTkTqPbNwLNNBjuSzaG9Vp2KGtKJr`) into a test wallet to try the Blink end to end.
3. Jupiter API key (free tier) → `JUPITER_API_KEY`.
4. Helius free RPC → `SOLANA_RPC_MAINNET`.
5. A GCP bucket and workload identity for `GcsStore`.
6. A Telegram bot token (BotFather).
7. A Vercel project, then Dialect Blinks registry registration for the X unfurl.
8. Agree the Coingecko split across the four entries (Tinderbox ≤ 90k a month).
9. Optionally, a public contact email (`NEXT_PUBLIC_CONTACT_EMAIL`) for the desk tiers.

## Phase 2 plan (original)

1. Fill in `GcsStore` and run the worker loop on a VM: underlyings every 5 minutes, tickers every 15, depth and ladders every 2 hours, rate after each, and the daily commit.
2. Freeze the pre-registration on Dec 5 00:00 UTC (file + memo). Then the flare-up detector and forward-test scoring (counts, base rates, Brier).
3. Loop B: drift of stored ladders against fresh quotes over time.
4. A Telegram watcher and the payment checker (`getSignaturesForAddress` on the treasury ATA, finalized only), plus subscription lookup on /watch.
5. Depth for venues beyond the oracle set, and a decision on whether aggregate OI from unscanned venues should count.
6. A per-token hedged share (at least for majors), and per-venue market pages (`/m/[coin]/[venue]`).
7. The judge-agent loop on the live site. Then README screens, the demo video, and mainnet (with an estimate and the user's OK first).

## Phase 2 status (Dec 3 2026, backend agent)

**Live.** Worker `tinderbox-worker` (systemd) on VM `longtail-workers`, running HEAD of `main`; store is `gs://tinderbox-board-1948` (the same keyless path from the laptop, the VM and Vercel). Site https://tinderbox-six.vercel.app reads the bucket (ISR 60 s, APIs CDN-cached with `s-maxage`, checked: `/api/v1/board` and `/api/v1/forward` PRERENDER, `/api/v1/watch` HIT, `/board` and `/record` PRERENDER).

| Job | Cadence | Coingecko calls | Notes |
|---|---|---|---|
| underlyings | 5 min | 1 | aggregate OI, 1 h / 24 h OI change, price; appends a sample line to `samples/<date>.jsonl` (what the forward test is scored on) |
| venues | 15 min | 10 | per-venue OI, plus Hyperliquid context (free API) |
| depth | 2 h | about 80 (universe, oracle-venue depth, Solana pools, entry prices every 4 h) | HL book, mint info (public RPC, reads only) |
| ladders | 2 h | 0 | Jupiter, 1 request a second, about 7.5 min for 30 markets; yields to the 5-minute jobs between markets |
| key | 1 h | 1 | spend meter into `record/cgkey.json` |
| commit | daily, checked every 5 min after 00:05 UTC | 0 | devnet SPL Memo with the board Merkle root, once per UTC date |
| score | 30 min | 0 | forward test into `record/forward.json` |
| watch | 1 min | 0 | Fire Watch payment checker and Telegram alerts (Telegram off until `TELEGRAM_BOT_TOKEN` is set) |

Coingecko budget: the daily cap is in code (`CG_DAILY_CAP=2600`, `BudgetExceeded` in `src/lib/sources/http.ts`, counted from the ledger so a restart keeps counting). Last-run times are stored in `worker/state.json`, so a restart never re-runs a recent job. Expected steady state about 2,250 calls a day (288 + 960 + 12 x 80 + 24 + misc); measured numbers are in the next section.

**Pre-registration (frozen Dec 3 09:36 UTC, before the Dec 5 00:00 UTC scoring start).** `docs/PREREGISTRATION.md`, SHA-256 `ffccf13e309c09d546418460da18f3ae4668f8b4be52dda9805fa535eb4ca7bd` (LF-normalised, equals `git show HEAD:docs/PREREGISTRATION.md | sha256sum`). Devnet memo `tinderbox:prereg:v1:<sha256>`, signature `2W2e3PBMm5mTncziGvCnMXEn11yEdFQBpNkooc54FaMjRZL5iz7aGicqmvfGi4RKZsHMPWf6hvuNmktTvcyUurmY`. Stored in `record/prereg.json`. Changes from SPEC 2.8, on purpose: primary horizon 24 h (non-overlapping units, more power) with 72 h as secondary; the event is split into hard move (M) and flare-up (F = M plus OI 1 h change <= -8 %); the Brier map is fitted only after 5 flare-ups.

**First devnet memo (dry run of the daily commit, Dec 3 board):** `5LNS9tfrazJqwQsG7HAqvQVznsCkix7XurZiEEmCTjr2Rrd726z5VtkK5Sp8XARXMpf1EsnVyNMaUqsgFGLrDSJX`. The lookout key already held 5.2 devnet SOL; 0.03 SOL was also sent from Sworn's notary key (which only had 0.043, not 0.5). The next daily memo is Dec 4 about 00:05 UTC (first scored board Dec 5).

**Decisions made**
- **Hyperliquid OI:** the HL API figure is two-sided (twice the contracts outstanding). Four of four isolated FOGO trades moved it by exactly 2.00x the one-sided change (`docs/HL-OI-CONVENTION.md`, `data/evidence/`). Coingecko's figure (half of it) is the one-sided one, and is used everywhere as before. The ratio 1.99 on the board is the convention gap.
- **Per-token hedged share (model v1.1):** majors (aggregate OI >= $1B or oracle-venue +-2% depth >= $10M; today only SOL) use hedged 0.85 / 0.75 / 0.55 (Cautious / Central / Hot), everyone else keeps 0.7 / 0.5 / 0.3. SOL moved from Very High (k 4.1) to High (k 2.27). Assumption, not a measurement. `paramsFor()` in `src/lib/model/params.ts`; the market file carries the params used.
- **Pool reserve sanity:** a pool with a reserve >= $20M and a 24 h volume under 0.1 % of it is dropped before the universe filter and the model (STONK stonkfun pools $348M/$116M on $1-8k volume; three phantom MONERO/XRP-SOL pools on SOL). Dropped pools are kept in `inputs/<coin>.json` as `poolsDropped`.
- **Funding is wind only:** the aggregate Coingecko funding mixes venue intervals and disagreed in sign with the venue figures; each market file now carries `wind` with per-venue funding (each in its own interval), OI change and HL hourly funding. Never rated.
- **Unscanned venues' OI is counted** (it is the best number available and the ablation "only the ten venues we scan" keeps FIGHT at Extreme), and flagged: `slat.unscannedShare` (FIGHT about 0.78 before, shown as a share). Not discounted, because any discount factor would be invented.
- **Staleness limits per input** (`STALE_BY_SOURCE`): underlyings 30 min, venues and Hyperliquid 60 min, depth, pools and Jupiter 3 h, prices 8 h. The old single 2 h limit would have greyed ratings in the minutes before each 2-hour refresh. Measured drift (Loop B) will tell whether 3 h is right.
- **Jupiter:** `api.jup.ag/swap/v1/quote` answers keyless today (and shares its rate limit by IP with lite-api); `x-ratelimit-*` headers show 100 per window. Paced at 1 request a second; falls back to lite-api on 401/403. No key needed yet; with `JUPITER_API_KEY` set it is sent as `x-api-key`.
- **Mainnet RPC:** public `api.mainnet-beta.solana.com`, reads only, behind the gate and backoff; no Helius key.
- Model version is now `v1.1` (leaf `v` field). Rating classes (0.5 / 1.5 / 4 / 10) unchanged.

**For the UI agent (stable shapes, all server-side loaders in `src/lib/data.ts`; do not call upstream APIs from pages):**
- `getBoard(): Board | null`, `getMarket(idOrSymbol): MarketFile | null`, `getCalibration()`, `getHistory()`, `getCommits(): Commit[]`, `getLedgerTotals()` (existing).
- New: `getForward(): ForwardResult | null` (`src/lib/forward.ts`: `prereg {sha256, memoSignature, scoredFrom}`, `units`, `windows`, `summaries[]` per kind (`flare` | `move`) and horizon (24 | 72) with `groups[]` {n, events, rate, lo, hi}, `orderingHolds`, `auc`, `fit` (null until enough events) and `fitNote`, `events[]`, `samples`). Counts first, say "not enough events" when `fit` is null, show `fitNote`.
- New: `getPrereg(): Prereg | null` (`sha256`, `memoSignature`, `frozenAt`, `file`); link the signature to `https://explorer.solana.com/tx/<sig>?cluster=devnet`.
- New: `getDrift(): DriftSummary | null` (Loop B: median and p90 relative impact change per rung, Spark drift, class-change share; appears after the second ladder sweep).
- New: `getCgKey()` (spend meter) and `getWatchStatus(): WatchStatus | null`, `subscriptionsFor(wallet)`.
- `MarketFile.params` (the scenarios as used, use it instead of `SCENARIOS` for per-market what-ifs in the spark calculator), `MarketFile.wind`, `Slat.unscannedShare`, `MarketFile.version` is `v1.1`.
- APIs: `/api/v1/board`, `/api/v1/market/[coin]`, `/api/v1/spark`, `/api/v1/record`, new `/api/v1/forward` (prereg + forward + drift), new `/api/v1/watch` (status) and `/api/v1/watch?wallet=ADDR` (that wallet's subscriptions). All send `s-maxage` cache headers.
- Page copy to correct: /watch says "the Telegram bot and the payment checker are still being built": the payment checker is live on devnet and verified end to end (finalized only); the bot is disabled until a token is set (status says so: `WatchStatus.telegram.enabled`). A spark line is set with `/line SYMBOL DOLLARS` in the bot, not in the memo. The docs "2 h" staleness text is now per input (above). The Hyperliquid convention paragraph can cite `docs/HL-OI-CONVENTION.md`. The 72 h variant and 24 h primary are in the pre-registration.

**Numbers audit and model v1.2 (Dec 3, follow-up).** Full write-up in `docs/NUMBERS-AUDIT.md`; addendum `docs/PREREGISTRATION-ADDENDUM-1.md` (memo and `record/prereg-addendum.json` once frozen).
- SOON as home hero was a method artefact, not invented: depth had been read only from Hyperliquid's reference venues (Gate, KuCoin, MEXC, $7.3k up) although SOON is not on Hyperliquid; 14 usable spot books give $64.0k up. Binance has no SOON spot (perp only). Coingecko costs agree with the exchanges' own books. v1.2 uses all usable USD-stable books; the old set is the ablation "Oracle-venue spot only".
- Sanity gate (`src/lib/gate.ts`): every rating carries `slat.flags` (block / warn / info, each with a reason). `slat.cannotRate` markets stay on the board, are left out of counts, Danger-today and Merkle leaves, and are listed in `board.unrated`. Blocks: no OI, no spot and no ladder, depth under 0.002% of OI, Jupiter price over 15% off, 90% or more of OI on unscanned venues, an input 4x past its age limit. STONK and 2Z are Cannot rate today.
- Call counter: per UTC day, all sources, all hosts (`worker/ledger.ts`: each host uploads `ledger/<day>.<host>.jsonl`, readers add them). Home "Jupiter quotes" now reads from `board.callsToday`. VM ladders job: first VM run is due about 11:28 UTC (state seeded from the laptop sweep at 09:28); the VM journal shows the other jobs running.
- Open: Bybit and Bitget report about 2x Coingecko's OI (Binance 1x); unresolved convention, direction would only make ratings more severe.
- For the UI agent: `Slat.flags?: Flag[]`, `Slat.cannotRate?: boolean`, `Board.unrated?: {coin, symbol, reasons[]}[]` (show Cannot rate with the reasons, never a class), `MarketFile.depth` now has `listed, usable, binanceSpot, oracleUp, oracleDown`, `MarketFile.version` is `v1.2`.

**R1 backend fixes: model v1.3 (Dec 3, after the judges' round 1).** Docs: `docs/MODEL-V1.3.md` (what and why), `docs/PREREGISTRATION-ADDENDUM-2.md` (frozen: SHA-256 `30e4512a1da982c114318574772bacf4019509f5f93d7cf3e6e172dacd7d2e98`, devnet memo `5oECBWR6iWQLHKPxt4sPmmWQjRKVBnBdt2bCJ26gXuC9PaFGCTAtcSFTS3Enq1nQduFvrgyFeFLfApq5R5Qj78PY`, Dec 3 11:15 UTC), `docs/RETROSPECTIVE.md`, `docs/NUMBERS-AUDIT.md` (round 1 corrections).
- Model: live reference price; rating on traced OI; de-duplicated, trust-weighted spot depth; perp-book path (worse of two); measured long/short skew; derived OI cap; sensitivity table. FIGHT v1.2 Extreme k 79.6 ($167k starts $13M at +2.3%) -> v1.3 Extreme k 21.4 down / 12.7 up ($203k starts $4.3M); SOON k 18.9 -> 33.1; SOL Low 0.22/0.46 -> 0.14/0.35.
- Forward test addendum 2: `ForwardResult.v2 { primary, summaries[] }` (each `Summary2`: events, days, groups with day-clustered intervals, AUC of k / oiDepth / vol with intervals, `kMinusVol`); window fields `dirMove`, `dirFlare`, `oiDepth`, `vol24`. `/api/v1/forward` now also returns `addenda: Prereg[]` (addendum 1 and 2 with hash, memo signature, frozenAt) for /record. `getAddenda()` in `src/lib/data.ts`.
- New API `/api/v1/health` (per-source age against its limit, last run of each worker job, calls today per source, Coingecko calls vs the 2,600 cap, key usage). `getCallsOn(day)`, `CG_DAILY_CAP` in `src/lib/data.ts`.
- Fire Watch: one real devnet payment with a Tinderbox test mint is verified end to end (tx `5obP6KDWMqVtvTHBYYfgagfHb32HreHa8Ni5KetYRGPyMQSh4NedeafgqAp59HiQeEHPXNpDW8reiBkoWrhRUNW8`, test mint `7njmtyKbJoyEmVwkkco5io7TfxFtPamWEBAk6u9uPUj9`, memo for fight-2, finalized). `WatchStatus` gains `paymentsVerified` and `lastVerified {signature, coin, amountUsdc, mint, testMint, at, cluster}`: show it on /watch (label it a devnet test mint when `testMint`). Telegram stays off.
- Reproduce: `npm run seal` (maintainer, needs the bucket) copies a consistent board into `data/store`; `npm run reproduce` now also rebuilds every market from its raw inputs and curves.

**New data fields for the UI agent (all optional on old files):**
- `Slat.tracedOi`, `Slat.aggregateOi`, `Slat.tracedShare` (rated OI, aggregate, and their ratio; show the aggregate as context). Venue shares should be of the aggregate: `venue.oi / slat.aggregateOi`, with the remainder "not traced" (this fixes the 74/10/7/6/2% column beside a "73% unscanned" banner).
- `Slat.solanaPerp { oi, share, venues[] }` (Pacifica, Phoenix, Backpack: OI and share of traced OI): give it its own column or chip. `Slat.skew { measured, longShare, source }`.
- `SideSummary.path` ("spot" | "perp"), `kSpot`, `kPerp`, `sparkPerp`, `perpOi`: the rating is the worse of two firebreaks; say which one set it.
- `MarketFile.depth`: `up/down` are now deduplicated and trust-weighted; `rawUp/rawDown`, `liquidUp/liquidDown`, `oracleUp/oracleDown`, `duplicates`; each venue row has `trust`, `weight`, `dupOf`.
- `MarketFile.perp { venues[{id,name,oi,up2,down2,reach,at}], oi, up2, down2 }`, `MarketFile.ls` (Binance / Gate / Bybit positioning), `MarketFile.index[]` (each venue's index constituents and the spot depth on them: use this, not "venues behind Hyperliquid's oracle", for markets not on Hyperliquid), `MarketFile.sensitivity[] { group, label, up, down, flips }` (publish as a table, mark flips), `MarketFile.oiCap { targetK, cap, capCautious, capHot, tracedOi, aggregateOi, basis }`.
- New flags: `perp_books_missing`, `skew_assumed`, `depth_deduplicated` (info), `oi_mostly_unscanned` (warn above 50% untraced; no longer a block). `GATE.unscannedBlock` is kept at 1 only so the docs page still compiles: reword the docs sentence "when N% or more of the open interest cannot be traced ... is refused" (nothing is blocked for an untraced share now).
- `MarketFile.version` / board `version` is `v1.3`; rating history before Dec 3 was v1.0 to v1.2 (mark the break).
- UI copy to fix (pages are not mine): the "100 calls a day per IP" claim appears in `src/app/docs/[[...tab]]/page.tsx`, `src/app/page.tsx`, `src/app/pricing/page.tsx` and `src/components/Tiers.tsx`; no per-IP limit is enforced (responses are CDN-cached), so reword it as "no key, CDN-cached, please be kind". The calculator default spend should open at the market's own `worst.spark`.

**India micro job (Dec 3).** Binance and Bybit refuse the VM's US address, so their perp books, long/short ratios and index constituents are read by a Cloud Run Job in asia-south1 (Mumbai), `tinderbox-india-micro` (source in `deploy/india-micro/`: one dependency-free Node file, redeploy with `gcloud run jobs deploy tinderbox-india-micro --source deploy/india-micro --region asia-south1 --service-account tinderbox-india@project-5523359e-5941-4df4-998.iam.gserviceaccount.com --cpu 1 --memory 512Mi --task-timeout 120 --max-retries 1 --set-env-vars BUCKET=tinderbox-board-1948`). Cloud Scheduler `tinderbox-india-micro-2h` (asia-south1, `7 */2 * * *` UTC) starts it every 2 h. It reads `micro/targets.json` (written by the VM's micro job), writes `micro/india.json`; the VM's micro job merges it into the stored inputs when it is under 3 h old and then skips its own (blocked) Binance and Bybit calls. No keys: the job runs as a new service account `tinderbox-india@` with objectAdmin on `gs://tinderbox-board-1948` only (and run.invoker on the job for the scheduler); no proxies, the job simply runs in the operator's region. First run: 10.4 s, 57 books, 0 errors. Cost: 12 runs a day x about 10 s x 1 vCPU / 0.5 GiB is about 3,600 vCPU-s and 1,800 GiB-s a month against free tiers of 240,000 and 450,000; one Scheduler job (3 free); the image is a few tens of MB in Artifact Registry (0.5 GB free); egress is about 60 KB a run. Expected bill: $0.
- "100 calls a day per IP": REMOVED, not implemented. On a CDN-cached API an origin-side per-IP count would see almost nothing, and an in-memory edge limiter is per instance, so any quota claim would be false. Copy change for the UI agent (four places: `src/app/docs/[[...tab]]/page.tsx`, `src/app/page.tsx`, `src/app/pricing/page.tsx`, `src/components/Tiers.tsx`): replace "100 calls a day per IP / 100 calls a day / within 100 calls a day per address / API: 100 calls a day, no key" with "no key, CDN-cached (about a minute), please be kind", and drop "enforcement ships with the hosted version".

**Fire Watch.** `worker/watch.ts` reads `getSignaturesForAddress` on the treasury's USDC token account (finalized only), fetches each transaction, requires success, at least the price in USDC moved into the treasury account and a memo `tbx:watch:<coin>:<code>`, and writes `watch/subscriptions.json` (30 days from block time), `watch/status.json`, `watch/cursor.json`. Verified on devnet with a throwaway test mint (`scripts/watch-selftest.ts`): the subscription is recorded with payer, coin, code, amount, slot. The Telegram bot (`/start` gives a link code, `/line` sets a spark line; alerts when the class rises for 10 minutes or Spark@Q falls under the line) runs when `TELEGRAM_BOT_TOKEN` is set and is switched off cleanly when it is not. The real devnet USDC faucet needs a human, so the Blink itself was not run with Circle's mint.

**Still open (needs the user or later):** Telegram bot token (BotFather) in `.env.local` then redeploy; optional Jupiter key and Helius key; Coingecko share confirmation; Dialect registration; mainnet only with an estimate and the user's OK. Per-venue market pages (`/m/[coin]/[venue]`) and depth for venues beyond the oracle set are not done.

**Operate the worker:** `bash deploy/vm/deploy.sh` (committed and pushed HEAD only; sends env names from `.env.local`, the devnet lookout key, and the warm cache). Logs: `gcloud compute ssh longtail-workers --zone us-central1-a --command "journalctl -u tinderbox-worker -n 50 -o cat"`. Memory about 100-150 MB (systemd `MemoryMax=450M`). Local runs against the bucket: `STORE=gcs GCS_BUCKET=tinderbox-board-1948 npx tsx worker/<job>.ts`.

## Main session Q

Backend agent: I created only `src/app/api/v1/watch/route.ts` (plus src/lib, worker, scripts, data, docs); I did not create or change boardData.ts, fmt.ts, ui.tsx, bits.tsx, any other component or globals.css, and I have staged nothing. Pages and components are left alone from now on.

## UI rebuild (terminal)

UI agent. Design "Pro risk terminal" (dark graphite, colour only from the rating ramp, IBM Plex Sans Condensed / Mono / Sans, squarified treemap hero with inspector, keyboard control, mobile bottom sheet, command palette).

Pages: `/` (hero, ticker, method lab, proof, who it is for, Fire Watch, API teaser, pricing, FAQ, CTA), `/board` (map and sortable table), `/m/[coin]` (static, all markets), `/spark` and `/spark/[coin]`, `/cases` and `/cases/[slug]`, `/record`, `/watch`, `/docs` (five tabs, search, try-it panel), `/pricing`, `/about`, 404. All ISR (`revalidate` 60 or 300); no per-viewer upstream reads.

Rating is never colour alone: five pips, the label, and hatching on Extreme. Tile labels read "$131k sets off $18M" and "137x ignition"; k is explained in the inspector.

Checks: typecheck clean, 22 tests pass, build passes. Horizontal overflow 0 at 360, 390, 768, 1440 on /, /board, /m/fight-2, /spark, /record, /docs, /pricing, /watch. Tap targets at 390 are at least 44 px on /, /board, /docs and /m. Contrast: tile ink on fills 5.1 to 12.9 (all above 4.5), rating text colours on panels 6.2 to 11.9, tertiary text 5.8.

Requests for the backend agent (loaders, none blocking):
- `getMarketHistory(coin)`: the per-market rating history series. I read `board/history/*.json` leaves myself in `src/app/_lib/history.ts`; a loader in `src/lib/data` would replace it.
- `getRatingSnapshots()`: list of stored daily board snapshots with timestamps, for a future "rating over time" strip on /board.

Known empty states (designed, honest): forward test has 0 scored windows until the frozen prereg windows close; no devnet commitment yet; per-market history has only a couple of runs; no `record/prereg.json`.

**Polish pass (UI agent, Dec 3).** Rating ramp is now deep and desaturated (Low #5b9fb0 teal, Moderate #d8c98a sand, High #dd8a35 amber, Very High #c1442f brick, Extreme #8f2a6b plum) with a per-tile sheen, noise and 1px lighter top edge. Dark ink on the first three, white on Very High and Extreme. Colour-blind check (Machado deuteranopia, protanopia, tritanopia): the closest pair of fills stays at least 22 Lab units apart; pips, labels and Extreme hatching remain. /record and home now show the frozen pre-registration (file sha256, devnet memo with explorer link, frozen time) and "scoring starts 5 Dec, 00:05 UTC"; /watch copy says the payment checker is live and Telegram is off until a token is set. Checked against the GCS-synced store at 360, 390, 768 and 1440 (overflow 0), plus the command palette (open, filter, Enter, Esc, scrim) and a docs try-it request by hand.

**Model v1.2 in the UI (Dec 3).** Cannot-rate markets are neutral graphite tiles ("Cannot rate", dashed edge, no class), excluded from counts, hero legend, ticker, danger and calculator defaults; the inspector and /m show the block reasons; /board lists them under "On the board, but not rated". Warn flags show a "!" marker on the tile, in the inspector (first two) and in a "Read with care" section on /m. `docs/NUMBERS-AUDIT.md` renders at /docs/audit (searchable, in the palette), linked from home Proof, the footer and the cannot-rate surfaces; the gate is explained at /docs#cannot-rate. Checked with the 16 Low, 2 Moderate, 1 High, 5 Very High, 4 Extreme mix at 360 to 1440, overflow 0.

## UI round 4 (R1 design fixes)
Spark default spend now ignites (niceSpend) with an inline step note and a Try button; /m sections trimmed (venue and depth tables top 8, history top 5, method/calibration/inputs folded, ladder beside calculator, sticky section nav, ~6.1k px); light theme + toggle (follows prefers-color-scheme, key tinderbox-theme); mobile 44px targets, 11px minimum text, Other-markets chips on the map, Table default at 480px and under; home start-here strip, one-line pricing; Fire Watch card on the board palette. Waiting on model v1.3 fields (see "For the UI agent").

## UI: model v1.3 wired in (Dec 3, UI agent)
/m shows traced vs aggregate OI (with the under-half warning), the spot and perp-book paths side by side (which one set the rating), measured vs assumed positioning with the top-trader and account tables, perp books and each venue's index constituents, the sensitivity table (flips marked, folded), the derived OI cap with its range and basis, and venue shares of the aggregate with a Not traced row. Header freshness badge reads /api/v1/health. /record has addenda 1 and 2 (hash, devnet memo link), the addendum-2 baseline table when windows exist, and an honest retrospective frame. /docs gains Model v1.3 and Retrospective tabs rendered from docs/*.md. Stale copy fixed (oracle venues, per-IP limit, unscanned block). OG card uses the board palette. Sweep on the live-store copy: overflow 0 at 360/390/768/1440 on 15 pages in light and dark, taps at 390 clean.

## UI round 5 (R2 fixes, Dec 3, UI agent)
First screen leads with the most dangerous market (hero number, try-a-spend buttons, spot/perp/index k, why-worst-path line, 300% cascade-cap label, Solana share), one plain line on perp liquidation above the board, Extreme tile first, legend line for size, "!" and k. Home: "This already happened" case strip, five-step demo path and "Take the tour" step-through (TourBar, ?tour=n); mobile folds for method, proof, who, api, FAQ (home 13.4k to 8.5k px at 390). /m: three paths, six-group nav, mobile accordions (7.3k px at 390), cap band by venue with "No cap needed", OI/market cap row when the market file carries a market cap (waiting on the backend field). /watch: compact card (OG now 1200x630), delivery channels and alert record read from watch/alerts.json and watch/deliveries.json (badges say "next" until those files exist), Telegram secondary. New /position page (liquidation price to spot needed, uses /api/v1/position). /record: countdown to scoring, verify-now list, auto-verified roots with last-verified time, model-version markers, addendum 3 slot (reads record/prereg-addendum-3.json). Waiting on backend: kIndex (model v1.4), FIGHT case file, market cap, and committing the alerts/feed/webhook/position routes.

## R2 backend fixes: model v1.4 (Dec 3, backend agent)

Docs: `docs/MODEL-V1.4.md`, `docs/PREREGISTRATION-ADDENDUM-3.md` (frozen: SHA-256 `1b1d44f3061f939e62ef68d24e54291909cf056a73bd6ae2e2d0c217cac5b018`, devnet memo `UoNySoX2ev27ENSrYgBuAPwAgN7gCssuniCiR92zFh7nt5D9Q6ZfnPkZ1fxRf79c3FfJHoPV2PB7snCVWA6GfPj`, record `record/prereg-addendum-3.json`, shown in `/api/v1/forward` under `addenda`), `docs/CASE-FIGHT-2026-12-03.md`, `docs/NUMBERS-AUDIT.md` (Bitget settled). Sealed board in the repository: Dec 3 12:46 UTC, v1.4, root `1f2ff08b8387f960…`, committed on devnet after the fact (marked `sealed: true`, signature `vozUgwFa1KQRVYEMuHLDgd8jp3xRdKGFPzevjJrq3yipVn6SiUjqqn9w1SpuL4ER5iTPnMDEKhzdxxS5ZRNeimp`); the v1.3 sealed root `d9ba29eb…` was committed too (`5MebhV4FtXs8wxydvMJRCX2H5SYBYxNe1LUvxmsoYsff2jzyZw9FeNXYVLEEjVstvDF33pWBnxdrF9vqvj1q6Mws`). `record/commits.json` entries with `sealed: true` were memoed after the rating: the page must say so and must not call them pre-event commitments.

**New fields for the UI agent (all optional on old files):**
- `SideSummary.path` is now `"spot" | "perp" | "index"`; new `kIndex`, `sparkIndex`, `indexVenue` (binance / bybit), `indexLeg` (`"all legs"` or the cheapest-legs door). `Slat.worst` carries them. The gate sentence "those are the books counted" is gone.
- `Slat.float` (`{marketCap, fdv, circulating, volume24h, oiToMcap, aggregateOiToMcap, oiToVolume}`), `Slat.mergeNote` (BONK and 1000BONK), `Slat.liquid` (`{cls, k, worse}`: the liquid-set class beside the headline), `Slat.coverage` (`{tracedShare, floor}`); `Slat.cannotRate` markets with reason `coverage_below_floor` (STONK, 2Z, KMNO today: show Cannot rate and the reason, never a class).
- `MarketFile.indexPath` (per venue: legs, weights, `unmeasured`, cost table), `MarketFile.hygiene` (`duplicates`, `capped`, `capShare`, `weakShare`), `MarketFile.float`, `MarketFile.depth.venues[]` rows with `dedup` and `capped`.
- `MarketFile.oiCap`: `{cap | null, noCapNeeded, perVenue[], band {low, high, rowsNoCap}}`. Show "no cap needed" when `noCapNeeded`; show the per-venue split as shares, not tier limits.
- `Slat.solanaPerp.jupiter` (Jupiter Perps long/short OI, pool AUM, utilisation, borrow rate) and a Jupiter Perps row in `MarketFile.venues` for SOL.
- `GET /api/v1/history?coin=` -> `{points[{at, v, cls, k, side}], runs[{v, from, to, n}]}`: draw a break at each version change (`pre-v1.3` for old leaves).
- `GET /api/v1/case?slug=fight-2026-12-03` -> the FIGHT case file (event, boards with signatures, hourly snapshots, v1.3/v1.4 re-rating, Gate measured liquidations, honesty lines). Page: `/case/fight` or a section on /record.
- `GET /api/v1/position?wallet=ADDR` (mainnet, read-only): `PositionResponse {wallet, positions[PositionRow], message, method}`; each row has market, side, sizeUsd, leverage, entry, mark, `liquidationPrice`, `move`, `direction`, `tinderbox` (class, k, `spotToReach {usd, basis, text}`, `sparkFirst`, `sentence`). Without `wallet` it returns help and a demo.
- Fire Watch delivery: `GET /api/v1/watch/webhook` (how to attach; POST `{subscription, wallet, action, webhookUrl, sparkLine, signature(ed25519 of the printed message), ts}`; Discord and Slack hosts only, a test message is sent first, one webhook per subscription, the token is never shown again). `GET /api/v1/alerts[?coin=&limit=]` (alert log + delivery records), `GET /api/v1/feed[?format=rss]` (Atom default) and `GET /api/v1/feed/<coin>`. `/watch` can show the alert stream and the delivery records; the demo record is labelled "end-to-end test, local receiver" (`docs/alert-e2e-proof.json`). Telegram stays off until a bot token is set.
- `calibration.byHour[]` (per sweep hour: n, MAE, bias, byType): the Jupiter ladders are calibrated per hour.
- `GET /api/v1/health` returns `status: "sealed-snapshot"` when it reads the repository's sealed data (ages are then of the snapshot, not stale); `GET /api/v1/spark` without a coin is 400 with help.
- API responses carry `terms` / `attribution` (`src/lib/attribution.ts`: Data provided by Coingecko; on-chain data by GeckoTerminal). Docs-page wording: "Coingecko data is shown as computed ratings with attribution, cached on our side; raw Coingecko responses are not redistributed. Reuse of the ratings must keep the attribution."
- Merkle leaf (`board/leaves-latest.json`) gains `oiMcap`, `oiVol`, `gateOi`; leaf `v` is `v1.4`.

## UI round 6 (Dec 3, UI agent)
Wired v1.4: Index card reads kIndex/indexVenue/indexLeg; Cannot-rate page states the coverage-floor reason (traced share vs floor); OI / market cap from `float`; cap section uses backend `noCapNeeded`, `perVenue`, `band`. /watch reads alerts and deliveries through `getAlerts/getDeliveries`, labels the FIGHT record "test delivery, local receiver", and has a signed webhook setup form (prepare message, wallet signMessage or pasted signature, POST). New /cases/fight page from `cases/fight-20261203.json` (wrong-side framing first), FIGHT card on the home strip and /cases. /position accepts `?wallet=`, auto-selects the first rated position, shows a labelled sample when a wallet has none. Real-wallet check: CHq7sw… (2 open SOL positions) and AhHdYm… (1 SOL short) read correctly from mainnet through /api/v1/position; no API change needed.

## R3 backend fixes: model v1.5 (Dec 3, backend agent)

Docs: `docs/MODEL-V1.5.md`, `docs/PREREGISTRATION-ADDENDUM-4.md` (frozen: SHA-256 `df044b64f701d6c9a267812f9b751d9a4889b251705f93d18592fedf8ce88bca`, devnet memo `4uRpGzXepxnunvdK9yVwRhw1sVnkZVHBJw856wwb3UCyDsDoAaGyT22ephUHf2t8EB7tMXqhbadxfUJQJGehwQim`, record `record/prereg-addendum-4.json`, in `/api/v1/forward` `addenda`), `docs/NUMBERS-AUDIT.md` "Round 3" (OI convention table, reference price, freshness). Model version string is `v1.5`.

**New fields for the UI agent (all optional on old files):**
- `SideSummary` (every `slat.worst`, `slat.up|down.<scenario>`): `pathUsed` ("spot" | "perp" | "index": the path that set the rating, same as `path`), `lowerBound` (true when a worse index result exists but under 80% of its index weight is measured: show "index path is a lower bound, not used"), `indexMeasured` (0..1, the share of the reported venue index that is priced), `kIndex`/`sparkIndex`/`indexVenue`/`indexLeg` are still the worst venue index even when it is only a lower bound. Central summaries also carry `kRef {lo,hi}` (k across the reference-price window), `kBand {lo,hi}` (window plus every sensitivity row) and `sparkBand {lo,hi}` (dollars of spot, same ranges). Show k as "k 47 (14 to 77)" and the spark with its range; do not print three significant figures.
- `Slat.sentence` is the new hero text: "about $58k (range $48k to $103k) of spot selling would trigger $2.7M ...", naming only the index venue when the index path sets the number; it is an empty string for Cannot-rate markets (do not render it).
- `MarketFile.reference {price, lo, hi, n, coingeckoPrice, method, parts[{src, px, at}]}`: the reference price (median across venues) and what went into it. Show it beside the price.
- `MarketFile.indexPath[]` gains `measured` (share priced) and `lowerBound`; leg `kind` is now `"cex" | "chain" | "dex" | "perp"` (dex = an off-Solana pool priced as constant product, `up2`/`down2` are the per-side reserve in USD; its `id` reads like "PancakeSwap v3 (bsc)"; perp = a venue's perp book used as a reference). `StoredInputs.dexLegs` holds the pools.
- `FloatInfo.hedgeCap` (the most spot could hedge; the Cautious scenario's 70% is cut to it when OI is large against the float). Explain on the market page: "hedged share is capped at circulating market cap / traced OI".
- `MarketFile.venues[].px`/`idx` (last and index price per venue), `maxLev` now merged for Binance and Bybit (read from their contract specs; null = assumed 20x, e.g. Aster). The "20x assumed" wording must be shown only where `maxLev` is null.
- Ablations: two new rows ("every venue as Coingecko reports it", "Bitget, KuCoin and MEXC all at the exchanges' own figures"); the old Bitget-only row is replaced. `SensitivityRow.up|down.spark` now present.
- `/api/v1/health`: each `sources[k]` has `what` and `refreshMin`; price history limit 3 h (was 8 h); it is refreshed every 2 h.
- `/api/v1/tick?coin=SOL,FIGHT` (no coin = all rated markets): `{prices[{coin, symbol, price, source, at, ageSec}]}`, edge-cached 10 s, no Coingecko calls (Jupiter price first, Hyperliquid mids second, stored price last, each labelled). Use it for a ticking "distance to spark" on the market page.
- `/api/v1/position` without `wallet` returns `liveExample {wallet, url, picked, checkedAt, summary, message}`: a real mainnet wallet with an open Jupiter Perps position, re-picked every 2 h while it closes (stored at `solana/example-wallet.json`). Make it the default example in the position tool.
- `/api/v1/case?slug=fight-2026-12-03` works from the sealed snapshot (`data/store/cases/`); `/api/v1/record` archive route accepts `-sealed` archives (all three roots verify: `npx tsx scripts/verify-roots.ts`).
- Every `/api/v1` response sends `x-tinderbox-quota: edge-cached, no quota` and `x-data-source` headers (`src/lib/http.ts`). There is no rate limit: say "edge-cached, no quota, no key" in the docs; `DATA_TERMS.quota` has the sentence.
- Merkle leaf gains `lowerBound`; `v` is `v1.5`.

## UI round 7 (Dec 3, UI agent)
Calculator runs along the path that set the rating (spot, perp or index, switchable, rating path starred); hero chips, hero curve, /m link and inspector link all carry `side`, `path` and `usd`, and the hero curve is computed on the rating path so a chip and the calculator agree. /m firebreak and spark cards say which path they measure and give the spot-book figure beside the index one. k band (backend `kBand {lo,hi}`, else range across the three scenarios) in the hero, /m and the inspector; `lowerBound` shown on the index path, not on the band. Solana share card on /m with a one-line reason at 0% and a board-wide share; Solana lens toggle on /board (ranks by Solana-routed spark, adds a Solana spark column). Copy: "triggers Q." fixed, docs tab Model v1.4, home audit card, Telegram wording removed from the /watch transaction table, cannot-rate meta description and inspector reason, venue list now 13 venues. /watch: last-alert-sent block with a Discord-style preview, test delivery labelled. /position loads the backend live example wallet (`liveExample`) on open, with public leaderboard wallets as fallback. LivePrice polls `/api/v1/tick` every 20 s only while the tab is visible. Treemap lays out most dangerous first (area still proportional to sqrt-ish OI weight). /record: at-a-glance card in the hero, sections folded on mobile. PageHead takes `aside`.

## UI round 8 (R4 part 1+2, commits 921ec6f, 2908cd9)
Hero chip and calculator default now use the exact headline spend (as rated); explainer and caveat in the hero; SOL tile area capped (7% of weight, labelled); docs nav has Model v1.5 plus a why-worst-of-three / 300% cap / frozen panel; /record hero scoreboard (back-test, baseline 0.90, calibration, latest seal verify); desktop controls all at least 36px; mobile board top 10 plus Show all and sticky filters; /watch order and compact card; /position no-wallet 400 fixed, mainnet badge, Hyperliquid input; Calls today in footer; NEXT_PUBLIC_DEMO_URL slot (hidden until set). Pending the backend: classStability on tiles/inspector/hero, liq-check wording.

## R4 backend fixes: model v1.6 (Dec 3, backend agent)

Docs: `docs/MODEL-V1.6.md`, `docs/PREREGISTRATION-ADDENDUM-5.md`, `docs/LIQ-CHECK.md`. Commit `b14eba6` (model and fields), earlier `86aa1cd` (API: spark paths, hygiene, Hyperliquid position).

**New fields for the UI agent (all optional on old files; `MODEL_VERSION` is `v1.6`):**
- `Slat.sentence` now reads "FIGHT on Binance: about $X (range ...) of spot selling puts $Q of leveraged longs inside the liquidation range." The old "would trigger ... liquidations" wording is retired everywhere (the liquidation check found realised Gate liquidations at a small fraction of the fuel map's figure: `Board.liqCheck.medianRatio`). Use `Slat.v16.hero.sentence` (same text), `Slat.v16.hero.wording` (`verb`, `noun`, `why`) and `Board.liqCheck.wording`. Empty for Cannot-rate markets.
- `Slat.v16.hero`: `{sentence, setBy {path, venue, text}, qBasis, q, spark, k, side, agesMin {oi/underlyings, venues, depth, pools, prices, jupiter, hyperliquid, perpBooks, index}, oldestMin, wording}`. Show `setBy.text` ("Binance's index") and `qBasis` as the Q-basis line and `agesMin` as the data ages.
- `Slat.v16.classStability`: `{side, cls, k, rows, flipCount, counts, higher {cls, rows}|null, lower|null, band {lo, hi, midK, mid}|null, nextUp {cls, threshold, ratio}, nextDown, flips[{group,label,cls,k}], text, firm}`. `text` is the chip text, e.g. "Moderate, could be High" (SOL). `firm` true = show the plain class.
- `Slat.v16.capView`: `{leadWith: "band", band {low, high, rows, saturated}, cap, liquidDepth {up, down, min}, capToLiquidDepth, bandToLiquidDepth {low, high}, setBy {path, venue, scope: "venue"|"all traced venues", scopeOi}, byPath[{path, venue, k, scope, scopeOi, cap}], venueCap {venue, oi, cap}|null, note}`. When the index path sets the rating, `venueCap` is the cap on that venue's OI only (FIGHT: Binance), not on all traced OI. Lead with the band, show `capToLiquidDepth` ("cap is Nx the liquid depth").
- `Slat.v16.solanaFuel`: `{counted[{id,name,oi}], countedOi, countedShare, jupiter {longOi, shortOi, countedOi, ratedSideOi, ratedSide, kIfRatedSideCounted}|null, drift {status: "unavailable", reason}, solanaShare}`. `counted` already includes Jupiter Perps (counted as (long + short) / 2); `jupiter` shows the on-chain long and short and the rated side's own figure. Drift is not readable (its data API does not resolve and Coingecko has no tickers for it): say the Solana share is a floor.
- `Slat.v16.footnotes[{code, text}]` (POPCAT `traced_above_underlying`, BONK `merged_underlyings`) and `Slat.v16.conventionNote` (the Bitget/KuCoin x2, Bybit/MEXC/Hyperliquid as-Coingecko-reports note: put it next to the ablation table).
- `MarketFile.depth.venues[]` gains `own {up, down, reachedUp, reachedDown, at}`, `cgUp`, `cgDown`, `checked` ("own book" | "own book (lower bound)"): where the exchange's own public book was read (Gate, KuCoin, Bitget, MEXC, Coinbase; Binance and Bybit through the Mumbai job), its figure replaces Coingecko's; Coingecko's stays in `cgUp`/`cgDown`. Show "checked against the exchange's book" on those rows.
- `MarketFile.sensitivity` may gain a row "unmeasured index weight priced like the perp book".
- `Board.baselineCheck`: `{n, baseline, spearman, doors {spot, perp, index}, lowCount, rows[{coin, symbol, k, kRank, baseline, baselineRank, rankGap, door}], reading, anchors: null, anchorsNote}`. `reading` answers "0 Low: real or bias?" in a paragraph. Also returned by `GET /api/v1/record` beside `commits` and `liqCheck`.
- `Board.liqCheck`: `{at, venue, windowHours, minMovePct, marketsWithData, hours, events, medianRatio, pooledRatio, buckets[], verdict: "far-from-1"|"near-1", wording, doc}` (null until `scripts/liq-check.ts` has run).
- Twin-book rule: Coinbase (gdax) is no longer folded into Bybit on FIGHT. Two own-engine exchanges (OWN_ENGINE in `src/lib/depth.ts`) are never one book on a depth match alone.

UI round 8 part 3 (b17a7b9): model v1.6 wired: inside-the-liquidation-range wording everywhere, classStability cues (tiles, inspector, hero, market), setBy and data ages, cap band vs liquid depth, Solana floor, footnotes and convention note, own-book marks, baseline and liq-check cards on /record, v1.6 and liq-check docs tabs.

## R5 backend: model v1.7 (Dec 3, backend agent)

Model v1.7 is frozen as addendum 6 (`docs/PREREGISTRATION-ADDENDUM-6.md`, `docs/MODEL-V1.7.md`). Class thresholds, scenarios, fuel map and scoring are unchanged.

**New fields for the UI (all optional; older sealed boards lack them):**
- `slat.worst.smoothing {n, windowMin, rawK, rawCls, rawSpark, rawQ, rawSide, from, held, pub}`: the headline is the lower-median of the last 3 h of reads with 10% class hysteresis; `rawK` and `rawSpark` are the unsmoothed read, `held` is true when hysteresis kept the previous class.
- `slat.worst.range24h {n, spanH, k:{lo,hi}, spark:{lo,hi}, q:{lo,hi}}`: range over the last 24 h; show it next to every headline number. `spanH` is short for the first hours after a deploy: say "since the board started" when `spanH < 24`.
- `slat.scenarioSpread {side, cautious:{k,cls}, central, hot, text, wide}`: show it beside stability text; `wide` is true when Hot is two or more classes above Cautious.
- `board.danger.rule`: the hero eligibility sentence (leveraged OI of $5M or more and Q of $1M or more).
- `board.liqCheck`: `buckets[]` (range, events, zeroLiqShare, medianRealisedShare, meanRealisedShare, meanImpliedShare, ratioOfMeans, medianRatio, spearman, binance{events, medianTokenOiChange, medianRealisedDrop, meanImpliedShare, ratioOfMeans}), `binance{events, hardMoveEvents, medianTokenOiChangeHard, medianImpliedShareHard, fellByHalfOfImplied, fightFlush}`, `hardMoveEvents`, `hardMoveRatioOfMeans`, `spearmanPooled`, `headline` (one sentence), `whatKIsFor` ("k is a rank and a review trigger, not a liquidation estimate"), `wording`, `doc`.
- `board.anchors[] {coin, symbol, name, image, cls, k, q, spark, moveQ, levOi, side, oi, cannotRate, reasons, at, label}`: BTC and ETH, outside the ranking, the counts, the hero and the sealed root. `label` says what they are; show it. They do not rate Low (BTC Moderate, ETH High), so do not caption them "what Low looks like".
- `GET /api/v1/scoreboard`: `{asOf, state: waiting|open|scoring, scoredFrom, headline, boards{total, scored, dryRun, firstScoredBoardAt}, windows[{horizonH, total, open, scored, excluded, nextCloseAt}], primary{...auc, groups, baseRate}|null, secondary[], recentEvents[], recentWindows[], honesty}`. Shows "waiting" until the first scored board (Dec 5 00:05 UTC), then whatever the windows say.
- `GET /api/v1/badge`: shields endpoint (`https://img.shields.io/endpoint?url=https://tinderbox-six.vercel.app/api/v1/badge`): version, rated count, board age.
- Venue rows may carry `oiOwn {usd, at}` and `oiCg`: the exchange's own open interest (Binance) replaced the aggregator's figure on the six hero markets.
- `x-ratelimit-hard: 120;w=60` beside `RateLimit-Policy` (advisory 60 a minute).

**Freshness:** `worker/fast.ts` (VM) and the Cloud Run job `tinderbox-india-fast` (scheduler `tinderbox-india-fast-15m`, `MODE=fast`) re-read books and exchange OI for the top 6 markets every 15 minutes (hero first, then by class and Q). No Coingecko calls.
Anchors need the depth job (2 h): BTC and ETH have `anchor: true` in `universe/latest.json`, no Jupiter ladder.

## Solana Actions (Dec 3, Solana agent)

Full map and 60-second tour: `docs/SOLANA.md`. Proof with a fresh external signer: `docs/actions-e2e-proof.json` (faucet, Check my liquidation, Fire Watch finalized, payment checker saw it; `/api/v1/watch` paymentsSeen 3). Devnet test-USDC mint `7njmtyKb…PUj9` is now the devnet payment token (`USDC_MINT_DEVNET` on Vercel and the VM; mint authority is the faucet key).

**Links for the UI agent to surface** (all open in dial.to on devnet; cluster=devnet is already in them):
- Faucet page: `/faucet` (new, owned by the Solana agent; link it from `/watch` and the footer as "Devnet faucet").
- Get test-USDC: `https://dial.to/?action=solana-action%3Ahttps%3A%2F%2Ftinderbox-six.vercel.app%2Fapi%2Factions%2Ffaucet&cluster=devnet`
- Fire Watch: `https://dial.to/?action=solana-action%3Ahttps%3A%2F%2Ftinderbox-six.vercel.app%2Fapi%2Factions%2Fwatch&cluster=devnet`
- Check my liquidation: `https://dial.to/?action=solana-action%3Ahttps%3A%2F%2Ftinderbox-six.vercel.app%2Fapi%2Factions%2Fliquidation&cluster=devnet` (put it on `/position` next to the tool; `/position` also unfurls it through actions.json).
- Raw: `solana-action:https://tinderbox-six.vercel.app/api/actions/{faucet,watch,liquidation}`; discovery `/actions.json`.
- Proof file: `docs/actions-e2e-proof.json` (link the three Explorer URLs with `?cluster=devnet`); write-up: `docs/SOLANA.md`.

Copy rule applied to every card: measured part first, then "Modelled: ...", never "would trigger". Mainnet is read-only; the only things signed are devnet.

## R6 backend (model v1.8, frozen as addendum 7)

Frozen Dec 3 19:26 UTC: addendum 7 sha `7bc27ab138b4025ad2581af391453442eedb2329749af68b4a2f8263c4e736ac` (devnet memo `tinderbox:prereg:v1.8:<sha>`, tx 64MnSQCF...GA5Abji6AST4y1Y3MHWWA8RDBEn). Re-sealed Dec 3 19:27 UTC under v1.8: root `38b41e8d...358974`, memo tx 3t5ja489...BQ4Y. verify-roots 7/7 OK; reproduce MATCH.

For the UI agent, new fields (all display only):
* `slat.worst.smoothing`: `rawCls`, `medianCls`, `held`, `heldReason` (show it where badge and k disagree), `method: "median"`. Anchors carry `held`, `heldReason`, `rawCls`.
* `slat.worst.range24h`: `enough`, `minSpanH` (12). Hide the 24 h range when `enough` is false.
* `slat.v16.solanaFuel`: `jupiter.convention`, `jupiter.ratedSideOi`, `jupiter.kIfRatedSideCounted`, `drift` (status counted / not-listed / unverified, `oiUsd`, `ratedSideUsd`, `maxLev`, `check`), `split` (Solana-native vs other traced open interest, with a sentence).
* `slat.freshness`: `oiOwn` (own exchange OI in use), each book's `at`, Mumbai leg age. `/api/v1/health` has a `freshness` block.
* `rating/hist/<coin>.json` points: `oi`, `oiAgg`, `funding`, `price`, `spark`, `venueOi` for the 24 h charts.
* `board.liqCheck`: `bySide`, `concentration`, `windows5pct`, `spearmanCI` per bucket.
* Alerts: `review` (ok / suspect / withdrawn) on logged items; the feed hides withdrawn ones.
Drift is in the rating (`DRIFT_IN_RATING`, `src/lib/model/params.ts`); verified by Drift's accounting identity only, no external figure exists.
