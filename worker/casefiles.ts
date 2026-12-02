// Case-file back-tests (SPEC §2.7). For each case, reconstruct what could be known at T−24 h:
//  - Solana firebreak then: Kyle's λ from Coingecko pool OHLCV (minute bars, T−48 h → T−24 h)
//  - CEX firebreak then: listing status from citations; depth estimated from today's depth/volume
//    ratio scaled by the Coingecko volume at T−24 h (labelled estimate)
//  - fuel then: the cited positions (Coingecko has no OI history)
//  - outcome: Coingecko hourly aggregate spot vs Hyperliquid 4 h perp candles
// Writes data/store/cases/{slug}.json. Usage: npx tsx worker/casefiles.ts
import { log } from "./env";
import { cg, cgApi, HOUR } from "../src/lib/sources/cg";
import { hlApi } from "../src/lib/sources/hl";
import { flushLedger } from "../src/lib/sources/http";
import { getStore } from "../src/lib/store";
import { CASES } from "../src/lib/cases";
import { poolType } from "../src/lib/model/poolmath";

const MANGO_MINT = "MangoCzJ36AjZyKwVj3VnYU4GTonjfVEnJmvvWaxLac";
const LEVS = [3, 5, 10, 20];
const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.floor(s.length / 2)] : NaN;
};

type Pool = { address: string; name: string; dex: string; created: string; reserveUsd: number };

async function poolsFor(mint: string): Promise<Pool[]> {
  // pages 1–3: dead pools (the ones that mattered years ago) sort below today's live ones
  const out: Pool[] = [];
  for (const page of [1, 2, 3]) {
    const r = await cg<{ data: { attributes: { address: string; name: string; pool_created_at: string; reserve_in_usd: string }; relationships: { dex: { data: { id: string } } } }[] }>(
      `/onchain/networks/solana/tokens/${mint}/pools?page=${page}&include=dex`, 24 * HOUR).catch(() => null);
    const rows = r?.data.data ?? [];
    out.push(...rows.map((p) => ({ address: p.attributes.address, name: p.attributes.name, dex: p.relationships.dex.data.id, created: p.attributes.pool_created_at, reserveUsd: Number(p.attributes.reserve_in_usd) || 0 })));
    if (rows.length < 20) break;
  }
  return out;
}

/** Kyle's λ per pool from minute bars in [from, to]: median |Δln close| ÷ bar USD volume. */
async function lambda(pool: string, from: number, to: number) {
  const bars: [number, number, number, number, number, number][] = [];
  let before = Math.floor(to / 1000);
  for (let i = 0; i < 3 && before * 1000 > from; i++) {
    const r = await cgApi.poolOhlcv(pool, "minute", 1, before, 1000);
    const list = r.data.data?.attributes?.ohlcv_list ?? [];
    if (!list.length) break;
    bars.push(...list);
    before = Math.min(...list.map((b) => b[0])) - 1;
  }
  const inWin = bars.filter((b) => b[0] * 1000 >= from && b[0] * 1000 <= to).sort((a, b) => a[0] - b[0]);
  const ratios: number[] = [];
  let vol = 0;
  for (let i = 1; i < inWin.length; i++) {
    const v = inWin[i][5];
    vol += v;
    const d = Math.abs(Math.log(inWin[i][4] / inWin[i - 1][4]));
    if (v > 50 && Number.isFinite(d) && d > 0) ratios.push(d / v);
  }
  return { bars: inWin.length, volumeUsd: vol, lambda: median(ratios), firstBar: inWin[0]?.[0] ?? null, lastBar: inWin[inWin.length - 1]?.[0] ?? null };
}

