import { cache } from "react";
import { getStore } from "@/lib/store";

type Side = { cls: string; k: number; spark: number; q: number; moveQ: number };
export type FightCase = {
  slug: string; token: string; coin: string; date: string; builtAt: number;
  event: { priceAt0935: number; priceAt1100: number; priceAt1200: number; move1100to1200: number; moveFrom0935: number; oi24hChangePctAt1200: number; oi1hChangePctAt1200: number; note: string };
  series: { t: number; price: number; oi: number }[];
  boards: { label: string; at: number; root: string; signature: string; explorer: string; committed: boolean; sealed?: boolean; rated: { side: string; cls: string; k: number }; verdict: string }[];
  sealedV14?: { label: string; root: string; signature: string; explorer: string };
  hourly: { at: number; v: string; side: string; cls: string; k: number; up: string; down: string }[];
  rerated: { note: string; v13: { up: Side; down: Side; worstSide: string }; v14: { up: Side; down: Side; worstSide: string; kSpot?: number; kPerp?: number; kIndex?: number } };
  measured: { gate: { t: number; longLiqUsd: number; shortLiqUsd: number; oiUsd: number }[]; note: string };
  honesty: string[];
};
export const getFight = cache(async () => getStore().getJSON<FightCase>("cases/fight-20261203.json").catch(() => null));
