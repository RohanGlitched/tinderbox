# Solana in Tinderbox

Every Solana touchpoint, what is read from mainnet and what is written to devnet, and how to try each one in about a minute.

**The rule:** Solana mainnet is read-only. Nothing is ever signed or sent on mainnet. Everything a wallet signs, and everything the server signs, is on devnet. The daily commit worker, the faucet and the e2e script check the cluster's genesis hash before they sign.

Live site: https://tinderbox-six.vercel.app. Chain ids: devnet `solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1`, mainnet `solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp` (not used for any Action).

## The map

| Touchpoint | Cluster | Read or write | Where in the code |
|---|---|---|---|
| Jupiter Perpetuals positions and pool state (program `PERPHjGBq…`, the JLP pool's custodies, oracle prices) | **mainnet** | read only (`getProgramAccounts`, `getMultipleAccounts`) | `src/lib/sources/jupperps.ts`, `src/lib/position.ts`, `/api/v1/position` |
| Jupiter swap quote ladders (the on-chain leg of the firebreak, 16 quotes per token, $100 to $1M, both sides) | mainnet (quotes only; no swap is built) | read only (HTTP) | `src/lib/sources/jup.ts`, `worker/ladders.ts` |
| SPL mint facts (supply, decimals, mint and freeze authority) for the rated tokens; the native-mint check in the universe scan | mainnet | read only (`getAccountInfo`) | `src/lib/sources/solana.ts`, `worker/scan.ts` |
| Daily Merkle root of the board in an SPL Memo, signed by the lookout key (`tinderbox:v1:<date>:<root>`), plus the pre-registration memos | **devnet** | write (server, lookout key `6F8ciQ…SMy2Hk`) | `worker/commit.ts`, shown on `/record` and verified in the browser |
| **Fire Watch**: a Solana Action. 1 test-USDC to the treasury plus a Memo `tbx:watch:<coin>:<code>` | **devnet** | write (the visitor's wallet signs) | `src/app/api/actions/watch`, `src/lib/solana-actions.ts` |
| **Fire Watch payment checker**: finalized signatures on the treasury's token account, verified transfer plus memo, 30-day subscription | devnet | read only | `worker/watch.ts`, `/api/v1/watch` |
| **Check my liquidation**: a position-aware Action. Reads the signer's mainnet Jupiter Perps position, signs a devnet memo, chains into Fire Watch | mainnet read, **devnet write** | read (server) then write (the visitor's wallet signs a memo) | `src/app/api/actions/liquidation`, `src/lib/liquidation-action.ts` |
| **Devnet faucet**: an Action and a page that mint Tinderbox test-USDC | **devnet** | write (the faucet key mints and pays the fee; through the Blink the visitor's wallet also signs a memo) | `src/app/api/actions/faucet`, `src/app/api/faucet`, `src/app/faucet`, `src/lib/faucet.ts` |
| `/actions.json` | n/a | discovery file | `src/app/actions.json/route.ts` |

Devnet keys: the lookout key (daily commits) and the faucet key (mint authority of the test token, devnet SOL only) live outside the repository (`~/.long-tail/tinderbox/`, and a sensitive Vercel variable for the faucet). Treasury: `HfnPsLwmD9Z9wyrwwMKixh8xYcVcUHyKssABmbRvy9KK` (receives only test-USDC on devnet; its key is never on the server).

## What "devnet test-USDC" is

Circle's devnet USDC needs a human faucet, so a judge cannot be handed it. Tinderbox's Fire Watch charges its own **test token** on devnet: mint `7njmtyKbJoyEmVwkkco5io7TfxFtPamWEBAk6u9uPUj9` (6 decimals, no value, not USDC). The faucet mints it. On mainnet the same code charges real USDC (`EPjFWdd5…Dt1v`); that switch is one environment variable (`SOLANA_CLUSTER`) and has not been flipped.

## Try each Blink in 60 seconds

Set your wallet to devnet first (Phantom: Settings, Developer Settings, Testnet Mode). Then open the links, in this order. They are dial.to links with the devnet cluster, so the Blink renders and signs against devnet.

1. **Get test-USDC.** https://dial.to/?action=solana-action%3Ahttps%3A%2F%2Ftinderbox-six.vercel.app%2Fapi%2Factions%2Ffaucet&cluster=devnet
   Press "Get 10 test-USDC". You also get 0.005 devnet SOL if your wallet has almost none (the faucet pays the fee and the token-account rent). No devnet SOL needed to claim. No Blink-capable wallet? Paste the address on https://tinderbox-six.vercel.app/faucet and the server sends it.
2. **Fire Watch.** https://dial.to/?action=solana-action%3Ahttps%3A%2F%2Ftinderbox-six.vercel.app%2Fapi%2Factions%2Fwatch&cluster=devnet
   Press "Watch ... for 30 days: 1 USDC". You pay 1 test-USDC; about a minute later the payment checker has finalized it and `/watch` and `/api/v1/watch?wallet=<you>` list it. (`/api/actions/watch?token=<coin>` or a market page `/m/<coin>` picks the market.)
3. **Check my liquidation.** https://dial.to/?action=solana-action%3Ahttps%3A%2F%2Ftinderbox-six.vercel.app%2Fapi%2Factions%2Fliquidation&cluster=devnet
   "Check my liquidation" reads *your* wallet. If it has no Jupiter Perps position, the answer says so and points at the example wallet: press "Try the example wallet" (a real mainnet account with a position open when last checked; it is only read). Sign the devnet memo; the next card offers "Watch this liquidation" (Fire Watch on that market). "Check a wallet" takes any address.

Raw Action URLs (for `curl` or the Blinks inspector): `solana-action:https://tinderbox-six.vercel.app/api/actions/faucet`, `.../watch`, `.../liquidation`. Each answers GET with the card and POST `{"account": "<pubkey>"}` with a transaction.

```
curl -s https://tinderbox-six.vercel.app/api/actions/liquidation
curl -s -X POST "https://tinderbox-six.vercel.app/api/actions/liquidation?wallet=<mainnet wallet with a position>" \
  -H 'content-type: application/json' -d '{"account":"<any devnet pubkey>"}'
```

## The Actions spec, point by point

- **actions.json** (`/actions.json`) maps `/watch`, `/m/*`, `/position`, `/faucet` and `/api/actions/**` to Action URLs, with the CORS headers.
- **CORS** on every Action route and on `/actions.json`: `Access-Control-Allow-Origin: *`, `Allow-Methods: GET,POST,PUT,OPTIONS`, `Allow-Headers` including `Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Action-Version, X-Blockchain-Ids`, and `OPTIONS` answered. `next.config.ts` also sets them on `/api/actions/*` as a backstop for platform errors; the site's security headers (CSP, frame denial, nosniff) are untouched.
- **`X-Action-Version: 2.4`** and **`X-Blockchain-Ids: solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1`** (devnet) on every Action response, GET and POST, errors included.
- **GET** returns `type: "action"` with `icon`, `title`, `description`, `label` and `links.actions` (`transaction` and `external-link` entries; "Check a wallet" uses a `parameters` entry with a pattern).
- **POST** returns `type: "transaction"` (a base64 transaction, `message`) or a non-2xx `{message}` the wallet shows as an error (bad account, no position, devnet down, limit hit).
- **Action chaining** (`links.next`): "Check my liquidation" returns `links.next = {type: "post", href}`. After the wallet sends the memo it POSTs `{account, signature}` to that href; the server looks the memo up on devnet (account, success, memo text) and answers with an `action` card, "Watch this liquidation", linking Fire Watch on the position's market. The faucet chains with `type: "inline"` into Fire Watch.
- Errors never leak internals; limits answer 429 with `Retry-After`.

## Check my liquidation: what it does and does not claim

- Reads the signer's open Jupiter Perps positions (mainnet, read-only) and uses the **closest to liquidation**. Liquidation price is Jupiter's own rule with the custody's live fees, borrow rate and max leverage (`docs/LIQ-CHECK.md`, `METHOD` in `src/lib/position.ts`). "Spot needed" is Tinderbox's Central firebreak, measured to ±2% and labelled extrapolated beyond it.
- The memo reads `watch my liquidation: SOL long liq 60.2261`. It is a record, not a subscription: **Fire Watch watches a market's danger class and spark, not one wallet's liquidation price**, and the chained card says so.
- A market Tinderbox does not rate (for example a bridged asset) is reported as unrated, and Fire Watch is offered on the market it rates most dangerous today, labelled as such.
- A wallet with no Jupiter Perps position gets a clear message and the example wallet; nothing is invented.

## The faucet

- Mints 10 test-USDC (plus 0.005 devnet SOL when the wallet holds under 0.002 SOL) to the claimant's associated token account, created on the faucet's rent.
- Limits: 3 claims a day per wallet, 10 a day per IP, 400 a day in total (shared counters in the store, per-instance counters in memory, IPs kept only as a short hash), and a wallet already holding 30 or more test-USDC is refused. The balance cap is read from the chain.
- The faucet refuses to run unless the cluster is devnet and the configured mint is the test mint. It never holds a mainnet key.

## End-to-end proof with an external signer

`scripts/actions-e2e.ts` runs the whole path against the live site with a fresh keypair that is not the treasury, lookout or faucet key: faucet Action, Check my liquidation Action (with its chained next card), Fire Watch Action finalized on devnet, then waits for the payment checker. The result, with every signature and its Explorer link (`?cluster=devnet`), is committed as `docs/actions-e2e-proof.json`.

## Validation

- Official tooling used: the Blinks inspector and renderer at dial.to (`https://dial.to/?action=solana-action:<url>&cluster=devnet`) and the spec's `actions.json` rules; the result is recorded in the Solana Actions section above.
- Automated: `src/lib/actions.test.ts` asserts the GET and POST shapes, the headers (`X-Action-Version`, `X-Blockchain-Ids`, CORS), the `actions.json` rules, the memo text and the message wording.
