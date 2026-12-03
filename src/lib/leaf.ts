// One Merkle leaf per rated market: the fields a later reader needs to hold us to a rating.
import { MODEL_VERSION } from "./model/params";
import type { MarketFile } from "./types";

export function leafFor(m: MarketFile) {
  const s = m.slat;
  return { v: MODEL_VERSION, coin: m.coin, at: m.at, side: s.worst.side, cls: s.worst.cls, k: s.worst.k, q: s.worst.q, spark: s.worst.spark, moveQ: s.worst.moveQ, range: s.range, up: s.up.central.cls, down: s.down.central.cls, oi: s.tracedOi ?? null, fb2: s.worst.firebreak2, path: s.worst.path ?? "spot", lowerBound: s.worst.lowerBound ?? false, oiMcap: s.float?.oiToMcap ?? null, oiVol: s.float?.oiToVolume ?? null, gateOi: m.venues.find((v) => v.id === "gate_futures")?.oi ?? null };
}
