// Case file for the Dec 3 2026 FIGHT flush (the 11:00 UTC hourly candle, -18.5%): what our boards said before it, what happened, and what
// model v1.3 and v1.4 say on the inputs of the last sealed board. Reads the live store (STORE=gcs) for the committed boards, the hourly history,
// the 5-minute samples and Gate's measured liquidations; reads the 11:21 sealed inputs from data/cases/fight-2026-12-03 (copied from the sealed commit
// b6e34e9) so the re-rating is reproducible offline. Writes store key cases/fight-20261203.json.
// Usage: STORE=gcs GCS_BUCKET=tinderbox-board-1948 npx tsx scripts/case-fight.ts
import { readFileSync } from "node:fs";
import { getStore } from "../src/lib/store";
import { buildMarket, type StoredCurves, type StoredInputs } from "../src/lib/build";
import { explorerTx } from "../src/lib/solana-actions";
import type { DaySamples } from "../src/lib/forward";

const COIN = "fight-2";
const dir = "data/cases/fight-2026-12-03";
const rd = <T>(f: string) => JSON.parse(readFileSync(dir + "/" + f, "utf8")) as T;
const iso = (t: number) => new Date(t).toISOString().slice(0, 16).replace("T", " ") + " UTC";
type Leaf = { v?: string; coin: string; at: number; side: "up" | "down"; cls: string; k: number; q?: number; spark?: number; up?: string; down?: string; oi?: number | null; path?: string };

