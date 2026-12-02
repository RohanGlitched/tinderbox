// Stored JSON shapes shared by the worker and the web app.
import type { ClassId, ScenarioId, Side } from "./model/params";
import type { MarketInputs } from "./model/model";

export type SideSummary = {
  side: Side;
  cls: ClassId;
  k: number;
  q: number;
  levOi: number;
  moveQ: number;
  spark: number;
  sparkSolana: number;
  sparkCex: number;
  solanaShare: number;
  firebreak2: number;
  firebreak5: number;
  solana2: number;
  fuelRatio5: number;
  spread: { finalMove: number; burn: number; steps: number; capped: boolean };
  solanaOnlyOverride: boolean;
};

export type Slat = {
  coin: string;
  symbol: string;
  name: string;
  image: string;
  oi: number;
  /** the worse side (Central) */
  worst: SideSummary;
  up: Record<ScenarioId, SideSummary>;
  down: Record<ScenarioId, SideSummary>;
  range: { cautious: ClassId; central: ClassId; hot: ClassId };
  book: { up: BookSummary | null; down: BookSummary | null };
  venues: string[];
  stale: string[];
  ages: Record<string, number>;
  sentence: string;
};

export type BookSummary = { levOi: number; q: number; moveQ: number; spark: number; k: number; cls: ClassId };

export type Board = {
  version: string;
  at: number;
  scanAt: number;
  ladderAt: { min: number; max: number };
  danger: { cls: ClassId; coin: string; symbol: string; side: Side; sentence: string } | null;
  counts: Record<ClassId, number>;
  slats: Slat[];
  excluded: { id: string; symbol: string; oi: number; reason: string }[];
  folds: string[];
  hlConvention: { n: number; median: number; p10: number; p90: number; at: number };
  calibration: CalibrationSummary;
  merkle: { root: string; leaves: { coin: string; hash: string }[] };
  callsToday: Record<string, number>;
};

export type CalRow = { side: Side; usd: number; model: number; jup: number; err: number };
export type CalEntry = { coin: string; symbol: string; at: number; dominant: string; cpmmShare: number; perSide: number; rows: CalRow[] };
export type CalibrationSummary = {
  sweeps: number;
  entries: number;
  maeAll: number;
  maeTo250k: number;
  byToken: { coin: string; symbol: string; dominant: string; cpmmShare: number; mae: number; bias: number; n: number }[];
  byType: { type: string; mae: number; bias: number; n: number }[];
  bySize: { usd: number; mae: number; bias: number; n: number }[];
};

export type MarketFile = {
  version: string;
  at: number;
  coin: string;
  symbol: string;
  name: string;
  image: string;
  mint: string;
  mintInfo: { decimals: number; mintAuthority: string | null; freezeAuthority: string | null; supply: string; program: string } | null;
  inputs: MarketInputs;
  slat: Slat;
  underlying: { oi: number; oiCh1h: number | null; oiCh24h: number | null; funding: number | null; volume: number | null; price: number; parts: { id: string; oi: number; multiplier: number }[]; at: number };
  venues: { id: string; name: string; oi: number; maxLev: number | null; solana: boolean; funding: number | null; symbols: string[] }[];
  depth: { venues: { id: string; name: string; pair: string; up: number; down: number; volumeUsd: number; spreadPct: number | null; lastFetch: string }[]; up: number; down: number; at: number };
  pools: { address: string; name: string; dex: string; type: string; reserveUsd: number; vol24: number }[];
  ladder: { at: number; source: string; buy: { usd: number; impact: number; route: string[] }[]; sell: { usd: number; impact: number; route: string[] }[]; errors: string[] } | null;
  hl: { coin: string; maxLev: number; oiApiUsd: number; oiCgUsd: number | null; markPx: number; oraclePx: number; funding: number; at: number } | null;
  ablations: { label: string; up: { cls: ClassId; k: number }; down: { cls: ClassId; k: number } }[];
  oiCap: { targetK: number; cap: number | null; current: number };
  fuelBands: { up: number[]; down: number[] };
  calibration: CalEntry | null;
  folds: string[];
  timestamps: Record<string, number>;
};
