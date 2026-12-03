import { cache } from "react";
import { getStore } from "@/lib/store";

export type CaseStored = {
  at: number;
  notes: string[];
  spot?: [number, number][];
  perp?: { t: number; h: number; l: number; c: number }[];
  side?: "up" | "down";
  sparks?: { lev: number; move: number; solana: number; cex: number; total: number }[];
  realised?: { spotMax: number; spotMin: number; spotBefore: number; perpMax: number | null; perpMin: number | null };
  solanaUsdPer1pct?: number;
  poolVolumeCoverage?: number;
  cexEstimate?: { label: string };
  solanaPools?: { pool: { name: string }; bars: number; volumeUsd: number }[];
};

export const getCaseStored = cache(async (slug: string) => getStore().getJSON<CaseStored>(`cases/${slug}.json`));