async function main() {
  const store = getStore();
  for (const c of CASES) {
    const out: Record<string, unknown> = { slug: c.slug, at: Date.now(), notes: [] as string[] };
    const notes = out.notes as string[];
    if (c.slug === "mango") {
      try {
        const pools = await poolsFor(MANGO_MINT);
        out.pools = pools.slice(0, 5);
        const evt = Date.UTC(2022, 9, 11, 22);
        const top = pools.filter((p) => new Date(p.created).getTime() < evt).sort((a, b) => b.reserveUsd - a.reserveUsd)[0];
        if (top) {
          const l = await lambda(top.address, evt - 48 * 3600_000, evt - 24 * 3600_000);
          out.solana = { pool: top, ...l };
          notes.push(`The only MNGO pool in Coingecko's on-chain data from before the attack is ${top.name} on ${top.dex}, which traded ${Math.round(l.volumeUsd).toLocaleString("en-US")} dollars in ${l.bars} minute bars over the day before. MNGO spot then traded mainly on order books that this pool data does not include, so we do not turn it into a firebreak.`);
        } else notes.push("Coingecko's on-chain data lists no MNGO pool created before October 11 2022, so the Solana firebreak then cannot be measured. The case is shown with cited figures only.");
      } catch (e) {
        notes.push(`MNGO pools lookup failed: ${(e as Error).message}`);
      }
      await store.putJSON(`cases/${c.slug}.json`, out);
      log(`${c.slug}: ${notes.join(" ") || "measured"}`);
      continue;
    }
    if (!c.window || !c.coin) continue;
    const { from, to, event } = c.window;
    const T = event;
    // outcome: Coingecko hourly aggregate spot (+ volume and market cap)
    const chart = (await cgApi.chartRange(c.coin, Math.floor(from / 1000), Math.floor(to / 1000))).data;
    out.spot = chart.prices.map(([t, p]) => [t, p]);
    out.volumes = chart.total_volumes;
    const at = (series: [number, number][], t: number) => series.reduce((best, x) => (Math.abs(x[0] - t) < Math.abs(best[0] - t) ? x : best), series[0]);
    const vol24AtT24 = at(chart.total_volumes, T - 24 * 3600_000)?.[1] ?? NaN;
    const pxAtT24 = at(chart.prices, T - 24 * 3600_000)?.[1] ?? NaN;
    out.atT24 = { price: pxAtT24, volume24h: vol24AtT24 };
    // perp candles (book path)
    if (c.hlCoin) {
      try {
        const cs = (await hlApi.candles(c.hlCoin, "4h", from, to)).data;
        out.perp = cs.map((k) => ({ t: k.t, o: Number(k.o), h: Number(k.h), l: Number(k.l), c: Number(k.c) }));
      } catch (e) {
        notes.push(`Hyperliquid candles unavailable: ${(e as Error).message}`);
      }
    }
    // Solana firebreak at T−24 h from minute bars
    const inputs = await store.getJSON<{ mint: string; depth: { up: number; down: number }; underlying: { volume: number | null } }>(`inputs/${c.coin}.json`);
    const mint = inputs?.mint;
    if (mint) {
      // pools that existed then; today's reserves don't say which pool mattered then, so measure up
      // to six and keep the ones that actually traded in the window (≥ 100 minute bars)
      const existed = (await poolsFor(mint)).filter((p) => new Date(p.created).getTime() < T - 48 * 3600_000).slice(0, 15);
      // one hourly-bar probe per pool finds where the volume was, then minute bars for the top three
      const probed = [];
      for (const p of existed) {
        const r = await cgApi.poolOhlcv(p.address, "hour", 1, Math.floor((T - 24 * 3600_000) / 1000), 24).catch(() => null);
        const vol = (r?.data.data?.attributes?.ohlcv_list ?? []).reduce((a, b) => a + b[5], 0);
        probed.push({ p, vol });
      }
      const top = probed.filter((x) => x.vol > 0).sort((a, b) => b.vol - a.vol).slice(0, 3);
      const all = [];
      for (const { p } of top) {
        const l = await lambda(p.address, T - 48 * 3600_000, T - 24 * 3600_000);
        all.push({ pool: p, type: poolType(p.dex), ...l });
      }
      const measured = all.filter((m) => m.bars >= 100);
      out.poolsChecked = probed.map((x) => ({ name: x.p.name, dex: x.p.dex, address: x.p.address, created: x.p.created, hourlyVolumeUsd: x.vol }));
      out.solanaPools = measured;
      // parallel pools: depth adds, so 1/λ adds
      const inv = measured.filter((m) => Number.isFinite(m.lambda) && m.lambda > 0).reduce((s, m) => s + 1 / m.lambda, 0);
      const lam = inv > 0 ? 1 / inv : NaN;
      out.lambda = lam;
      out.poolVolumeCoverage = measured.reduce((a, m) => a + m.volumeUsd, 0) / vol24AtT24;
      out.solanaUsdPer1pct = 0.01 / lam;
    } else notes.push("No stored mint for this token; run the scanner first.");
    // CEX firebreak then: today's ±2% depth per $ of 24 h volume × volume at T−24 h (estimate)
    const listedCex = true; // Coingecko keeps no listing history, so every case uses the same estimate
    if (listedCex && inputs?.depth && inputs.underlying?.volume) {
      // today's spot volume from the 24 h aggregate at the last chart point
      const todayChart = await cg<{ total_volumes: [number, number][] }>(`/coins/${c.coin}/market_chart?vs_currency=usd&days=1`, 6 * HOUR);
      const volToday = todayChart.data.total_volumes.at(-1)?.[1] ?? NaN;
      const ratioUp = inputs.depth.up / volToday;
      const ratioDown = inputs.depth.down / volToday;
      out.cexEstimate = { ratioUp, ratioDown, volToday, d2Up: ratioUp * vol24AtT24, d2Down: ratioDown * vol24AtT24, label: "estimate: today's depth-to-volume ratio × Coingecko 24 h volume at T−24 h" };
    } else if (!listedCex) {
      out.cexEstimate = { d2Up: 0, d2Down: 0, label: "no CEX spot listing before the event (cited: Binance and OKX listed perps the same day; spot followed later)" };
    }
    // spark for each leverage: spot to reach the liquidation distance 1/(2L)
    const lam = out.lambda as number;
    const cex = out.cexEstimate as { d2Up: number; d2Down: number } | undefined;
    const side = c.kind === "spot" ? "up" : "down";
    out.side = side;
    out.sparks = LEVS.map((L) => {
      const x = 1 / (2 * L);
      const solana = Number.isFinite(lam) ? x / lam : NaN;
      const d2 = side === "up" ? cex?.d2Up ?? 0 : cex?.d2Down ?? 0;
      const cexUsd = d2 * Math.pow(x / 0.02, 0.5);
      return { lev: L, move: x, solana, cex: cexUsd, total: solana + cexUsd };
    });
    // realised extremes
    const sp = chart.prices.filter(([t]) => t >= T - 12 * 3600_000 && t <= T + 24 * 3600_000).map(([, p]) => p);
    const perp = (out.perp as { t: number; h: number; l: number }[] | undefined)?.filter((k) => k.t >= T - 12 * 3600_000 && k.t <= T + 24 * 3600_000) ?? [];
    out.realised = {
      spotMax: Math.max(...sp), spotMin: Math.min(...sp), spotBefore: pxAtT24,
      perpMax: perp.length ? Math.max(...perp.map((k) => k.h)) : null, perpMin: perp.length ? Math.min(...perp.map((k) => k.l)) : null,
    };
    await store.putJSON(`cases/${c.slug}.json`, out);
    const s = out.sparks as { lev: number; move: number; total: number; solana: number }[];
    log(`${c.slug}: λ ${lam?.toExponential?.(2)} → Solana $${Math.round((out.solanaUsdPer1pct as number) / 1e3)}k per 1%; sparks ${s.map((x) => `${x.lev}x:${(x.move * 100).toFixed(1)}%→$${Math.round(x.total / 1e3)}k`).join(" ")}`);
  }
  await flushLedger();
}

main().catch(async (e) => {
  console.error(e);
  await flushLedger();
  process.exit(1);
});
