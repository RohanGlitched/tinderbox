// Tinderbox worker: one process, jobs run one at a time on a schedule, a re-rate after each.
//   underlyings  5 min    1 Coingecko call
//   fast        15 min   top 6 markets: own books and exchange OI, no Coingecko calls (worker/fast.ts)
//   venues      15 min   10 calls + Hyperliquid
//   depth        2 h     universe, oracle depth, pools, prices (~60 calls) + HL book
//   ladders      2 h     Jupiter quote ladders (no Coingecko calls)
//   jupperps     2 h     Jupiter Perps open interest and position scan (mainnet, read-only RPC)
//   key          1 h     Coingecko spend meter
//   commit      daily    00:05 UTC, board Merkle root in a devnet SPL Memo
//   score       30 min   forward-test scoring (worker/forward.ts)
//   watch        1 min   Fire Watch payment checker + alerts (worker/watch.ts)
// Last-run times live in the store, so a restart never re-runs a job that ran recently (that would
// burn Coingecko credits). A hard daily cap on Coingecko calls is enforced in src/lib/sources/cg.ts
// (CG_DAILY_CAP). Usage: npx tsx worker/daemon.ts
import { log } from "./env";
import { refreshDepth, refreshUnderlyings, refreshVenues } from "./pipeline";
import { refreshMicro } from "./micro";
import { refreshFast } from "./fast";
import { runDrift } from "./drift";
import { runJupiterPerps } from "./jupperps";
import { runLadders } from "./ladders";
import { rateAll } from "./rate";
import { syncLedger } from "./ledger";
import { commitBoard } from "./commit";
import { getStore } from "../src/lib/store";
import { BudgetExceeded, callsToday } from "../src/lib/sources/http";
import { cgApi } from "../src/lib/sources/cg";

const MIN = 60_000;
type Job = { name: string; every: number; run: () => Promise<unknown>; rate?: boolean; fast?: boolean; when?: () => boolean };

let scoreJob: (() => Promise<unknown>) | null = null;
let watchJob: (() => Promise<unknown>) | null = null;

const utcMinutes = () => {
  const d = new Date();
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};

const jobs: Job[] = [
  { name: "depth", every: 120 * MIN, run: () => refreshDepth(), rate: true },
  { name: "micro", every: 120 * MIN, run: refreshMicro, rate: true },
  { name: "ladders", every: 120 * MIN, run: () => runLadders({ between: runFastJobs }), rate: true },
  { name: "jupperps", every: 120 * MIN, run: () => runJupiterPerps(), rate: true },
  { name: "venues", every: 15 * MIN, run: refreshVenues, rate: true, fast: true },
  { name: "drift", every: 30 * MIN, run: () => runDrift(), fast: true },
  { name: "fast", every: 15 * MIN, run: refreshFast, rate: true, fast: true },
  { name: "underlyings", every: 5 * MIN, run: refreshUnderlyings, rate: true, fast: true },
  {
    name: "key", every: 60 * MIN, fast: true,
    run: async () => {
      const r = await cgApi.key();
      await getStore().putJSON("record/cgkey.json", { at: r.fetchedAt, ...r.data });
    },
  },
  { name: "commit", every: 5 * MIN, run: () => commitBoard({ oncePerDate: true }), when: () => utcMinutes() >= 5 },
  { name: "score", every: 30 * MIN, run: async () => scoreJob?.(), fast: true },
  { name: "watch", every: 1 * MIN, run: async () => watchJob?.(), fast: true },
];

type State = { lastRun: Record<string, number> };
let state: State = { lastRun: {} };
const running = new Set<string>();
let busy = false;

async function loadState() {
  state = (await getStore().getJSON<State>("worker/state.json")) ?? { lastRun: {} };
}
async function saveState() {
  await getStore().putJSON("worker/state.json", state);
}

async function runJob(j: Job) {
  if (running.has(j.name)) return;
  running.add(j.name);
  const t0 = Date.now();
  const cg0 = callsToday("coingecko");
  try {
    await j.run();
    if (j.rate) await rateAll({ quiet: true });
    state.lastRun[j.name] = Date.now();
    await saveState();
    const used = callsToday("coingecko") - cg0;
    if (j.name !== "watch" && j.name !== "score") log(`job ${j.name} ok in ${((Date.now() - t0) / 1000).toFixed(1)} s, ${used} Coingecko calls (today ${callsToday("coingecko")})`);
  } catch (e) {
    if (e instanceof BudgetExceeded) log(`job ${j.name} skipped: ${e.message}`);
    else log(`job ${j.name} FAILED: ${(e as Error).message}`);
    // a failed job is retried after a short wait, not hot-looped
    state.lastRun[j.name] = Math.max(state.lastRun[j.name] ?? 0, Date.now() - j.every + Math.min(j.every, 3 * MIN));
  } finally {
    running.delete(j.name);
    await syncLedger();
  }
}

const due = (j: Job) => Date.now() - (state.lastRun[j.name] ?? 0) >= j.every && (!j.when || j.when());

/** Run the quick jobs that are due. Called between markets of a long Jupiter sweep. */
async function runFastJobs() {
  for (const j of jobs.filter((x) => x.fast && due(x))) await runJob(j);
}

async function tick() {
  if (busy) return;
  busy = true;
  try {
    for (const j of jobs) if (due(j)) await runJob(j);
  } finally {
    busy = false;
  }
}

async function main() {
  const cap = process.env.CG_DAILY_CAP;
  log(`tinderbox worker starting; store=${process.env.STORE ?? "local"}, Coingecko cap ${cap ?? "none"}/day`);
  try {
    scoreJob = (await import("./forward")).scoreForward;
  } catch (e) {
    log(`forward scoring not loaded: ${(e as Error).message}`);
  }
  try {
    watchJob = (await import("./watch")).watchTick;
  } catch (e) {
    log(`watch checker not loaded: ${(e as Error).message}`);
  }
  await loadState();
  // the first universe must exist before the fast jobs can run
  if (!(await getStore().getJSON("universe/latest.json"))) state.lastRun = {};
  await tick();
  setInterval(() => void tick(), 20_000);
}

process.on("unhandledRejection", (e) => log("unhandled rejection:", (e as Error)?.message ?? e));
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
