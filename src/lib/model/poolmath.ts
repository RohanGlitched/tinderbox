// Reserve math: the fallback estimator for the Solana leg and the cross-check against Jupiter.
// Parallel constant-product pools quoted at the same price behave like one pool with the summed
// reserves, so the estimate uses R = Σ reserve/2 (USD per side) over the token's pools.
import type { Side } from "./params";

export type PoolLite = { address: string; dex: string; reserveUsd: number; name: string };

/** dex ids on GeckoTerminal whose pools follow x·y = k */
export const CPMM_DEXES = new Set(["raydium", "raydium-cp", "pumpswap", "pump-fun", "meteora-damm", "meteora-damm-v2", "fluxbeam", "orca-legacy"]);

export function poolType(dex: string): "cpmm" | "clmm" | "dlmm" | "other" {
  if (CPMM_DEXES.has(dex)) return "cpmm";
  if (dex === "meteora" || dex.startsWith("meteora-dlmm")) return "dlmm";
  if (dex === "orca" || dex.includes("clmm") || dex.includes("whirlpool")) return "clmm";
  return "other";
}

export const FEE = 0.0025;

/** predicted average execution vs a $100 reference trade, for a USD size, from reserves */
export function cpmmImpact(perSideUsd: number, usd: number, side: Side, fee = FEE): number {
  const R = perSideUsd;
  if (R <= 0) return NaN;
  const a = usd * (1 - fee);
  const r = 100 * (1 - fee);
  return side === "up" ? (R + a) / (R + r) - 1 : 1 - (R + r) / (R + a);
}

export function reserveSummary(pools: PoolLite[]) {
  const total = pools.reduce((a, p) => a + p.reserveUsd, 0);
  const by: Record<string, number> = {};
  for (const p of pools) by[poolType(p.dex)] = (by[poolType(p.dex)] ?? 0) + p.reserveUsd;
  const dominant = (Object.entries(by).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "other") as ReturnType<typeof poolType>;
  return { total, perSide: total / 2, byType: by, dominant, cpmmShare: total ? (by.cpmm ?? 0) / total : 0 };
}