async function main() {
  const st = getStore();
  const samples = (await st.getJSON<DaySamples[]>("samples/2026-12-03.jsonl")) ?? [];
  const series = samples.map((d) => { const r = d.rows.find((x) => x[0] === COIN); return r ? { t: d.t, price: r[1], oi: r[2], ch1h: r[3], ch24h: r[4] } : null; }).filter(Boolean) as { t: number; price: number; oi: number; ch1h: number | null; ch24h: number | null }[];
  const at = (t: number) => series.filter((s) => s.t <= t).pop();
  const day = Date.UTC(2026, 11, 3);
  const open = at(day + 11 * 3600_000), close = at(day + 12 * 3600_000), pre = at(day + 9 * 3600_000 + 35 * 60_000);
  const low = series.filter((s) => s.t >= day + 11 * 3600_000 && s.t <= day + 12 * 3600_000).sort((a, b) => a.price - b.price)[0];

  // boards: the committed 09:35 board (v1.2) and every hourly snapshot until 13:00
  const archive = await st.getJSON<{ at: number; root: string; leaves: Leaf[] }>("record/boards/2026-12-03-0935.json");
  const commits = (await st.getJSON<{ date: string; root: string; signature: string; memo: string; cluster: string; slot?: number; sealed?: boolean; at: number; boardAt: number }[]>("record/commits.json")) ?? [];
  const hist: { at: number; root: string; leaf: Leaf }[] = [];
  for (const k of (await st.list("board/history")).filter((x) => /2026120[3]T/.test(x) || /20261203T/.test(x)).sort()) {
    const s = await st.getJSON<{ at: number; root: string; leaves?: Leaf[] }>(k);
    const l = s?.leaves?.find((x) => x.coin === COIN);
    if (s && l) hist.push({ at: s.at, root: s.root, leaf: l });
  }
  const leaf0935 = archive?.leaves.find((l) => l.coin === COIN);

  // re-rate the sealed 11:21 inputs under the current model (v1.4)
  const inputs = rd<StoredInputs>("inputs-1121.json"), curves = rd<StoredCurves>("curves-1121.json");
  const old = rd<{ at: number; slat: { up: Record<string, { cls: string; k: number; spark: number; q: number; moveQ: number }>; down: Record<string, { cls: string; k: number; spark: number; q: number; moveQ: number }>; worst: { side: string; cls: string; k: number; spark: number; q: number } } }>("market-v1.3-1121.json");
  const uni = rd<{ folds: string[] }>("universe-1121.json");
  const m14 = buildMarket(inputs, curves, old.at, uni.folds);
  const pick = (x: { cls: string; k: number; spark: number; q: number; moveQ: number }) => ({ cls: x.cls, k: x.k, spark: x.spark, q: x.q, moveQ: x.moveQ });

  const liq = ((await st.getJSON<{ t: number; longLiqUsd: number; shortLiqUsd: number; mark: number; oiUsd: number }[]>("liq/gate/" + COIN + ".json")) ?? []).filter((x) => x.t >= day + 6 * 3600_000 && x.t <= day + 14 * 3600_000);
  const c0935 = commits.find((c) => c.date === "2026-12-03" && !c.sealed);

  const out = {
    slug: "fight-2026-12-03", token: "FIGHT", coin: COIN, date: "2026-12-03", builtAt: Date.now(),
    event: {
      candle: "11:00 to 12:00 UTC hourly candle",
      priceAt0935: pre?.price ?? null, priceAt1100: open?.price ?? null, priceAt1200: close?.price ?? null, lowestInHour: low ? { t: low.t, price: low.price } : null,
      move1100to1200: open && close ? close.price / open.price - 1 : null,
      moveFrom0935: pre && close ? close.price / pre.price - 1 : null,
      oi24hChangePctAt1200: close?.ch24h ?? null, oi1hChangePctAt1200: close?.ch1h ?? null,
      note: "Prices are Coingecko's 5-minute underlying samples stored by the worker. The aggregate OI change is Coingecko's.",
    },
    series: series.filter((s) => s.t >= day + 8 * 3600_000 && s.t <= day + 14 * 3600_000).map((s) => ({ t: s.t, price: s.price, oi: s.oi })),
    boards: [
      {
        label: "09:35 UTC board, model v1.2, committed on devnet", at: archive?.at ?? null, root: archive?.root ?? null, committed: Boolean(c0935),
        signature: c0935?.signature ?? null, memo: c0935?.memo ?? null, explorer: c0935 ? explorerTx(c0935.signature, c0935.cluster === "devnet" ? "devnet" : "mainnet-beta") : null,
        rated: leaf0935 ? { side: leaf0935.side, cls: leaf0935.cls, k: leaf0935.k, up: leaf0935.up ?? null, down: leaf0935.down ?? null } : null,
        verdict: "Wrong side. This board rated the UP side as the worst (a squeeze of shorts). The 11:00 candle was a fall of the price: the long side, which this board rated lower, is the one that was liquidated.",
      },
      {
        label: "11:21 UTC board, model v1.3, sealed in the repository (sealed after the fact: its root was not on chain before the candle)", at: old.at, root: "d9ba29eb (stored board root of the sealed copy; devnet commit: see the reseal note)",
        committed: false,
        rated: { side: old.slat.worst.side, cls: old.slat.worst.cls, k: old.slat.worst.k, up: pick(old.slat.up.central), down: pick(old.slat.down.central) },
        verdict: "Right side, 21 minutes into the hour. Under v1.3 the down side (longs) was the worse one, k 25 against 15.6 for the up side.",
      },
    ],
    hourly: hist.filter((h) => h.at >= day + 6 * 3600_000 && h.at <= day + 14 * 3600_000).map((h) => ({ at: h.at, v: h.leaf.v ?? "pre-v1.3", side: h.leaf.side, cls: h.leaf.cls, k: h.leaf.k, up: h.leaf.up ?? null, down: h.leaf.down ?? null })),
    rerated: {
      note: "The same stored inputs (the 11:21 sealed board's) rated by the model as it stands now. The inputs for the 09:35 board were not stored, so that board cannot be re-rated.",
      v13: { version: "v1.3", worstSide: old.slat.worst.side, up: pick(old.slat.up.central), down: pick(old.slat.down.central) },
      v14: { version: "v1.4", worstSide: m14.slat.worst.side, up: pick(m14.slat.up.central), down: pick(m14.slat.down.central), path: m14.slat.worst.path, kSpot: m14.slat.worst.kSpot, kPerp: m14.slat.worst.kPerp, kIndex: m14.slat.worst.kIndex, indexDoor: m14.slat.worst.indexLeg, solanaShare: m14.slat.worst.solanaShare },
    },
    measured: {
      gate: liq.map((x) => ({ t: x.t, longLiqUsd: x.longLiqUsd, shortLiqUsd: x.shortLiqUsd, mark: x.mark, oiUsd: x.oiUsd })),
      note: "Gate's own hourly liquidations (public contract_stats) are the only exchange-reported liquidation series we can read. Binance, Bybit and the others publish none without a key, so the true size of the flush across all venues is not measured here.",
    },
    honesty: [
      "The committed (on-chain) 09:35 board rated the wrong side. That is stated first because it is the only pre-event board that was on chain.",
      "The v1.3 board that rated the right side was sealed in the repository at 11:21 UTC, 21 minutes into the candle; it is evidence of what the model said, not of a timestamped prediction.",
      "One event is an anecdote. It says nothing about the pre-registered forward test, which scores boards from Dec 5 00:05 UTC.",
    ],
  };
  await st.putJSON("cases/fight-20261203.json", out);
  console.log(JSON.stringify({ event: out.event, boards: out.boards.map((b) => ({ l: b.label.slice(0, 30), rated: b.rated })), rerated: out.rerated, hourly: out.hourly.map((h) => [iso(h.at), h.v, h.side, h.cls, h.k]), liqRows: liq.length }, null, 1));
}
main();
